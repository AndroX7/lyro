-- Live links for OBS: each finished render is uploaded to the "renders" bucket as a new file,
-- and live_links points a fixed, unguessable id at the newest file.
-- Run once in the Supabase SQL editor (or `supabase db push`).

create table public.live_links (
  id text primary key default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  -- project slug; one link per project per user
  name text not null,
  -- path inside the "renders" bucket: <owner>/<name>/<timestamp>.<ext>
  file_path text not null,
  updated_at timestamptz not null default now(),
  unique (owner, name)
);

alter table public.live_links enable row level security;

-- Owners manage their own links. Nobody can list the table, so ids stay unguessable;
-- viewers (OBS) resolve one id at a time through live_link() below.
create policy "live_links: owner select" on public.live_links for select to authenticated using (owner = (select auth.uid()));
create policy "live_links: owner insert" on public.live_links for insert to authenticated with check (owner = (select auth.uid()));
create policy "live_links: owner update" on public.live_links for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "live_links: owner delete" on public.live_links for delete to authenticated using (owner = (select auth.uid()));

create function public.live_link(p_id text)
returns table (file_path text, updated_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select l.file_path, l.updated_at from public.live_links l where l.id = p_id $$;

revoke execute on function public.live_link(text) from public;
grant execute on function public.live_link(text) to anon, authenticated;

-- Public bucket: files are read by OBS through their public URL. 50 MB is the Free plan's cap per file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('renders', 'renders', true, 52428800, array['image/png', 'image/gif', 'video/mp4'])
on conflict (id) do nothing;

-- Users write, list and delete only inside their own <uid>/ folder.
create policy "renders: owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'renders' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "renders: owner select" on storage.objects for select to authenticated
  using (bucket_id = 'renders' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "renders: owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'renders' and (storage.foldername(name))[1] = (select auth.uid())::text);
