-- Newer Supabase projects don't grant table access to the API roles automatically.
-- Signed-in (incl. anonymous) users need it; RLS still limits them to their own rows.
-- anon gets nothing: viewers only go through live_link().
grant select, insert, update, delete on public.live_links to authenticated;

-- Safe to re-run if 0002 was already applied.
alter table public.live_links
  add column if not exists file_url text,
  add column if not exists page_url text,
  add column if not exists media_url text;
