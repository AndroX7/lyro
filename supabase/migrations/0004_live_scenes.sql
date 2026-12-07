-- Live scenes: instead of uploading a rendered image on every change, the editor uploads the
-- layout (a few KB of JSON) and the OBS page draws it with the same renderer as the editor.
-- Background / images / fonts are uploaded once, keyed by content hash (<owner>/blobs/<sha256>.<ext>).

alter table public.live_links
  -- { v, doc, bg: {path, name} | null, assets: {id: {path, name}}, fonts: [{family, path}] }
  add column if not exists scene jsonb,
  add column if not exists scene_at timestamptz,
  -- a link can now exist with only a scene and no rendered file
  alter column file_path drop not null;

-- The player shows whichever came last: the scene or the rendered file.
drop function if exists public.live_link(text);
create function public.live_link(p_id text)
returns table (file_path text, updated_at timestamptz, scene jsonb, scene_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select l.file_path, l.updated_at, l.scene, l.scene_at from public.live_links l where l.id = p_id $$;

revoke execute on function public.live_link(text) from public;
grant execute on function public.live_link(text) to anon, authenticated;

-- Scene assets: still / animated / video backgrounds, image layers and custom fonts.
update storage.buckets
set allowed_mime_types = array[
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'video/quicktime',
  'font/ttf', 'font/otf', 'font/woff', 'font/woff2'
]
where id = 'renders';
