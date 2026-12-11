-- Slides: one live link holds several slides (scene v2); which one is on air is the link's "take".
-- Takes come from the owner's editor, from operators (their own accounts, added by the owner) and
-- from a Stream Deck / HTTP call with the link's secret key. Only these functions write a take; each
-- take is broadcast by the database on the private Realtime channel "deck:<id>", so a viewer that
-- knows the id can listen but nobody can fake a take.

alter table public.live_links
  -- { slide, transition, seq, by, at }; seq grows with every take
  add column if not exists take jsonb,
  -- secret for /api/take (Stream Deck); null = off
  add column if not exists control_token text;

create table if not exists public.live_link_members (
  link_id text not null references public.live_links (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'operator' check (role = 'operator'),
  added_at timestamptz not null default now(),
  primary key (link_id, user_id)
);
-- No policies: only the security-definer functions below read or write members.
alter table public.live_link_members enable row level security;

-- "<name>@lyro.local" → "<name>" (other emails stay as they are)
create or replace function public.lyro_username(p_email text)
returns text language sql immutable set search_path = ''
as $$ select regexp_replace(coalesce(p_email, ''), '@lyro\.local$', '') $$;

create or replace function public.lyro_is_owner(p_id text)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.live_links l where l.id = p_id and l.owner = auth.uid()) $$;

create or replace function public.lyro_can_control(p_id text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.lyro_is_owner(p_id)
      or exists (select 1 from public.live_link_members m where m.link_id = p_id and m.user_id = auth.uid())
$$;

-- The player now also reads the take.
drop function if exists public.live_link(text);
create function public.live_link(p_id text)
returns table (file_path text, updated_at timestamptz, scene jsonb, scene_at timestamptz, take jsonb)
language sql stable security definer set search_path = ''
as $$ select l.file_path, l.updated_at, l.scene, l.scene_at, l.take from public.live_links l where l.id = p_id $$;

/* ---------- takes ---------- */

-- Internal: validate the slide, bump seq (the row lock keeps concurrent takes in order), broadcast.
create or replace function public.lyro_take(p_id text, p_slide text, p_transition text, p_by text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s jsonb;
  t jsonb;
begin
  select l.scene into s from public.live_links l where l.id = p_id for update;
  if not found then
    raise exception 'Live link not found.' using errcode = 'P0002';
  end if;
  if s is null or s->>'v' <> '2' or not exists (
    select 1 from jsonb_array_elements(s->'slides') x where x->>'id' = p_slide and coalesce(x->>'role', 'slide') = 'slide'
  ) then
    raise exception 'That slide is not part of this link.' using errcode = '22023';
  end if;
  update public.live_links l
     set take = jsonb_build_object(
       'slide', p_slide, 'transition', p_transition, 'seq', coalesce((l.take->>'seq')::bigint, 0) + 1, 'by', p_by, 'at', now())
   where l.id = p_id
  returning l.take into t;
  -- best effort: players also re-read the link on the public "live:<id>" ping and every few seconds
  begin
    perform realtime.send(jsonb_build_object('take', t), 'take', 'deck:' || p_id, true);
  exception when others then null;
  end;
  return t;
end
$$;

create or replace function public.take_slide(p_id text, p_slide text, p_transition text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare who text;
begin
  if not public.lyro_can_control(p_id) then
    raise exception 'You can''t control this link.' using errcode = '42501';
  end if;
  select public.lyro_username(u.email) into who from auth.users u where u.id = auth.uid();
  return public.lyro_take(p_id, p_slide, p_transition, who);
end
$$;

-- Stream Deck / HTTP (api/take.ts): the link's secret key instead of a login.
create or replace function public.take_with_token(p_id text, p_token text, p_slide text, p_transition text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if p_token is null or length(p_token) < 16 or not exists (
    select 1 from public.live_links l where l.id = p_id and l.control_token is not null and l.control_token = p_token
  ) then
    raise exception 'Wrong or disabled key.' using errcode = '42501';
  end if;
  return public.lyro_take(p_id, p_slide, p_transition, 'Stream Deck');
end
$$;

/* ---------- operators (owner only) ---------- */

create or replace function public.list_operators(p_id text)
returns table (user_id uuid, username text) language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.lyro_is_owner(p_id) then
    raise exception 'Only the owner can manage operators.' using errcode = '42501';
  end if;
  return query
    select m.user_id, public.lyro_username(u.email::text)
      from public.live_link_members m join auth.users u on u.id = m.user_id
     where m.link_id = p_id
     order by 2;
end
$$;

create or replace function public.add_operator(p_id text, p_username text)
returns table (user_id uuid, username text) language plpgsql security definer set search_path = ''
as $$
declare
  em text := lower(trim(p_username));
  uid uuid;
begin
  if not public.lyro_is_owner(p_id) then
    raise exception 'Only the owner can manage operators.' using errcode = '42501';
  end if;
  if position('@' in em) = 0 then em := em || '@lyro.local'; end if;
  select u.id into uid from auth.users u where lower(u.email) = em;
  if uid is null then
    raise exception 'There is no account called "%". Add it in Supabase first.', trim(p_username) using errcode = 'P0002';
  end if;
  if uid = auth.uid() then
    raise exception 'That is your own account: owners can always take slides.' using errcode = '22023';
  end if;
  insert into public.live_link_members (link_id, user_id) values (p_id, uid) on conflict do nothing;
  return query select * from public.list_operators(p_id);
end
$$;

create or replace function public.remove_operator(p_id text, p_user uuid)
returns table (user_id uuid, username text) language plpgsql security definer set search_path = ''
as $$
begin
  if not public.lyro_is_owner(p_id) then
    raise exception 'Only the owner can manage operators.' using errcode = '42501';
  end if;
  delete from public.live_link_members m where m.link_id = p_id and m.user_id = p_user;
  return query select * from public.list_operators(p_id);
end
$$;

-- p_action: 'get' | 'rotate' (new key, the old one stops working) | 'clear' (off)
create or replace function public.control_token(p_id text, p_action text default 'get')
returns text language plpgsql security definer set search_path = ''
as $$
declare tok text;
begin
  if not public.lyro_is_owner(p_id) then
    raise exception 'Only the owner can manage the Stream Deck key.' using errcode = '42501';
  end if;
  if p_action = 'rotate' then
    update public.live_links set control_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
     where id = p_id returning control_token into tok;
  elsif p_action = 'clear' then
    update public.live_links set control_token = null where id = p_id;
    tok := null;
  else
    select control_token into tok from public.live_links where id = p_id;
  end if;
  return tok;
end
$$;

/* ---------- control page ---------- */

-- Links this account can switch: its own, and the ones it was added to as operator.
create or replace function public.my_links()
returns table (id text, name text, owner_name text, is_owner boolean, scene_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select l.id, coalesce(l.scene->>'name', l.name), public.lyro_username(u.email::text), l.owner = auth.uid(), l.scene_at
    from public.live_links l join auth.users u on u.id = l.owner
   where l.scene is not null
     and (l.owner = auth.uid() or exists (select 1 from public.live_link_members m where m.link_id = l.id and m.user_id = auth.uid()))
   order by l.scene_at desc nulls last
$$;

create or replace function public.control_link(p_id text)
returns table (scene jsonb, take jsonb, is_owner boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.lyro_can_control(p_id) then
    raise exception 'You can''t control this link.' using errcode = '42501';
  end if;
  return query select l.scene, l.take, l.owner = auth.uid() from public.live_links l where l.id = p_id;
end
$$;

/* ---------- grants ---------- */

revoke execute on function public.lyro_take(text, text, text, text) from public, anon, authenticated;
revoke execute on function public.lyro_is_owner(text) from public, anon;
revoke execute on function public.lyro_can_control(text) from public, anon;
revoke execute on function public.live_link(text) from public;
revoke execute on function public.take_slide(text, text, text) from public, anon;
revoke execute on function public.take_with_token(text, text, text, text) from public;
revoke execute on function public.list_operators(text) from public, anon;
revoke execute on function public.add_operator(text, text) from public, anon;
revoke execute on function public.remove_operator(text, uuid) from public, anon;
revoke execute on function public.control_token(text, text) from public, anon;
revoke execute on function public.my_links() from public, anon;
revoke execute on function public.control_link(text) from public, anon;

grant execute on function public.live_link(text) to anon, authenticated;
grant execute on function public.take_with_token(text, text, text, text) to anon, authenticated;
grant execute on function public.take_slide(text, text, text) to authenticated;
grant execute on function public.lyro_is_owner(text) to authenticated;
grant execute on function public.lyro_can_control(text) to authenticated;
grant execute on function public.list_operators(text) to authenticated;
grant execute on function public.add_operator(text, text) to authenticated;
grant execute on function public.remove_operator(text, uuid) to authenticated;
grant execute on function public.control_token(text, text) to authenticated;
grant execute on function public.my_links() to authenticated;
grant execute on function public.control_link(text) to authenticated;

-- Private channel "deck:<id>": anyone may listen (the id is unguessable, like the OBS link itself);
-- there is no insert policy, so only the database (realtime.send above) can broadcast takes.
drop policy if exists "deck takes: listen" on realtime.messages;
create policy "deck takes: listen" on realtime.messages for select to anon, authenticated
  using (realtime.topic() like 'deck:%' and extension = 'broadcast');
