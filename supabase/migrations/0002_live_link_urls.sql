-- URLs written by the editor after each render, so they can be read straight from the table.
alter table public.live_links
  -- public URL of the newest render file (changes on every render)
  add column file_url text,
  -- fixed OBS links: Browser Source player and Media Source redirect
  add column page_url text,
  add column media_url text;
