# Lyro: overlay text editor

Import an overlay image, drag text, image, GIF and video elements (logos, badges, stickers, animations) onto it, replace the values, and export the edited image.

```bash
npm install
npm run dev      # http://localhost:5173 (landing), /editor, /docs
npm run build    # static build in dist/ (ready to host or wrap with Tauri)
```

## Structure

```
src/
  types.ts              Layer / Doc types
  store.ts              zustand store: document, selection, undo/redo history
  lib/
    render.ts           THE renderer: used by both the editor canvas and export (WYSIWYG)
    geometry.ts         layer box math, optional coordinates (null = auto-centre), snapping
    layers.ts           layer defaults + normalizeLayer() for old/untrusted data
    fonts.ts            bundled fonts (@fontsource, offline), custom font registration
    projectFile.ts      .lyro project = zip { project.json, slides/*, assets/*, fonts/*, tfiles/* } (v4; v1–3 single-overlay files still open)
    persist.ts          IndexedDB autosave
    files.ts            download/pick file helpers (swap for Tauri dialogs later)
    background.ts       overlay sources: still image, video (MP4/WebM/MOV), animated GIF/WebP + frame readers
    exportAnim.ts       animated export: GIF (gifenc) or MP4 (WebCodecs H.264 + mp4-muxer)
    gif.ts              GIF frame quantizing: 256 colours, soft edges flattened onto a matte colour
    actions.ts          import/open/save/export flows with error handling
  components/           TopBar, LeftPanel (Replace/Layers/Templates), Stage, Inspector, ResultModal, Toast
```

## Notes
- Export depends on the overlay: a still image (PNG/JPG/WebP) exports **PNG**; an animated overlay (MP4/WebM/MOV or animated GIF/WebP) exports **MP4 or GIF** at a chosen fps and size. MP4 has no alpha, so transparent areas get a fill colour. MP4 export needs WebCodecs (Chrome/Edge/WebView2).
- Reset has two modes: *Keep the overlay* (removes layers, undoable) and *Blank canvas* (removes everything incl. the overlay, not undoable). Uploaded fonts stay in both.
- Layers are `text`, `image` or `frame`. Image binaries live in the store's asset library (not in undo history); layers reference them by `assetId`.
- **Frames** are shaped slots (circle, rounded, square, hexagon, diamond). A photo dropped or pasted on a frame is scaled to cover it and clipped to the shape; double-click the frame to move the image inside, and use Zoom in the inspector.
- **Groups:** Shift-click (canvas) or Ctrl/Shift-click (Layers tab) picks several layers, Ctrl+G groups them, Ctrl+Shift+G ungroups. A click picks the whole group, a double-click picks one member, and the corner of the selection box scales everything together. Members always sit next to each other in the layer list (`layer.group` + `doc.groups`).
- **Green screen removal:** the overlay (image, GIF, WebP, video) and every image layer / frame image has a *Remove green screen* toggle in the inspector, with screen colour (auto-detected from the picture's edges, or Green/Blue), Similarity, Smoothness and Spill reduction like OBS's Chroma Key. It runs in the shared renderer (WebGL, CPU fallback, `src/lib/chroma.ts`), so the editor, exports and the live OBS page all match. Settings live in `doc.bgKey` and `layer.key`.
- **Animations:** every layer can have an entrance animation (fade, fly in from 4 sides, zoom, pop, bounce, wipe, typewriter) with duration, delay, speed curve and what happens afterwards (stay / leave after N s / loop). Several layers at once: one animation with a stagger. `animState()` in `src/lib/anim.ts` gives a layer's look at time t and the shared renderer applies it, so the editor preview (▶ Animations on the toolbar), GIF/MP4 export (also available for still overlays that have animations) and the live OBS page match. OBS plays them when the source loads; *Replay animations in OBS* in the Live popover restarts them. A group / template can also animate as one block (on top of its elements' own animations) and **loop like a GIF**: everything in it restarts together every cycle (longest animation + pause), so staggered elements never drift, and exports are exactly one cycle long (`doc.groupFx`, `groupTime()`). Each group / template also has its own clock: **Replay template animation** (inspector, or the ↻ icon on its row in the Layers tab) restarts only that template, with every element starting together from 0 at its own delay/duration, in the editor and in OBS (`groupReplay` in the scene). Saving or inserting a template replays it automatically. Animations are saved with templates.
- **Templates:** any selection or group can be saved as a template (Templates tab). A template keeps its layers, frame images and custom fonts, and is stored in this browser's IndexedDB (`tpl:<id>` records). It remembers where it sat on the canvas: inserting puts it back at that spot (scaled to the canvas if the size differs, kept on-canvas, shrunk only if it doesn't fit), always as one parent group with its elements inside, even for a single element. Saving loose layers also groups them on the canvas under the template's name.
- **Pages:** `/` landing page (`index.html` → `src/landing/`), `/editor` the editor (`editor.html` → `src/main.tsx`), `/docs` the user guide, `/obs/<id>` the OBS player. The landing and docs share the animated WebGL background in `src/site/Backdrop.tsx`; the landing hero (`StudioScene.tsx`) draws live Lyro overlays (real `render.ts`) onto a 3D stream screen and phone. **Request access** builds a Discord DM for `src/site/discord.ts` (`DISCORD_USERNAME`; set `DISCORD_USER_ID` to open your profile directly). `/#request-access` opens the dialog.
- **Docs page** (`/docs`, `docs.html` → `src/docs/`): the user guide, opened from the **Docs** button in the top bar (and the login screen). Its demos draw with the real `render.ts` / `anim.ts` / `chroma.ts`, so they stay in step with the editor; the hero is plain WebGL (`Hero3D.tsx`). It loads no Supabase code.
- Dropping an image: on the canvas → new element at the drop point; on the right strip → replaces the background. Ctrl+V pastes an image as an element.
- **Live links for OBS:** every finished render (PNG/GIF/MP4) is published to a fixed URL. See *Live links* below.
- **Slides:** a project holds several slides (the strip under the canvas, `src/components/SlideBar.tsx`). The edited slide lives in the store's `doc` / `bg` / history as before; the others are parked in `slides` (`ParkedSlide`) with their own history, so every editor feature works per slide. `currentSlides()` / `useAllSlides()` give all slides up to date. Assets and fonts are shared by the whole project. **Take** (▶ on a slide, Ctrl+Enter, Alt+1…9) puts a slide on air in OBS; `deckName` names the project / link, `doc.name` is the slide name.
- **Weather** (`doc.weather`; Canvas panel → *Weather*, `WeatherPanel.tsx`): one season (winter / fall / spring / summer) plus the mist and aurora add-ons. `weather.ts` model + event timing (storms, gusts; everything periodic over `WEATHER_LOOP` = 16 s), `weatherAtlas.ts` procedural particle pictures, `weatherGl.ts` the WebGL engine: particles are quads whose motion / 3D tumbling is computed in the vertex shader from the clock (one draw call, no simulation), the atmosphere (mist, sun / rays / clouds, storm haze) is a noise shader at half resolution; the aurora wave is an analytic shader (four parallax ribbon layers, slope-lit, specular crests) drawn at full resolution over only the bottom band it can reach. Two passes per frame (behind / in front of the layers; `3D depth` splits particles by depth). Older projects' `snow` is read as winter; without WebGL winter falls back to the 2D snow (`snow.ts`).
- **Running text** (`TextLayer.marquee`, `drawMarquee` in `render.ts`): one line repeated through the text box at `speed` px/s, cut softly at the edges; redrawn every frame (`hasSmoothMotion`), exports loop one period.
- **Tables** (left panel → *Generate table*; `src/lib/table.ts` templates / contents / sort & paste helpers, `tableDraw.ts` drawing, `tableActions.ts`, `TableInspector.tsx`): a `table` layer with title, headers, rank + medals, rows as flat / cards / pills, six templates; height follows the rows (900-unit design width). New rows slide in and light up (noticed per renderer); `shine` and `scroll` (credits roll through `shown` rows) are endless loops.
- **Brackets** (`src/lib/bracket.ts` model, `bracketDraw.ts` layout + drawing): `design` classic / esports (logo, big name, score box, "M1 - BO5" + date header, sideways time), `orient` horizontal / vertical, bottom → top (laid out on a logical main/cross grid, then mapped to x/y), team `logos` (player name → assetId; `layerAssetIds()` lists every asset a layer uses), per-match `info` (date, time, best-of) and a default `bestOf`. Results animate (`bracketAnim.ts`, detected per renderer like the eliminated marks): the winner's logo + name travel along the link into their row of the next match, the line lights up behind them, the loser greys out and dims.
- **Live comments** (left panel → *Chat*: TikTok / YouTube / Twitch / Kick, `CHAT_SOURCES`; they can share one box, `platforms: ChatSource[] | 'all'`): a `chat` layer that shows live comments, received from Social Stream Ninja's API server (`wss://io.socialstream.ninja/join/<session>/4`, `src/lib/chatFeed.ts`); TikTok has no public chat API, SSN captures it on the streamer's computer. Events (gifts, follows…) are dropped, HTML is reduced to text, avatars load with CORS so the canvas never gets tainted. Drawn by `src/lib/chatDraw.ts` in the shared renderer; the editor and the OBS player each connect (one socket per session). The editor shows sample comments until real ones arrive. Look: `opacity`, `fadeOld` (oldest comment's opacity, by rank, eased while a new one arrives), `topFade`, `enter` (slide / pop / side / fade), `highlight` (+ colour); the inspector's *Play demo* (`setChatDemo`) streams made-up comments in the editor only.
- **Transitions** (`src/lib/transitions.ts` presets, `src/lib/transitionFx.ts` drawing): Cut, Fade, Fade to colour, Swipe, Slide, Zoom, Luma wipes (built-in shapes or a custom picture), GPU effects (pixelate, zoom blur, glitch, ripple, burn, spin; WebGL with premultiplied alpha so transparent overlays blend correctly), Stingers (video with sound, transition point, optional chroma key) and *scene* transitions that play a transition slide designed in the editor. Files for transitions live in `tfiles`. A take uses: the transition picked next to Take → the slide's `transIn` → the project default.
- Editing runs locally; autosave lives in the browser's IndexedDB. Only live links talk to a server. Autosave lives in the browser's IndexedDB.
- `.lyro` files include the background image and any custom fonts the layers use, so a project opens identically on another machine.
- Layout-only `.json` templates from the prototype can still be opened.

## Live links (OBS)

**Live mode** (top bar → *Go live*, Supabase only): every change (all slides and transitions) is sent as a small JSON scene (v2, `src/lib/scene.ts`; links published before slides are v1 and still play) (throttled to ~400 ms) and the OBS page at `/obs/<id>` draws it itself with `render.ts`, the same renderer as the editor. Background, image layers and custom fonts are uploaded once, keyed by content hash (`renders/<user>/blobs/<sha256>.<ext>`); animated backgrounds keep playing in OBS with live text on top. One URL, a few KB per change instead of a full image.

Rendered files are published too: each finished render in the result panel shows these links:
- **Browser Source** `/obs/<id>` (Supabase) or `/live/<name>` (local): transparent player that swaps in new renders.
- **Media / file URL** `/obs/<id>/media` or `/live/<name>.<ext>`: the raw file, for a Media Source with *Local file* off.

**Supabase** (used when `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` are set, see `.env.example`):
1. Run the files in `supabase/migrations/` in order in the SQL editor (table, `live_link()` RPC, `renders` bucket, policies, URL columns, grants, live scenes, slides / takes / operators in `0005_slides.sql`).
2. **Logins** (the editor asks for a username and password; the OBS pages stay public):
   - Authentication → Users → **Add user → Create new user**: email `<username>@lyro.local` (e.g. `admin@lyro.local` → log in as `admin`; any other email also works if it is typed in full), a password, and tick **Auto Confirm User**. One user per person.
   - Authentication → Sign In / Providers: turn **off** "Allow new users to sign up" and "Allow anonymous sign-ins", so only the accounts you added can get in.
   - Each account owns its live links, so the OBS link is the same on every device it logs in from.
3. Realtime settings: keep public channel access allowed (the player listens on `live:<id>`).

**Slides on air:** which slide shows is the link's `take` (`{ slide, transition, seq, by }`), written only by `take_slide()` (owner or operator), `take_with_token()` (Stream Deck key, `api/take.ts`) through `lyro_take()`, which also broadcasts it with `realtime.send` on the private channel `deck:<id>` (anyone may listen, only the database may send). The player (`src/lib/deckPlayer.ts`, used by `/obs/<id>` and the `/control` monitor) preloads every slide and transition file, runs the transition, and falls back to the public `live:<id>` ping and a 3 s poll. `/obs/<id>?slide=<n|name>` pins one slide. `/control` (`control.html` → `src/control/`) is the switcher for owners and operators (their own accounts, added in *Go live → Operators, Stream Deck & slide links…*).

The OBS page shows whichever was published last, the live scene or a rendered file. Every render is a new file in `renders/<user>/<project>/`; after the upload the row stores `file_url` (that render's direct URL) plus the fixed `page_url` / `media_url`, and the same URLs come back to the app; the `live_links` row points the fixed id at the newest one (the previous file is kept, older ones are deleted). Ids are unguessable and the table can't be listed; viewers resolve one id at a time via `live_link()`.

**Vercel:** set Root Directory to `app` and add the two env vars. `vercel.json` rewrites `/editor` to `editor.html`, `/docs` to `docs.html`, `/obs/:id` to `obs.html`, `/control` and `/control/:id` to `control.html`, and `/obs/:id/media` to `api/obs-media.ts` (302 to the newest file). `api/take.ts` serves `/api/take` (Stream Deck).

**Local** (no Supabase env): `live.ts`, a Vite plugin (dev + preview), stores files in `.live/` and serves them under `/live/`.
