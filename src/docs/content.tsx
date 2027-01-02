import type { ReactNode } from 'react'
import { Accordion, Callout, DocLink as A, Kbd, Steps, Tilt } from './ui'
import { MOD } from './kit'
import { AnimPlayground, ChromaDemo, FrameDemo, LayersDemo, TextFxDemo, TimelineDemo } from './demosRender'
import { CanvasSizeDemo, ExportDemo, GroupDemo, LiveFlow, ShortcutsDemo, TemplatesDemo, UiTour } from './demosUi'

export interface Section {
  id: string
  title: string
  group: string
  /** extra words for the search box */
  keywords: string
  /** one-line summary, shown in search results */
  summary: string
  body: () => ReactNode
}

const FEATURES: { id: string; icon: string; title: string; text: string }[] = [
  { id: 'text', icon: 'T', title: 'Live text', text: 'Bundled stream fonts, gradients, glow and outline.' },
  { id: 'frames', icon: '◯', title: 'Frames', text: 'Shaped slots: photos auto-fit and crop to the shape.' },
  { id: 'groups', icon: '⧉', title: 'Groups', text: 'Parent and children, like Photoshop layers.' },
  { id: 'templates', icon: '❖', title: 'Templates', text: 'Save once, drop back at the same spot anywhere.' },
  { id: 'green-screen', icon: '▧', title: 'Green screen', text: 'OBS-style chroma key for images, GIF and video.' },
  { id: 'animations', icon: '✺', title: 'Animations', text: '10 entrances with speed, delay and loops.' },
  { id: 'export', icon: '⇩', title: 'Export', text: 'PNG, GIF or MP4 straight from the browser.' },
  { id: 'live', icon: '●', title: 'Live in OBS', text: 'One URL. Every edit appears on stream.' },
  { id: 'tables', icon: '▦', title: 'Tables', text: 'Donor lists and leaderboards, six templates.' },
  { id: 'tiktok-chat', icon: '💬', title: 'Live chat', text: 'TikTok, YouTube, Twitch and Kick comments on your overlay.' },
  { id: 'slides', icon: '▤', title: 'Slides & transitions', text: 'Many overlays on one URL, switched with stingers and wipes.' },
]


export const SECTIONS: Section[] = [
  {
    id: 'overview', title: 'What is Lyro?', group: 'Getting started', keywords: 'intro about overlay editor stream obs',
    summary: 'An overlay editor for streamers: design once, update live in OBS.',
    body: () => <>
      <p className="lead">Lyro is a browser editor for <b>stream overlays</b>. Import your overlay design (or start from a blank canvas), put live text, images and photo frames on top, animate them, and send the result straight to OBS. Change a name or a score and it updates on stream within half a second.</p>
      <div className="feat-grid">
        {FEATURES.map((f, i) => (
          <Tilt key={f.id} className="reveal">
            <A to={f.id}><span className="feat" style={{ ['--i' as string]: i }}>
              <span className="feat-ico">{f.icon}</span><b>{f.title}</b><span>{f.text}</span><em>Learn more →</em>
            </span></A>
          </Tilt>
        ))}
      </div>
      <Callout kind="note" title="Everything you see is what OBS gets.">The editor, every export and the OBS page all use one shared renderer, so fonts, effects, green screen removal and animations look identical everywhere.</Callout>
    </>,
  },
  {
    id: 'quick-start', title: 'Quick start', group: 'Getting started', keywords: 'begin first steps tutorial how to',
    summary: 'From login to a live overlay in OBS in five steps.',
    body: () => <>
      <p>Your first overlay, from start to OBS, in about two minutes:</p>
      <Steps items={[
        { title: 'Log in', body: <>Use the username (or full email) and password you were given. See <A to="login">Logging in</A>.</> },
        { title: 'Bring in an overlay, or start blank', body: <>Drag a PNG, JPG, WebP, GIF or MP4 onto the page, use <b>Browse files</b>, or choose a canvas size to start blank. Also in <b>File</b> → <i>Import overlay image…</i></> },
        { title: 'Add your elements', body: <>Press <Kbd>T</Kbd> and drag a box to place text, or use the <b>Add</b> buttons at the bottom of the left panel (also under <b>+ Add</b> on the canvas toolbar) for text, images, frames, shapes and widgets. Drop pictures straight onto the canvas.</> },
        { title: 'Style and animate', body: <>Select an element and use the inspector on the right. Its tabs keep things apart: the content first, then <b>Style</b> (font, colours, glow, effects), <b>Motion</b> (animation) and <b>Layout</b> (position, size, rotation). Press <b>▶ Animations</b> on the toolbar to preview.</> },
        { title: 'Go live', body: <>Click <b>Go live</b> in the top bar, copy the <b>Browser Source</b> URL and add it to OBS. From now on every edit shows up on stream. See <A to="live">Live in OBS</A>.</> },
      ]} />
    </>,
  },
  {
    id: 'interface', title: 'The editor at a glance', group: 'Getting started', keywords: 'ui layout panels toolbar inspector top bar tour',
    summary: 'Top bar, left panel, toolbar, canvas and inspector.',
    body: () => <>
      <p>Click the numbered pins (or any area) to see what each part of the editor does.</p>
      <UiTour />
    </>,
  },
  {
    id: 'login', title: 'Logging in', group: 'Getting started', keywords: 'account username password auth supabase sign in log out user',
    summary: 'Accounts are created by the admin in Supabase; anyone else is kept out.',
    body: () => <>
      <p>The editor asks for a <b>username and password</b>. The OBS pages stay public, so OBS never needs to log in.</p>
      <div className="two-col">
        <div className="login-mock reveal">
          <div className="lm-brand"><i>L</i>Lyro</div>
          <b>Log in</b>
          <label>Username or email<span>nova</span></label>
          <label>Password<span>••••••••••</span></label>
          <button>Log in</button>
        </div>
        <div>
          <ul className="ticks">
            <li>Type a <b>username</b> (e.g. <code>nova</code>) or the <b>full email</b> of your account.</li>
            <li>Passwords can contain any character, including <code>!</code>, spaces and symbols.</li>
            <li>Your live links belong to your account, so the OBS URL is the same on every device you log in from.</li>
            <li>Log out from your name at the top right (or <b>File</b> → <i>Log out</i>). It also turns live mode off, asking first while you are live.</li>
          </ul>
        </div>
      </div>
      <h3>For the admin: adding an account</h3>
      <Steps items={[
        { title: 'Open Supabase → Authentication → Users', body: <>Click <b>Add user → Create new user</b>.</> },
        { title: 'Email = username@lyro.local', body: <>For example <code>nova@lyro.local</code> lets that person log in as <code>nova</code>. Any real email also works if they type it in full.</> },
        { title: 'Set a password and tick Auto Confirm User', body: <>One account per person.</> },
        { title: 'Keep sign-ups closed', body: <>Under <b>Sign In / Providers</b>, turn off <i>Allow new users to sign up</i> and <i>Allow anonymous sign-ins</i>, so only the accounts you added can get in.</> },
      ]} />
      <Callout kind="warn" title="Passwords stay in Supabase Auth.">Lyro never stores passwords itself. Never put the Supabase secret / service-role key in the app's environment variables; only the publishable key belongs there.</Callout>
    </>,
  },
  {
    id: 'canvas', title: 'Canvas & overlay', group: 'Building', keywords: 'background import image gif mp4 webp video blank canvas custom size zoom fit transparency grid drop replace',
    summary: 'Import an overlay (image, GIF, WebP, video) or start with a blank canvas of any size.',
    body: () => <>
      <p>The <b>overlay</b> is the background everything sits on. Its size becomes the canvas size (for example 1920 × 1080).</p>
      <div className="fmt-row reveal">
        {[['PNG / JPG', 'still'], ['WebP', 'still or animated'], ['GIF', 'animated'], ['MP4 / WebM / MOV', 'video']].map(([f, d]) => <div key={f} className="fmt"><b>{f}</b><span>{d}</span></div>)}
      </div>
      <ul className="ticks">
        <li><b>Import:</b> drop a file on the empty editor, click <b>Browse files</b>, or use <b>File</b> → <i>Import overlay image…</i>. Later, <i>Replace background…</i> swaps it and keeps your layers.</li>
        <li><b>Drop zones:</b> while dragging a file over the canvas, the middle adds it as a new element and the right strip replaces the background.</li>
        <li><b>Animated overlays</b> keep playing in the editor and in OBS. <Kbd>Space</Kbd> plays or pauses them.</li>
        <li><b>Zoom:</b> the − / + buttons and <b>Fit</b> on the toolbar. The grid button switches the transparent-area checkerboard on and off.</li>
      </ul>
      <CanvasSizeDemo />
      <Callout title="No overlay needed.">A blank canvas is transparent, so it is perfect for floating elements (alerts, lower thirds, webcam frames) on top of your game in OBS.</Callout>
    </>,
  },
  {
    id: 'text', title: 'Text layers', group: 'Building', keywords: 'font typography bold gradient glow outline stroke size letter spacing line height replace fields edit pulse flicker neon shine sparkle diamond glow animation effect fire flame blood drip electric lightning rainbow hologram glitch wave shake heartbeat glitter chase',
    summary: 'Place text, style it with stream fonts, gradients, glow and outline.',
    body: () => <>
      <p>Text layers are the live part of an overlay: names, scores, titles. There are three ways to add one:</p>
      <ul className="ticks">
        <li>Press <Kbd>T</Kbd> (or <b>Draw box</b>) and drag a box on the canvas.</li>
        <li><b>+ Add</b> → <b>Text</b> on the canvas toolbar: a text layer centred on the canvas.</li>
        <li>Double-click a text on the canvas (or press <Kbd>Enter</Kbd>) to edit it in place. <Kbd>Esc</Kbd> or <Kbd>{MOD} Enter</Kbd> finishes.</li>
      </ul>
      <TextFxDemo />
      <p><b>Bold</b> (the <b>B</b> button next to the alignment, or <Kbd>{MOD} B</Kbd>) uses the font's real bold weight when it has one; fonts without one (Bebas Neue, Anton, your own single-weight fonts) get their letters thickened instead, identically in the editor and in OBS.</p>
      <h3>Text effects</h3>
      <p>In the <b>Style</b> tab, under <b>Fill &amp; effects</b>, <b>Text effect</b> adds a looping effect, set by <b>Seconds per cycle</b> (and <b>Effect colour</b> where it has one):</p>
      <ul className="ticks">
        <li><b>Glow</b>: Pulse (swells up, then fades out) and Neon flicker. Picking one turns the glow on.</li>
        <li><b>Shine</b>: Diamond shine (a glint sweeps across, sparkles twinkle) and Glitter.</li>
        <li><b>Elements</b>: Fire (flames rise from the letters), Blood drip (blood runs down and drips off), Blood drip 2 (a splash of blood hits with a jolt, then runs down and drips off) and Electric (lightning crackles around).</li>
        <li><b>Colour</b>: Rainbow, Colour flow, Hologram and Neon chase (light runs around the outline).</li>
        <li><b>Motion</b>: Wave, Shake, Heartbeat and Glitch.</li>
      </ul>
      <p>Effects loop in the editor and in OBS, and a GIF / MP4 export lasts at least one full cycle. They are built to be light: each adds well under a millisecond per frame at 1080p, and when only text effects move the editor and OBS redraw at 30 fps.</p>
      <h3>The Replace tab</h3>
      <p>The <b>Replace</b> tab lists every text layer as a simple field, so you can update all the values (team names, scores, the song title) without touching the canvas. <Kbd>Enter</Kbd> jumps to the next field (<Kbd>Shift Enter</Kbd> adds a new line). Frames and images get a slot there too, to swap their picture. In live mode every change appears in OBS.</p>
      <Callout title="Auto-centred text.">A layer with an empty X or Y stays centred on that axis even when its text gets longer. Use <b>Centre H</b> / <b>Centre V</b> in the Position section to switch back to centring.</Callout>
      <Callout kind="note" title="Your own fonts.">Upload a font file in the Typography section. It is saved inside <code>.lyro</code> project files and templates, and uploaded to OBS automatically in live mode.</Callout>
    </>,
  },
  {
    id: 'images', title: 'Images, GIFs & video', group: 'Building', keywords: 'logo badge sticker paste drop add image media gif video mp4 webm animation opacity original size proportions',
    summary: 'Logos, stickers, GIF animations and videos on top of the overlay.',
    body: () => <>
      <p>Images are layers too: logos, sponsor badges, stickers, decorations. PNG, JPG and WebP stay still; <b>animated GIF / WebP</b> and <b>video</b> (MP4, WebM, MOV) keep looping on top of the overlay, in the editor, in GIF / MP4 exports and in OBS.</p>
      <div className="method-grid">
        {[['Drop', 'Drag a picture, GIF or video onto the canvas. It lands where you drop it.'], ['Paste', <>Copy an image anywhere and press <Kbd>{MOD} V</Kbd> in the editor.</>], ['Button', <><b>+ Add</b> → <b>Image or video</b> on the canvas toolbar.</>]].map(([t, d], i) => (
          <Tilt key={i} className="reveal"><div className="method"><b>{t}</b><span>{d}</span></div></Tilt>
        ))}
      </div>
      <ul className="ticks">
        <li>Drag a corner to resize. <b>Keep proportions</b> is on by default; turn it off to stretch.</li>
        <li><b>Opacity</b> fades the image; <b>Original size</b> resets it to its real pixel size.</li>
        <li>Pictures, GIFs and videos shot on a green screen can be cleaned up with <A to="green-screen">Remove green screen</A>, per layer.</li>
        <li>Videos play muted. A GIF / MP4 export lasts at least as long as the longest video or animation on it.</li>
      </ul>
    </>,
  },
  {
    id: 'carousel', title: 'Carousel', group: 'Building', keywords: 'carousel slideshow slides gallery pictures text caption title slide group rotate transition glitter fade sparkle confetti wipe slide push heart star cube flip shatter ads',
    summary: 'Several pictures or videos taking turns in one box, each handing over with a transition of your choice.',
    body: () => <>
      <p>A <b>carousel</b> shows pictures, GIFs or videos one after the other in the same box, then starts over. Use it for sponsors, a photo gallery or a product rotation, on the overlay or inside an ad.</p>
      <Steps items={[
        { title: 'Add one', body: <>Open <b>+ Add</b> and pick <b>Carousel</b>, then select several files at once. In the Ads popup, use <b>+ Carousel</b> (Texts &amp; media) or <b>Add carousel</b>. An existing picture becomes one with <b>Make a carousel: add pictures…</b> in its Media tab.</> },
        { title: 'Order the pictures', body: <>In the Media tab, hover a thumbnail to move it earlier (‹) or later (›), or remove it (×). <b>+</b> adds more (up to 30).</> },
        { title: 'Place and size each one', body: <>Every picture has its own place and size, and keeps its own proportions (nothing is cropped). <b>Click a thumbnail</b>, then drag and resize it on the canvas; the others stay where they are. While the carousel is selected the canvas holds that picture still; deselect it to watch them take turns.</> },
        { title: 'Pick the transition', body: <>Around 40 of them, with a live preview: <b>Glitter fade</b> and <b>Glowing dust</b> (a ribbon of glittering sand blowing in from beside the picture and on past it; their colours, wind direction and <b>Dust amount</b> are yours to pick), sparkle reveal, confetti, flash, light leak, dip to colour, crossfade, zoom, pixelate, glitch, slides and pushes in four directions, wipes, clock wipe, blinds, falling bars, tiles, circle, diamond, heart, star, raindrops, card flip, cube, spin, shatter, or <b>Random</b> for a different one each time.</> },
        { title: 'Text slides', body: <>A slide can be just text, no picture: press <b>T Text slide</b> (next to +) and it comes right after the slide picked, with a title ready to type. Style it like any text (font, size, colours, glow, outline, effects) and size it by its corner on the canvas; add more texts to the slide if you like. Move it with ‹ › — first, for a carousel that opens with a title: Title → picture 1 → picture 2… It hands over with the same transitions as the pictures.</> },
        { title: 'Texts on a picture', body: <>Click a thumbnail, then <b>Add text to picture N</b>. That text belongs to the picture: it shows only with it and goes over to the next picture with it, in the same transition. Each text is a normal text, so pick it (in the list, or on the canvas) for its own font, size, colours, glow, effects… Each picture can look completely different. Moving or resizing the picture takes its texts along (they keep their place on it and grow or shrink with it); removing the picture removes them. While the carousel plays on the canvas, a click picks whatever is showing: the picture on now, or one of its texts.</> },
        { title: 'A transition per picture', body: <>Under <b>Transition</b>, switch from <b>All pictures</b> to <b>Picture N → N+1</b> to give the picture being placed its own hand-over to the next one; <b>Same as all</b> goes back. A ✦ on a thumbnail marks its own transition, a T its texts.</> },
        { title: 'Timing and fit', body: <><b>Each picture stays</b> sets how long each one shows, <b>Transition length</b> how long the hand-over takes. <b>Stretch</b> (the default) fills each picture's box exactly, <b>Fill</b> crops it to the box, <b>Fit</b> shows it whole inside.</> },
      ]} />
      <p>It moves, resizes, glows and animates like any picture, and plays in the editor, in OBS and in GIF / MP4 exports.</p>
    </>,
  },
  {
    id: 'frames', title: 'Frames', group: 'Building', keywords: 'shape circle hexagon diamond rounded square photo crop fit zoom pan border canva',
    summary: 'Shaped photo slots: whatever you drop in is cropped to fit, like Canva frames.',
    body: () => <>
      <p>A <b>frame</b> is a shaped slot. Drop a photo (or a GIF or video) on it and the photo is scaled to cover the frame and cropped to its shape, whatever size the photo is. Perfect for webcam borders, player cards and guest photos.</p>
      <FrameDemo />
      <Steps items={[
        { title: 'Add a frame', body: <>Open <b>+ Add</b> on the canvas toolbar and pick <b>Frame</b>. An empty frame shows as a grey shape (only in the editor; empty frames are invisible in exports and OBS).</> },
        { title: 'Fill it', body: <>Drop a photo on it (the frame highlights while you drag over it), paste with <Kbd>{MOD} V</Kbd> while it is selected, or use <b>Choose image…</b> in the inspector.</> },
        { title: 'Adjust the crop', body: <><b>Double-click</b> the frame and drag the photo inside it, or use <b>Zoom</b>. <b>Reset fit</b> centres it again.</> },
        { title: 'Style it', body: <>Pick a shape (circle, rounded, square, hexagon, diamond), the corner radius, and a border with its colour and width. For a glow or an outline around it, see <A to="image-glow">Glow &amp; outline on pictures</A>.</> },
      ]} />
    </>,
  },
  {
    id: 'layers', title: 'Layers panel', group: 'Building', keywords: 'order reorder hide show visibility eye rename lock list panel',
    summary: 'Order, hide/show, rename and select layers.',
    body: () => <>
      <p>The <b>Layers</b> tab lists everything on the canvas. The top of the list is drawn on top.</p>
      <LayersDemo />
      <ul className="ticks">
        <li><b>Hide / show:</b> the eye icon on each row (or <Kbd>{MOD} Shift H</Kbd>). Hidden layers keep their settings and are left out of exports and OBS.</li>
        <li><b>Order:</b> the ▲ ▼ arrows on a row. A group moves as one unit.</li>
        <li><b>Rename:</b> double-click a layer's name.</li>
        <li><b>Select several:</b> <Kbd>{MOD}</Kbd>- or <Kbd>Shift</Kbd>-click rows, or Shift-click on the canvas. <Kbd>{MOD} A</Kbd> selects every visible layer.</li>
        <li><b>Duplicate</b> <Kbd>{MOD} D</Kbd> and <b>Delete</b> <Kbd>Del</Kbd> work on the whole selection.</li>
      </ul>
    </>,
  },
  {
    id: 'groups', title: 'Groups', group: 'Building', keywords: 'group ungroup parent children select scale move photoshop multi selection merge flatten background overlay combine nested subgroup folder inside',
    summary: 'Combine elements into one unit that moves, scales and animates together.',
    body: () => <>
      <p>Groups work like folders in Photoshop: one <b>parent</b> with its elements inside. A group moves, scales, hides and animates as one unit, and its elements always stay next to each other in the layer list.</p>
      <GroupDemo />
      <div className="rule-grid">
        {[
          ['Click', 'picks the whole (outer-most) group'],
          ['Double-click', 'goes one level in: a group inside it, then one element'],
          ['Drag a corner', 'scales everything together, text included'],
          ['Shift-click', 'adds or removes from the selection'],
          [`${MOD} G`, 'groups the selection (a single element works too); on a whole group, puts it in a new group'],
          [`${MOD} Shift G`, 'ungroups'],
          [`${MOD} E`, 'merges the selection into one image'],
        ].map(([k, v]) => <div key={k} className="rule reveal"><b>{k}</b><span>{v}</span></div>)}
      </div>
      <p><b>Groups inside groups.</b> Pick whole groups (and layers) and group them: they keep their own groups inside the new one, like folders in folders. In Layers each level is indented and folds open; the arrows move a group or layer among the others in the same group. An outer group's animation wraps the ones inside it, and a looping group restarts everything in it every cycle. Ungroup moves the contents one level up.</p>
      <p><b>The background too.</b> The overlay sits at the bottom of the Layers list as <b>Background</b>. Shift-click it with other layers (or with a group) and group them: it becomes a layer, looking exactly the same, and moves, scales and animates with the rest. The group stays at the background's place at the bottom, so it never covers your other layers.</p>
      <p><b>Merge</b> ({MOD} E) flattens still layers, the background included, into one picture, as they look now. Videos, GIFs, looping effects, animated text and live data (brackets, tables, comments) can't be merged: group them instead. {MOD} Z undoes a merge.</p>
      <p>Select a group to rename it in the inspector, give it a <A to="group-animation">template animation and loop</A>, or <b>Save as template</b>.</p>
    </>,
  },
  {
    id: 'templates', title: 'Templates', group: 'Building', keywords: 'save template reuse insert position coordinates canva library thumbnail',
    summary: 'Save any selection or group and drop it back in at the same spot.',
    body: () => <>
      <p>A <b>template</b> is a saved set of elements you can reuse in any project: a lower third, a webcam frame with its name tag, a "starting soon" block.</p>
      <TemplatesDemo />
      <h3>Saving</h3>
      <ul className="ticks">
        <li>Select a group or some layers, open the <b>Templates</b> tab and click <b>Save selection as template</b> (or the template icon in the inspector).</li>
        <li>Loose layers are grouped on the canvas under the template's name, so the canvas matches what you saved.</li>
        <li>A template keeps its layers, frame photos, custom fonts, animations, loop setting and <b>position</b>.</li>
      </ul>
      <h3>Inserting</h3>
      <ul className="ticks">
        <li>Click a template card. It is placed exactly where it was saved, as one group with its elements inside, even if it has only one element.</li>
        <li>On a canvas of a different size, its position and size are scaled so it lands in the same relative place. It is kept on the canvas and shrunk only if it doesn't fit.</li>
        <li>Its animations replay right away so you see it come in.</li>
        <li>Double-click a template's name to rename it; the bin icon deletes it (click twice to confirm).</li>
      </ul>
      <Callout kind="note" title="Stored in this browser.">Templates live in this browser's storage (IndexedDB). To move them to another computer, save a <code>.lyro</code> project that uses them.</Callout>
    </>,
  },
  {
    id: 'green-screen', title: 'Green screen removal', group: 'Effects', keywords: 'chroma key green blue screen transparent similarity smoothness spill detect obs',
    summary: 'Make the green (or blue) behind a picture, GIF or video transparent.',
    body: () => <>
      <p>Recorded or downloaded something on a green screen? Lyro removes it the way OBS's <b>Chroma Key</b> filter does. It works on the <b>overlay</b> itself and on every <b>image layer</b> and <b>frame photo</b>, whether it is a still image, a GIF, a WebP or a video.</p>
      <ChromaDemo />
      <Steps items={[
        { title: 'Select the image (or click the canvas background)', body: <>For the overlay, select nothing: the inspector shows the background settings.</> },
        { title: 'Turn on Remove green screen', body: <>Lyro detects the screen colour from the picture's edges automatically.</> },
        { title: 'Fine-tune', body: <><b>Similarity</b>: how close to the screen colour a pixel must be to disappear. <b>Smoothness</b>: how soft the edge is. <b>Spill reduction</b>: washes leftover green out of hair and edges. <b>Keep fine details</b> (on by default): keeps thin light lines, small text and logo outlines that would otherwise go with the screen, without a green fringe.</> },
      ]} />
      <div className="fix-grid">
        <div className="fix reveal"><b>Green edges left?</b><span>Raise Similarity a little, then Spill reduction.</span></div>
        <div className="fix reveal"><b>Thin lines or small text of a logo vanish?</b><span>Turn on Keep fine details (it is on unless you turned it off). A picture on a green / blue screen that you compress or resize on import is kept lossless (PNG or lossless WebP), so its details survive the key too. A video made smaller (Resize / Compress) keeps its thin light details through the key as well: they are found by their brightness, which video keeps sharp.</span></div>
        <div className="fix reveal"><b>Parts of the person vanish?</b><span>Lower Similarity. Clothes close to the screen colour need a lower value.</span></div>
        <div className="fix reveal"><b>Dull or uneven screen?</b><span>Use <b>Detect</b>, or pick the colour yourself with the swatch.</span></div>
      </div>
    </>,
  },
  {
    id: 'image-glow', title: 'Glow & outline on pictures', group: 'Effects', keywords: 'image picture frame logo glow outline stroke neon pulse flicker shine diamond rainbow heartbeat effect png transparent burning fire burned charred blood drip splatter electric lightning frozen ice frost toxic smoke holy light dark aura shadow shockwave ripple glitter prism scanner float shake swing spin coin bounce glitch',
    summary: 'A glow, an outline and 25 looping effects (fire, blood, frost, lightning…) on any picture, GIF, video or frame.',
    body: () => <>
      <p>Every <b>image layer</b> and <b>frame</b> has a <b>Glow &amp; outline</b> section in the inspector. The glow and outline follow the picture's own shape, so a transparent PNG logo glows around its outline, not around its box. A green-screened video glows around the person.</p>
      <Steps items={[
        { title: 'Select a picture or frame', body: <>Any still image, GIF, video, frame photo, or the icon of a generator / hook counter.</> },
        { title: 'Turn on Glow and / or Outline', body: <>Pick a colour, a glow size and an outline width.</> },
        { title: 'Pick an effect (optional)', body: <>25 looping effects, with the seconds per cycle and, where it has one, the effect colour. Glow pulse, neon flicker and rainbow glow switch the glow on for you.</> },
        { title: 'Tune it (optional)', body: <><b>Effect opacity</b> makes the effect more see-through while the picture stays solid. <b>Density</b> (25–200%) sets how much of it there is: more flames, drips, sparks, glints or rays, or a stronger float, shake or bounce. Pure motion effects have no opacity of their own.</> },
      ]} />
      <div className="fix-grid">
        <div className="fix reveal"><b>Glow</b><span>Glow pulse, Neon flicker, Rainbow glow</span></div>
        <div className="fix reveal"><b>Shine</b><span>Diamond shine, Glitter, Prism, Scanner</span></div>
        <div className="fix reveal"><b>Elements</b><span>Burning, Burned, Blood drip, Blood drip 2, Blood splatter, Electric, Frozen, Toxic, Smoke</span></div>
        <div className="fix reveal"><b>Magic</b><span>Holy light, Dark aura, Shockwave</span></div>
        <div className="fix reveal"><b>Motion</b><span>Heartbeat, Float, Shake, Swing, Coin spin, Bounce, Glitch</span></div>
      </div>
      <p>Effects loop in the editor, in GIF / MP4 exports and live in OBS. The glow and outline are drawn once and then reused, so dragging and moving stay smooth. Only a change to the picture's size or style redraws them.</p>
      <p><b>Rotation.</b> Every picture and frame can turn around its centre: drag the round handle above it on the canvas (hold <kbd>Shift</kbd> for 15° steps; it settles on straight angles when close), or use <b>Rotation</b> in the inspector (slider, exact degrees, ⟲ 90°, ⟳ 90°, 180°, Reset). Its glow, outline and effect turn with it, and resizing a turned picture keeps the opposite corner in place.</p>
    </>,
  },
  {
    id: 'generator', title: 'Generator counter', group: 'Effects', keywords: 'generator counter count down countdown number icon linked 5 0 objective dead by daylight repair fixed target sparks smoke broken glow green glow-up webgl gears gear jammed',
    summary: 'A round generator icon and a linked number that counts down from 5 to 0, with sparks and smoke until it is fixed, then a green glow-up.',
    body: () => <>
      <p><b>Generator</b> (<b>+ Add</b> → Widgets on the canvas toolbar) places a round generator icon and its number, 5. They are linked but separate: put the icon in one corner and the number anywhere else.</p>
      <div className="method-grid">
        {[['Replace tab', 'Each generator gets a card with its count and big −1 / +1 / reset buttons.'], ['On the canvas', 'Double-click the icon to count down.'], ['Keyboard', <>With the icon or number selected: <Kbd>−</Kbd> counts down, <Kbd>=</Kbd> counts up.</>]].map(([t, d], i) => (
          <Tilt key={i} className="reveal"><div className="method"><b>{t}</b><span>{d}</span></div></Tilt>
        ))}
      </div>
      <ul className="ticks">
        <li>It stops at 0. <b>Reset</b> goes back to <b>Start from</b> (5 by default), in the inspector of the icon or the number.</li>
        <li>The count is the last number in the text, so the number is a normal text layer: change its font, colour, glow or effect, or word it ("GEN 5").</li>
        <li>Deleting the icon or the number removes both. Copying both gives a new, separate generator. Every change shows up live in OBS.</li>
        <li><b>Repair effects</b> (on for new generators): until the count reaches <b>Fixed at</b> (0 by default) the icon is a broken machine, with smoke curling up, sparks bursting out of its edge and an ember glow flickering behind. The moment it reaches the target it <b>glows up</b>: a white-green flash, a shockwave and a burst of rays, then a breathing green aura with light motes rising. Counting up works too: start at 0 and set Fixed at to 5. Pick the glow and spark colours, how many sparks, how much smoke and the size; <b>Test glow-up</b> plays it without changing the count. Drawn with WebGL, smooth in the editor, OBS and exports.</li>
        <li><b>Gears</b> style (pick it at the top of Repair effects): the same smoke, sparks and glow-up, plus three meshed metal gears in front of the icon. While broken they are rusty and <b>jammed</b>: they strain, shudder and snap back, glowing hot where the teeth grind, and the sparks fly out there. From half way to the target they <b>start creeping round</b>, catching now and then, faster with every step. Once fixed they spin up and <b>run smoothly</b>, lit by the glow. Pick the gear metal under <b>Gears</b>.</li>
      </ul>
    </>,
  },
  {
    id: 'hook-counter', title: 'Hook counter', group: 'Effects', keywords: 'hook counter survivor roman numeral I II III claw claws scratch blood eliminated dead by daylight count up picture',
    summary: 'Your own picture with a hook count shown as claw marks: white at I and II, bloody at III, when the picture is eliminated.',
    body: () => <>
      <p><b>Hook counter</b> (<b>+ Add</b> → Widgets) asks for a picture and places it as it is (its own proportions, no frame or outline), with its count next to it (empty to begin with) and a player name under it. All three are linked but can sit anywhere; type the name in the hook counter's card in the Replace tab.</p>
      <div className="method-grid">
        {[['+1', 'Counts empty → I → II → III (Replace tab card, inspector, double-click the picture, or =).'], ['Eliminate now', 'Jumps straight to III.'], ['Reset', 'Empty again: the claw marks and the eliminated look are cleared.']].map(([t, d], i) => (
          <Tilt key={i} className="reveal"><div className="method"><b>{t}</b><span>{d}</span></div></Tilt>
        ))}
      </div>
      <ul className="ticks">
        <li>The player name is never touched by +1, Eliminate now or Reset.</li>
        <li>Each hook is a 3D claw mark, standing upright side by side where the numeral is: one white mark at I, two at II. A new one slashes in from the top.</li>
        <li>At III the marks fill with blood and a third tears in, and the picture turns grey and nearly black with a skull popping in, animated, live in OBS too.</li>
        <li>The blood colour is set in the inspector (Claw colour); the text's size and alignment set the marks' size and place, and its glow glows around them.</li>
        <li><Kbd>−</Kbd> undoes one hook; <Kbd>{MOD} Z</Kbd> undoes an elimination in one step. Swap the picture any time with Replace in the frame settings.</li>
        <li>To show the eliminated effect without eliminating anyone: Eliminated effect → Play without eliminating → <b>Play effect now</b>. It plays once in the editor and on stream (when live), over the whole overlay or a custom area (width, height, left, top), with the effect's own settings; undo never replays it.</li>
      </ul>
    </>,
  },
  {
    id: 'players-item', title: "Player's Item", group: 'Effects', keywords: 'player item card frame players pictures carried items loadout names team roster flames horns colours animation glow outline effect font name style aura fire water wind card effect 3d',
    summary: 'A framed card for a team: each player\'s picture, name and carried item, moving and animating as one.',
    body: () => <>
      <p><b>Player's Item</b> (<b>+ Add</b> → Widgets) adds a card drawn by Lyro: a dark panel with glowing edges and flames, one part per player (up to six): their <b>picture</b>, their <b>name</b> on a bar, and the <b>item</b> they carry. Two layouts (Style → Layout): <b>Bar</b>, one long strip along the bottom with each item beside its player, flames at the ends; and <b>Card</b>, taller, pictures on top and items below, flames up the sides.</p>
      <ul className="ticks">
        <li>Double-click a slot on the canvas (or click it in the inspector's Players tab, or the Replace tab) to pick its picture. Players fill their slot; items fit inside theirs.</li>
        <li>Type the names in the Players tab or the Replace tab; a long name shrinks to fit its bar.</li>
        <li><b>Size and place each picture</b> in its slot: double-click a filled slot (or ⤢ on its thumbnail), then drag to move it and scroll to zoom; the inspector has Zoom, Left / right and Up / down, and Fit again. Width and Height can be set apart (or keeping its proportions). The picture stays cut to its slot, part of the card, and keeps its framing when the card is resized; or turn on <b>Outside the card</b> to show it whole over the card, standing out of it (an avatar popping out of the top), still moving, scaling and showing with the card. Esc or a click outside when done.</li>
        <li>It is one layer: drag a corner to size it (wide for a landscape overlay, or taller; the slots follow); the frame, pictures and names always move together.</li>
        <li><b>Off screen until shown.</b> Press <b>Show</b> (its inspector's Show tab, or its card in the Replace tab): it flies in from the bottom, top, left or right, stays for the time you set, then sinks back out the way it came. <b>Hide</b> sends it out early; Stays for 0 keeps it until Hide. Live in OBS too. In the editor it shows faintly while off screen, so you can still place and fill it.</li>
        <li>Style: colour sets (Frost, Inferno, Toxic, Royal, Mono) or each colour on its own (panel, edges, flames, name bars, names), the names' font, and the flames on or off.</li>
        <li><b>Picture effects</b>: each picture in the card (players and items) can have its own glow, outline and looping effect (fire, frost, sparkles…), the same as any picture: ⤢ on its thumbnail, then <i>Glow, outline &amp; effect</i>. A dot on the thumbnail shows one is set.</li>
        <li><b>Card effect</b> (Style → Card effect): <b>Aura</b>, <b>Fire</b>, <b>Water</b> or <b>Wind</b> wrapped round the whole card, drawn in 3D (WebGL, lit from the top left) in the card's own colours: its Edges and Flames colours, so it follows a colour set or your own colours. Size, Strength and Speed. It loops seamlessly in GIF / MP4 exports and costs nothing while the card is off screen.</li>
        <li><b>Custom name style</b> (Style → Names): the names get a text box's settings: font, weight, size, capitals, letter spacing, solid or gradient fill, glow, outline and looping text effects.</li>
      </ul>
    </>,
  },
  {
    id: 'game-set', title: 'Game set & ads', group: 'Effects', keywords: 'game set match generator killer name tag survivor hook counters ads ad break commercial sponsor show hide panels shrink resize why this pick combo counter pick hero custom layout block colour',
    summary: 'A whole match in one click, and ads on their own: Show ads shrinks the slide into the corner and uncovers the ad blocks.',
    body: () => <>
      <p><b>Game set</b> (<b>+ Add</b> → Widgets) adds a <b>Scoreboard</b> group with everything a match needs, each part a group of its own: a <b>generator</b>, the <b>killer</b>'s name tag (picture + name) and four <b>survivors</b>' hook counters. Like any hook counter, every picture, number and name moves on its own: double-click to go into a group, then drag.</p>
      <p><b>Ads</b> (<b>+ Add</b> → Widgets) is separate: it asks how many ads you want, then adds the ad blocks and the Show / Hide ads switch to any slide, with or without a game set. One ad break per slide; <i>Remove ads</i> in the Ad break card takes it out again.</p>
      <p><b>Several ads</b> share the same blocks, each with its own texts and pictures. The <b>Ads popup</b> (the file button next to Show ads on the canvas toolbar, or <i>Edit ads…</i> in the Replace tab) lists them: add (a copy of the one picked), rename, reorder, remove; fill each one in block by block with a live preview of it on screen; and set each block's background (a gradient or a picture), shared by all ads. Switch the ad on screen with the picker on the toolbar or the chips in the Replace tab, live in OBS too.</p>
      <ul className="ticks">
        <li><b>Show ads</b> (canvas toolbar, or the Ad break card in the Replace tab): the picture (background included) and everything on it shrink smoothly into the top-right corner, and the ad blocks are uncovered in the space it leaves, never a see-through gap: a column on the left (hero art, name and role, "Why this pick?", three titles with their reasons) and a band along the bottom (combo; counter pick).</li>
        <li><b>Hide ads</b>: it all grows back to its full size just as smoothly, covering the blocks again. Speed sets how long it takes. OBS plays it live.</li>
        <li>Each of the eleven blocks has a background of its own: an ice blue gradient to begin with, any two colours, or a picture covering it (Ad break card → Block backgrounds, or the block's shape: Fill → Image).</li>
        <li>Each ad can also have pictures, GIFs and videos of its own, placed anywhere: Ads popup → Pictures &amp; videos → Add picture / video, then drag it on the preview (the corner resizes it) or on the canvas like any layer. They show only while that ad is on and fade in and out with the break; copying an ad copies them, removing an ad removes them.</li>
        <li><b>Custom layout</b>: when adding ads, pick <i>Custom</i> instead of <i>Template</i> for plain blocks (Block 1…N: eleven to begin with, 1 to 24; change it later with <i>How many</i> in Blocks mode, which lays them out again evenly and keeps their colours) and lay each ad out yourself in the Ads popup: <b>+ Text</b> and <b>+ Picture / video</b> add to the ad on its own (inside the ad break's group), dragged on the big layout canvas (the corner sizes them; they snap to the blocks and to each other, Alt places freely). Pick one for every setting a text or picture has, right in the popup: font, colours, effects, animation… Its animation plays each time the ads come in, and when another ad goes on. Or pick <i>Draw my own</i> to start with no blocks and draw them. <i>Blocks</i> mode moves and sizes the blocks (shared by every ad): <i>Draw block</i> (or dragging on an empty spot) draws a new one, snapped to the other blocks' edges; <i>Split</i> cuts the block you click where the dashed line shows (Shift: the other way); dragging the line between two blocks shares their space your way (both follow); <i>Remove</i> takes the picked one out (a neighbour grows into its place). A picked block gets the shape settings on the right: rounded, pill, slanted, triangle…, outline, glow, shadow, turn; drag the picture's dashed edge, or the <i>Ad area</i> slider, to make the whole ad area bigger or smaller (blocks, texts and media follow).</li>
        <li><b>Block colours</b>: tick any of the blocks and the background you pick (solid, gradient with its angle, or a <i>Picture</i>: <i>Fill</i> crops it to cover each block, <i>Fit</i> shows the whole picture, nothing cut even when the block is turned; opacity too) goes on all the ticked blocks at once, in both layouts.</li>
        <li>Drop pictures on the round and square frames; type the texts in the Replace tab. During the break you edit the blocks on the canvas; outside it, the scoreboard.</li>
        <li>It is a transform when drawn: no layer moves, so text never shifts, dragging stays light and the break costs next to nothing to draw.</li>
      </ul>
    </>,
  },
  {
    id: 'bracket', title: 'Tournament bracket', group: 'Effects', keywords: 'bracket tournament single double elimination upper lower grand final reset seed bye challonge esports cup playoff knockout 3rd place logo team date time schedule best of bo5 vertical horizontal design gradient loop replay stretch wider taller',
    summary: 'A live tournament bracket: single or double elimination, any number of players, results set with a click.',
    body: () => <>
      <p><b>Bracket</b> (<b>+ Add</b> → Widgets on the canvas toolbar) asks for a name, the format and the players, one per line in seed order. Byes are added for the top seeds when the count is not a power of two, and those players simply wait for the next round.</p>
      <h3>Design, logos and schedule</h3>
      <div className="fix-grid">
        <div className="fix reveal"><b>Four designs</b><span>Pick one from the picture cards when you create the bracket, or any time in the inspector's <b>Style</b> tab (its colours and fonts come along). <b>Esports</b>: team logo, big team name, a separate score box, "M1 - BO5" and the date above each match, the time on the side. <b>Broadcast</b>: navy cards with a cyan edge, thin white lines, a title banner and a note strip. <b>Neon</b>: blue → magenta chevron plates with dark score plates, date and time over each match. <b>Classic</b>: compact cards.</span></div>
        <div className="fix reveal"><b>Cards fit the names</b><span>New brackets size their cards to the longest team name: short names make them narrower, long ones wider, and the text keeps its size (the element grows; it only shrinks to stay on the canvas). Switch it in the <b>Layout</b> tab: <i>Cards fit the team names</i>. Brackets from older projects keep their fixed width until you switch it on.</span></div>
        <div className="fix reveal"><b>Name style</b><span>In the <b>Style</b> tab, <i>Style the names like a text box</i>: font, weight, bold, capitals, letter spacing, solid or gradient colour, glow, outline and looping text effects for every team name, drawn exactly like a text box. The size stays the design's. With a solid colour, winners and losers still take their own colours.</span></div>
        <div className="fix reveal"><b>Split upper &amp; lower</b><span>A double-elimination bracket can be two elements: <b>Split upper &amp; lower into two elements</b> in the <b>Setup</b> tab. Move, resize and stretch each on its own (the grand final goes with the upper one); players, results, dates, logos, the look and the replay stay the same in both, whichever one you edit. <b>Join back</b> makes it one element again.</span></div>
        <div className="fix reveal"><b>Broadcast banner</b><span>The banner shows the tournament name big in the middle, with a text either side (e.g. <i>Season 4</i>, <i>Oct 15 - 18</i>) and your event logo in a box on the left; the logo also stands in on slots still to be decided. A <b>note</b> strip goes under the bracket (e.g. <i>All series are best of 5</i>). Set them in the <b>Setup</b> tab; empty ones are hidden.</span></div>
        <div className="fix reveal"><b>Horizontal or vertical</b><span>Rounds left → right, or bottom → top (the final on top) for 9:16 and side panels.</span></div>
        <div className="fix reveal"><b>Team logos</b><span><i>Team logos</i> in the inspector's <b>Setup</b> tab: click a slot to import a PNG (GIFs and videos animate). Logos follow the team name, so shuffling keeps them.</span></div>
        <div className="fix reveal"><b>Dates &amp; best of</b><span>Every match in <i>Matches</i> has a date, a time and its own best-of; <i>Best of</i> under Layout sets the default for all.</span></div>
        <div className="fix reveal"><b>Results animate</b><span>Pick a winner and their logo and name travel along the bracket line into the next match, the line lighting up behind them; the loser's logo greys out and their name and line dim. OBS plays it too (exports show the end state).</span></div>
        <div className="fix reveal"><b>Replay in a loop</b><span>Turn on <b>Replay results in a loop</b> (Look) and the whole tournament plays back over and over: round by round the winners travel on and the losers dim, the champion gets the crown, then after a pause it starts again. Loops in the editor, OBS and GIF / MP4 exports.</span></div>
        <div className="fix reveal"><b>Stretch one way</b><span>Drag a side of the bracket on the canvas to make it only wider or only taller: the rounds and matches spread out while the cards and text keep their size. The corner still scales it all. <b>Reset stretch</b> in the inspector brings back its own shape.</span></div>
        <div className="fix reveal"><b>Gradient cards</b><span>Under <b>Card fill</b>, pick <b>Gradient</b>: a preset (Night, Ocean, Sunset, Neon, Gold, Ember) or your own two colours, its direction, and swap. One gradient runs across each whole card.</span></div>
        <div className="fix reveal"><b>Names &amp; lines</b><span><b>Loser's name</b> colours the teams that lost (they still dim). <b>Name outline</b> puts an outline around the team names, with its own colour for the winner. <b>Line thickness</b> and <b>Winner's path thickness</b> set how heavy the bracket lines and the lit path to the next match are.</span></div>
        <div className="fix reveal"><b>Any logo file</b><span>PNG, JPG, WebP, GIF and short videos are used as they are; SVG, AVIF and BMP logos are turned into a PNG when you add them, so they show in OBS too.</span></div>
        <div className="fix reveal"><b>Your text and colours</b><span>Team name font, label font, the winner's name colour, card, lines and accent under <i>Look</i>.</span></div>
      </div>
      <div className="method-grid">
        {[['Single elimination', 'Lose once and you are out. Optional match for 3rd place.'], ['Double elimination', 'A first loss drops you to the lower bracket, a second one knocks you out. The grand final can be reset if the lower-bracket player wins it.'], ['Show', 'Both brackets, the upper only or the lower only (double elimination). Each keeps its own size: resize one, switch, and it comes back as you left it. Switch animation: None, Fade, Slide (up to the lower bracket, down back to the upper), Zoom or Flip, with its time; it plays in OBS too.']].map(([t, d], i) => (
          <Tilt key={i} className="reveal"><div className="method"><b>{t}</b><span>{d}</span></div></Tilt>
        ))}
      </div>
      <ul className="ticks">
        <li>Set a winner by clicking their name in the inspector's <b>Results</b> tab, or by double-clicking it on the canvas; click again to undo. Typing both scores picks the winner too.</li>
        <li>Winners move on and losers drop to the lower bracket by themselves. Changing an earlier result clears only the results that depended on it.</li>
        <li>Renaming players keeps the results; adding, removing or shuffling players starts the bracket over.</li>
        <li>The match being played has an accent edge, the path a winner took is drawn in the accent colour, and the champion gets a crown.</li>
        <li>Themes (Dark, Light, Blood, Neon), the font and every colour are in the inspector. Drag the corners to scale it; the height follows the bracket.</li>
        <li>It is a layer like any other: it animates, exports, and updates live in OBS as you enter results.</li>
      </ul>
    </>,
  },
  {
    id: 'eliminated', title: 'Eliminated mark', group: 'Effects', keywords: 'eliminated dead out knocked skull mark player card scoreboard grey dark tournament battle royale',
    summary: 'Tick a player off: their picture or card goes dark and a skull pops up on top.',
    body: () => <>
      <p>For scoreboards and player cards. A marked picture, frame or text turns grey and nearly black, and a skull pops up over it, in front of everything. Mark a whole group / template (a player card) and it gets one skull in its middle.</p>
      <div className="method-grid">
        {[['Skull button', 'On a picture slot in the Replace tab (it marks the whole card when the picture is part of one), on rows in the Layers tab, or in the inspector header.'], ['Keyboard', <>Select a layer or a group and press <Kbd>K</Kbd>. Press it again to clear the mark.</>]].map(([t, d], i) => (
          <Tilt key={i} className="reveal"><div className="method"><b>{t}</b><span>{d}</span></div></Tilt>
        ))}
      </div>
      <ul className="ticks">
        <li>Switching a mark on or off animates (the card fades to dark, the skull pops in), in the editor and live in OBS.</li>
        <li><b>Eliminated effect:</b> import a video, GIF or animated WebP (frost, fire, blood, glitch…) in the <b>Elim</b> tab (left panel), the inspector of an eliminated card, or the Canvas panel; the Elim tab also lists what is eliminated now. It plays each time a card is eliminated, in full (from its first frame to its last), over the whole overlay (or, if you pick it, just over the card, cut to its shape), once or looping. Its background is removed live: <b>Black screen</b> for effects filmed on black (the light stays, glow included) or <b>Green screen</b> with the same keyer as the green-screen removal. Turn <b>Skull too</b> off to show only the effect.</li>
        <li>Exports show the end state. The mark is saved with the project; templates always come in unmarked.</li>
      </ul>
    </>,
  },
  {
    id: 'snow', title: 'Weather: seasons & mist', group: 'Effects', keywords: 'snow snowflake winter christmas santa sleigh reindeer glitter gold falling star weather particles falling overlay effect wind storm fall autumn leaves gust spring flowers sakura blossom bloom summer sun rays clouds light mist fog smoke aurora wave ribbon glow neon thunder thunderstorm lightning bolt storm flash fireworks firework rocket burst shockwave crackle new year celebration grand finale big start stop play effect replace season 3d webgl',
    summary: 'Winter, fall, spring or summer over the overlay, plus mist, an aurora wave, a thunderstorm and fireworks; drawn in 3D with WebGL.',
    body: () => <>
      <p>Open <b>+ Add → Weather</b> on the canvas toolbar, or the <b>Weather</b> section in the Canvas panel's <b>Scene</b> tab (click an empty spot so nothing is selected). Every card is a live preview: hover it to see it move, click to switch it on (click again to switch it off). One season at a time; <b>Mist</b>, <b>Aurora wave</b>, <b>Thunderstorm</b> and <b>Fireworks</b> are add-ons that work with any season, together, or on their own.</p>
      <div className="fix-grid">
        <div className="fix reveal"><b>❄ Winter</b><span>Snow with crystal flakes up close. <i>Snowstorms</i>: now and then the wind turns and picks up, flakes streak sideways and white gusts blow across. <i>Santa flying by</i>: his sleigh crosses the top every few seconds (you set how often, how fast, how high and which way), trailing gold glitter and falling stars down to the depth you pick.</span></div>
        <div className="fix reveal"><b>🍂 Fall</b><span>Maple, oak, ginkgo and birch leaves tumbling in 3D. <i>Swirling gusts</i> sweep across and spin them round. Leaves: mixed, red maple or golden.</span></div>
        <div className="fix reveal"><b>🌸 Spring</b><span>Sakura, daisies, plumeria and violets drifting down with loose petals; a <i>blooming garden</i> opens flowers along the bottom edge. Opacity to keep it subtle.</span></div>
        <div className="fix reveal"><b>☀ Summer</b><span>A sun just above the top (left, centre or right) with slowly turning light rays, thin white clouds drifting along the top, and floating warm glints.</span></div>
        <div className="fix reveal"><b>🌫 Mist</b><span>Smoky fog curling along the edges, the ground, or everywhere, in a three-colour gradient (presets: Mystic, Dawn, Forest, Smoke, Ember). How far in it reaches, its <i>thickness</i> (thin and wispy → thick and heavy), opacity, drift, and whether it covers your text.</span></div>
        <div className="fix reveal"><b>🌌 Aurora wave</b><span>Glossy ribbons of light flowing along the bottom, layered in depth with shining crests. Colours (presets: Magenta, Northern, Ocean, Sunset, Ice), height (Low / Mid / High), shape (rising at the sides, even, or in the centre), flow, shine, soft edge and intensity.</span></div>
        <div className="fix reveal"><b>⚡ Thunderstorm</b><span>A big lightning storm along the top edge (no clouds): bolts strike down with a flickering leader, a white-hot flash, re-strikes and an afterglow; in a heavy storm they come in clusters, crawlers creep sideways along the top dripping forks, sheet lightning flickers across it and the storm's own glow rumbles between strikes. Near bolts are big and bright, far ones thin and hazy, all forking in 3D. Colours (core → glow → haze; presets: Electric, Violet, Plasma, Toxic, Blood), where along the top (across, sides, left, centre, right), length, storm strength (Light, Storm, Heavy, Wild: up to 48 strikes every 16 s), thickness, forks, glow, sky flash and intensity.</span></div>
        <div className="fix reveal"><b>🎆 Fireworks</b><span>Rockets rise from the bottom with a sparkling trail, hang for a beat at the top (swelling, pulsing, sparks drawn in: the anticipation), then burst with a white flash, a shockwave ring racing out and stars that come alive as flipbook sprites: white-hot, then their colour, cooling to embers, some crackling into pops as they burn out. Each burst lights the sky, the ground and the smoke it leaves behind. <b>Allow big fireworks</b> adds the grand one: a huge two-tone burst with a ring, a gold willow canopy and a crown of crackling salutes, with the deepest boom (once every loop, or as a started show's finale). Shapes: peony, chrysanthemum, ring (tilted in 3D), willow, palm and heart. Colours (presets: Festive, Neon, Gold, Candy, Ember; each shell mixes two, some two-tone), frequency (Calm, Festive, Party, Finale: up to 36 shells every 16 s) in a steady rhythm or in volleys, size and size variety (small quick ones among big slow ones), height, where (across, sides, centre), rockets, crackle, sky light, smoke and intensity. With sound: the mortar's thump, a whistle or whoosh on the way up, the fuse fizzing, the boom (bigger shells louder and deeper, panned to where they burst) and the crackle, each timed to its frame; in the editor (after your first click) and in OBS, not in exports.</span></div>
        <div className="fix reveal"><b>▶ Start season / effect</b><span>In the <b>Replace</b> tab, the <b>Season & effects</b> card starts them live. The first press opens a popup to pick the season and effects and how long the fireworks show lasts (15 s to 5 min, or until stopped); <b>Start</b> plays it. From then on, Start plays it right away (no popup) and the effects stay hidden until started; <b>Stop</b> hides them, ↻ starts over, <b>Settings…</b> opens the popup again. A timed fireworks show stops launching near its end and closes with the grand firework; a season or another effect keeps going until Stop. OBS follows along, and a page reloaded mid-show picks up where it is. Set <b>Shows: Always</b> in the popup to have them always on instead.</span></div>
      </div>
      <ul className="ticks">
        <li><b>Layer</b>: <i>Behind text</i> keeps text clear; <i>3D depth</i> puts far particles behind your text and near ones in front; <i>In front</i> covers everything.</li>
        <li><b>Amount</b>, <b>Size</b>, <b>Speed</b>, <b>Opacity</b> and <b>Wind</b> (left or right) for every season.</li>
        <li>Drawn on the graphics card (WebGL): smooth at 60 fps in the editor and OBS, also while you drag things around. Everything repeats exactly every 16 seconds, so GIF / MP4 exports loop seamlessly.</li>
        <li>Projects made with the old snow open as Winter, looking the same.</li>
      </ul>
    </>,
  },
  {
    id: 'animations', title: 'Animations', group: 'Effects', keywords: 'animation entrance fade fly zoom pop bounce wipe typewriter duration delay easing speed curve loop exit stay powerpoint stagger preview',
    summary: 'Ten PowerPoint-style entrances with duration, delay, speed curve and loop.',
    body: () => <>
      <p>Every layer can have an <b>entrance animation</b>. It plays when the overlay starts: in the preview, in GIF/MP4 exports and when OBS loads your live link.</p>
      <AnimPlayground />
      <div className="anim-ref">
        {[
          ['Fade', 'Appears gradually.'], ['Fly in (4 sides)', 'Slides in from just outside the canvas edge.'], ['Zoom', 'Grows from 30 % while fading in.'],
          ['Pop', 'Springs out from nothing, with a small overshoot.'], ['Bounce', 'Drops in from above and bounces.'], ['Wipe', 'Revealed from left to right.'],
          ['Typewriter', 'Text appears letter by letter (images wipe).'],
        ].map(([t, d]) => <div key={t} className="anim-card reveal"><b>{t}</b><span>{d}</span></div>)}
      </div>
      <h3>Settings</h3>
      <table className="d-table reveal">
        <tbody>
          <tr><th>Duration</th><td>How long the entrance takes.</td></tr>
          <tr><th>Delay</th><td>Wait before it starts, counted from the start of the overlay (or of its template).</td></tr>
          <tr><th>Speed curve</th><td><i>Smooth stop</i>, <i>Smooth</i>, <i>Overshoot</i> or <i>Linear</i>. Bounce and Typewriter use their own.</td></tr>
          <tr><th>Afterwards</th><td><i>Stay</i> on screen, <i>Leave</i> after "Visible for" seconds, or <i>Loop</i>: leave and come back again and again.</td></tr>
        </tbody>
      </table>
      <ul className="ticks">
        <li><b>Preview:</b> changing a setting replays it once. <b>▶ Animations</b> on the toolbar plays everything on repeat until you press Stop.</li>
        <li><b>Several layers at once:</b> select them and pick one animation for all, with a <b>Stagger</b> so they come in one after another.</li>
      </ul>
    </>,
  },
  {
    id: 'group-animation', title: 'Template animation, loop & replay', group: 'Effects', keywords: 'group animation template loop gif repeat cycle pause replay reset sync stagger',
    summary: 'Animate a whole template, loop it like a GIF, and replay it on demand.',
    body: () => <>
      <p>A group or template has two levels of animation, just like in PowerPoint:</p>
      <div className="two-col">
        <Tilt className="reveal"><div className="level"><span>Per element</span><b>Each element's own animation</b><p>Set on each element, with its own delay. That's how you build a sequence: bar first, then the name, then the role.</p></div></Tilt>
        <Tilt className="reveal"><div className="level alt"><span>Per template</span><b>Template animation</b><p>Moves the whole block on top of that, for example the complete lower third fading or flying in as one piece.</p></div></Tilt>
      </div>
      <TimelineDemo />
      <h3>Repeat like a GIF</h3>
      <p>Turn on <b>Repeat like a GIF</b> in the template settings. Everything inside the template restarts together every cycle: <i>longest animation + pause</i>. Because every element follows the same template clock, a staggered sequence stays perfectly in sync forever. Exports of a looping overlay are exactly one cycle long, so the GIF/MP4 loops seamlessly.</p>
      <h3>Replay template animation</h3>
      <ul className="ticks">
        <li>The <b>↻ Replay template animation</b> button (template settings), or the ↻ icon on the group's row in the Layers tab, restarts only that template.</li>
        <li>All its elements start together from zero, each with its own delay and duration, exactly as you set them.</li>
        <li>In live mode the replay also happens in OBS. Saving or inserting a template replays it automatically.</li>
        <li>To restart everything in OBS at once, use <b>Replay animations in OBS</b> in the Go live popover.</li>
      </ul>
    </>,
  },
  {
    id: 'export', title: 'Export', group: 'Output', keywords: 'export png gif mp4 render download fps size matte view result webcodecs',
    summary: 'PNG for still overlays, GIF or MP4 for moving ones.',
    body: () => <>
      <p>Click <b>View result</b> (<Kbd>{MOD} E</Kbd>) to render. What you can export depends on what moves:</p>
      <ExportDemo />
      <ul className="ticks">
        <li><b>Frame rate and output size</b> can be chosen for GIF and MP4.</li>
        <li><b>MP4 has no transparency</b>: transparent areas get a fill colour. For transparent moving overlays in OBS, use <A to="live">live mode</A> instead.</li>
        <li>MP4 export needs WebCodecs, available in Chrome and Edge.</li>
        <li>Every finished render is also published to your live link, so OBS can show it right away.</li>
      </ul>
    </>,
  },
  {
    id: 'live', title: 'Live in OBS', group: 'Output', keywords: 'obs live browser source url link realtime supabase media source stream go live replay',
    summary: 'One Browser Source URL that updates as you edit.',
    body: () => <>
      <p><b>Live mode</b> sends every change to OBS as a tiny scene description. OBS draws it itself with the same renderer as the editor, so text stays sharp, the background keeps moving and animations play on stream.</p>
      <LiveFlow />
      <h3>Setting it up in OBS</h3>
      <Steps items={[
        { title: 'Click Go live in the top bar', body: <>The button turns live, and the popover shows your <b>Browser Source</b> URL with a copy button.</> },
        { title: 'In OBS: Sources → + → Browser', body: <>Paste the URL. Set the width and height to your canvas size (for example 1920 × 1080).</> },
        { title: 'Leave the background transparent', body: <>The page is transparent by default; don't add custom CSS.</> },
        { title: 'Edit away', body: <>Each change shows up in OBS within about half a second. Images and fonts are uploaded once, then only small changes are sent.</> },
      ]} />
      <div className="fix-grid">
        <div className="fix reveal"><b>Media Source instead?</b><span>Every render has a <b>Media / file URL</b> too (untick <i>Local file</i> in OBS).</span></div>
        <div className="fix reveal"><b>Restart animations</b><span><b>Replay animations in OBS</b> in the Go live popover, or replay one template.</span></div>
        <div className="fix reveal"><b>Same link everywhere</b><span>Your link is tied to your account, not the computer.</span></div>
      </div>
    </>,
  },
  {
    id: 'running-text', title: 'Running text', group: 'Effects', keywords: 'marquee ticker scrolling news running text crawl moving line',
    summary: 'A text that keeps scrolling through its box, news-ticker style.',
    body: () => <>
      <p>Select a text layer and turn on <b>Running text</b> in the inspector. The text box becomes the window it runs through, on one line, endlessly; a narrow box is widened to most of the canvas.</p>
      <div className="fix-grid">
        <div className="fix reveal"><b>Speed &amp; direction</b><span>Slow / Normal / Fast or any speed in px per second, moving left or right, with the gap between repeats.</span></div>
        <div className="fix reveal"><b>Soft edges</b><span>The text fades in and out at both ends of the box.</span></div>
        <div className="fix reveal"><b>Your style</b><span>Font, colours, glow and outline come along; looping text effects pause while it runs. Exports loop seamlessly.</span></div>
      </div>
    </>,
  },
  {
    id: 'tables', title: 'Tables (donors, leaderboards)', group: 'Building', keywords: 'table donation donors donatur supporters leaderboard list rows columns sort paste spreadsheet excel sheets template rank medals scroll credits',
    summary: 'A styled table on the overlay: donors, top supporters, a leaderboard or a schedule.',
    body: () => <>
      <p><b>Table</b> (<b>+ Add</b> → Widgets) asks what it lists (Donations, Top supporters, Leaderboard, Schedule or Blank), how many columns and rows, and a template, with a live preview.</p>
      <div className="fix-grid">
        <div className="fix reveal"><b>Six templates</b><span>Neon, Gold, Glass, Esports, Minimal and Candy. Change any colour, the fonts, opacity, corners and the row style (flat, cards, pills) after.</span></div>
        <div className="fix reveal"><b>Add a row fast</b><span>The inspector's <i>Add a row</i>: type, press Enter. New on top, at the bottom, or kept sorted by the amount. On stream it slides in and lights up.</span></div>
        <div className="fix reveal"><b>Like a spreadsheet</b><span>Edit cells in place, move or delete rows, add up to 8 columns (name, alignment, width), sort by any column (amounts like "Rp 250.000" sort as numbers), or paste rows from Excel / Google Sheets.</span></div>
        <div className="fix reveal"><b>Rank &amp; medals</b><span>A rank column with gold, silver and bronze for the top three, a light sweeping over #1, amounts in the accent colour.</span></div>
        <div className="fix reveal"><b>Long lists</b><span>Set <i>Rows shown</i> and <i>Roll through the rest</i>: the list rolls by like credits.</span></div>
      </div>
    </>,
  },
  {
    id: 'tiktok-chat', title: 'Live comments: TikTok, YouTube, Twitch, Kick', group: 'Output', keywords: 'tiktok youtube twitch kick pop-out chat comments live social stream ninja ssn youtube twitch kick viewers messages feed',
    summary: 'Show your TikTok, YouTube, Twitch and Kick live comments on the overlay, in the editor and in OBS.',
    body: () => <>
      <p>The <b>Live chat</b> buttons in the <b>+ Add</b> menu on the canvas toolbar (<b>TikTok</b>, <b>YouTube</b>, <b>Twitch</b>, <b>Kick</b>) add a box that shows your live comments as they come in: newest at the bottom, with profile pictures and names. Press several and the platforms share one box, each comment labelled. Lyro reads the comments through <b>Social Stream Ninja</b>, a free tool that captures them on your computer (TikTok has no public chat API, and this way YouTube needs no API key or quota).</p>
      <Steps items={[
        { title: 'Install Social Stream Ninja', body: <>From <code>socialstream.ninja</code>: the Chrome extension or the desktop app.</> },
        { title: 'Open your chats', body: <><b>TikTok:</b> open your LIVE page (or its pop-out chat). <b>YouTube:</b> open your stream's pop-out chat (chat menu ⋮ → <i>Pop-out chat</i>, or <code>youtube.com/live_chat?v=VIDEO_ID</code>). <b>Twitch:</b> <code>twitch.tv/popout/CHANNEL/chat</code>. <b>Kick:</b> your channel's (pop-out) chat on kick.com. Turn Social Stream on for each tab and keep them open.</> },
        { title: 'Turn on the API', body: <>Social Stream settings → <i>Global settings → Mechanics</i>: turn on <b>Enable remote API control of extension</b> and <b>Send chat messages to API server</b>.</> },
        { title: 'Paste the session ID', body: <>Click a <b>Chat</b> button in Lyro and paste your Social Stream session ID in the inspector. The status turns <b>Connected</b>; <b>Test comment</b> shows a sample.</> },
        { title: 'Go live', body: <>The OBS page connects by itself and shows the comments; the editor can be closed.</> },
      ]} />
      <div className="fix-grid">
        <div className="fix reveal"><b>Only comments</b><span>Gifts, follows, likes and joins are left out. Lyro only reads; nothing is posted.</span></div>
        <div className="fix reveal"><b>Pick platforms</b><span>Any mix of TikTok, YouTube, Twitch and Kick in one box; <b>All</b> also shows Facebook, Instagram… whatever Social Stream captures.</span></div>
        <div className="fix reveal"><b>Your style</b><span>Presets (Glass, Solid, Minimal, Neon), font, size, colours, bubble, profile pictures, how many comments, and fade after N seconds. <b>▶ Play demo</b> streams made-up comments in the editor while you style it.</span></div>
        <div className="fix reveal"><b>Fading &amp; motion</b><span>Box opacity; older comments get dimmer the higher they go (newest always 100%); a soft top edge; new comments slide up, pop, come in from the side or fade, and light up for a moment.</span></div>
      </div>
      <Callout kind="note" title="Keep your OBS link private">The session ID travels with the overlay so OBS can connect: anyone with your OBS link could read it.</Callout>
    </>,
  },
  {
    id: 'slides', title: 'Slides & transitions', group: 'Output', keywords: 'slides scenes multiple overlays switch take on air program transition stinger luma wipe fade cut swipe slide zoom pixelate glitch burn operator control stream deck companion dock switcher',
    summary: 'Several overlays on one OBS link, switched live with transitions.',
    body: () => <>
      <p>A project can hold several <b>slides</b> (Starting soon, BRB, Scoreboard, Ending…). OBS keeps <b>one Browser Source URL</b>; whoever runs the stream decides which slide is <b>on air</b>, in any order, and how it changes over.</p>
      <h3>Building slides</h3>
      <Steps items={[
        { title: 'Add a slide', body: <>The <b>Slides</b> tab of the left panel lists them top to bottom, like PowerPoint: <b>+ New slide</b> → <i>Import image, GIF or video</i> (or drop a file on the list; big files get the resize / compress choice), a blank canvas (same size, a preset or your own W × H), or <i>Duplicate this slide</i>. Click a slide to edit it; everything (text, frames, animations, undo) works per slide.</> },
        { title: 'Name and order', body: <>Double-click a name to rename it. The <b>⋯</b> menu (or right-click) moves it up or down, duplicates or deletes it.</> },
        { title: 'Go live once', body: <>One link for the whole project. Every slide and transition is uploaded, so switching never waits for a download.</> },
      ]} />
      <h3>Putting a slide on air</h3>
      <p>Hover a slide and press <b>▶</b>, press <b>Take</b> for the slide you are editing (<Kbd>{MOD} Enter</Kbd>), or <Kbd>Alt 1</Kbd>…<Kbd>Alt 9</Kbd> for slide 1–9. Editing a slide that isn't on air never shows up on stream until you take it.</p>
      <h3>Transitions</h3>
      <p>Which transition a take uses: the one picked in <b>Next take</b> above the slides; else the slide's own <i>Transition into this slide</i> (slide menu); else the project default (★ in <b>Transitions…</b>).</p>
      <div className="fix-grid">
        <div className="fix reveal"><b>Like OBS</b><span>Cut, Fade, Fade to colour, Swipe, Slide, Luma wipe (straight, diagonal, iris, diamond, clock, blinds, checkerboard, dissolve).</span></div>
        <div className="fix reveal"><b>Effects</b><span>Zoom, Pixelate, Zoom blur, Glitch, Ripple, Burn and Spin, drawn on the GPU.</span></div>
        <div className="fix reveal"><b>Custom</b><span>Stinger video (with sound and a transition point), your own luma wipe picture, a sound on any transition, or a transition <b>designed in Lyro</b>.</span></div>
      </div>
      <Callout kind="note" title="Stingers with sound">Use a WebM with transparency, or an MP4 on a green screen and turn on <b>Remove green screen</b> in the stinger. When you upload one you can <b>resize</b> or <b>compress</b> it first (saved as WebM with VP9 + Opus: transparency and sound are kept), so it loads instantly in OBS. Set the <b>Transition point</b> to the moment it covers the screen. In OBS tick <i>Control audio via OBS</i> on the Browser Source to hear stingers and sounds in the mixer.</Callout>
      <p><b>Designed in Lyro:</b> <i>+ Slide → Design a transition…</i> adds a transition slide. Build it like any slide: elements that animate in to cover the screen and "leave after" to clear it. The slides switch at its transition point.</p>
      <h3>Operators, phones and Stream Deck</h3>
      <Steps items={[
        { title: 'Control page', body: <>Go live → copy <b>Control page</b> (<code>/control/…</code>). It shows a live preview, every slide and the transitions. Open it on a phone or add it to OBS as a <i>Custom Browser Dock</i>.</> },
        { title: 'Operators', body: <>Go live → <b>Operators, Stream Deck &amp; slide links…</b> → add someone by username. They log in with their own account and can take slides and pick transitions, but can't edit the design.</> },
        { title: 'Stream Deck', body: <>In the same dialog, <b>Create key</b> gives a URL like <code>/api/take?id=…&amp;key=…&amp;slide=2</code>. Use it in a Stream Deck <i>Website</i> action or Companion. <code>slide</code> accepts a number, a name, <code>next</code> or <code>prev</code>.</> },
        { title: 'One slide per source', body: <>Add <code>?slide=2</code> to the Browser Source URL to always show that slide, whatever is on air.</> },
      ]} />
    </>,
  },
  {
    id: 'projects', title: 'Projects & autosave', group: 'Output', keywords: 'save open project lyro file autosave indexeddb reset undo redo history',
    summary: 'Autosave in the browser, .lyro files to move projects around.',
    body: () => <>
      <div className="method-grid">
        <Tilt className="reveal"><div className="method"><b>Autosave</b><span>Every change is saved in this browser. Close the tab and it's all there next time. The top bar shows "Saved on this device".</span></div></Tilt>
        <Tilt className="reveal"><div className="method"><b>.lyro files</b><span><Kbd>{MOD} S</Kbd> saves one file with the overlay, images, fonts and all settings. <Kbd>{MOD} O</Kbd> opens it on any computer.</span></div></Tilt>
        <Tilt className="reveal"><div className="method"><b>Undo history</b><span><Kbd>{MOD} Z</Kbd> / <Kbd>{MOD} Shift Z</Kbd>. Typing and nudging count as one step each.</span></div></Tilt>
      </div>
      <h3>Reset</h3>
      <p><b>Reset</b> in the top bar (also <b>File → New / reset project…</b>) has two modes: <i>Keep the overlay</i> removes all layers (can be undone), and <i>Blank canvas</i> removes everything including the overlay (can't be undone). Uploaded fonts and templates are kept in both.</p>
    </>,
  },
  {
    id: 'shortcuts', title: 'Keyboard shortcuts', group: 'Reference', keywords: 'keyboard shortcuts hotkeys keys ctrl cmd',
    summary: 'Every shortcut, with a live tester.',
    body: () => <>
      <p>On a Mac, use <Kbd>⌘</Kbd> wherever it says Ctrl. Click the box below and press any combination to see what it does.</p>
      <ShortcutsDemo />
    </>,
  },
  {
    id: 'faq', title: 'Troubleshooting', group: 'Reference', keywords: 'faq help problem error not working fix issue question',
    summary: 'Answers to common questions.',
    body: () => <Accordion items={[
      { q: 'OBS shows nothing', a: <>Check that live mode is on (the Go live button is lit), that the Browser Source URL is the one from the popover, and that the source's width and height match your canvas. Hidden layers are not shown in OBS.</> },
      { q: 'It works in one OBS but a video is missing on another PC', a: <>The same URL works in any number of OBS setups at once. A file that one PC can't decode is left out instead of blanking the overlay. HEVC (H.265) videos, common from iPhones and Macs, need a hardware decoder many PCs lack, so going live uploads them converted to H.264 (once; a toast shows while it converts). Older projects get converted the next time you edit while live.</> },
      { q: 'The login says my username is wrong', a: <>Type the username without <code>@lyro.local</code>, or the full email exactly as the admin created it. Ask the admin to check that the account exists and was <b>Auto Confirmed</b>.</> },
      { q: 'My animation doesn\'t play in OBS', a: <>Animations play when the source loads. Use <b>Replay animations in OBS</b> in the Go live popover, or replay the template. Make sure the layer isn't hidden.</> },
      { q: 'The GIF export has rough edges', a: <>GIF has only 256 colours and no soft transparency, so soft edges are flattened on a matte colour. Pick a matte close to where it will be shown, or use MP4 / live mode for the best quality.</> },
      { q: 'Green edges remain after removing the green screen', a: <>Raise <b>Similarity</b> slightly, then <b>Spill reduction</b>. If the subject starts disappearing, go back down: uneven lighting on the screen is the usual cause.</> },
      { q: 'Where are my templates?', a: <>Templates are stored per browser. Another browser or computer starts with an empty list. Save a <code>.lyro</code> project to carry the content over.</> },
      { q: 'Can I export an MP4 with transparency?', a: <>No: MP4 has no alpha channel, so transparent areas get a fill colour. For a transparent animated overlay, use the live Browser Source.</> },
      { q: 'The editor feels slow', a: <>Stop the ▶ Animations preview when you don't need it (it plays on repeat), and hide layers you're not working on. Very large video overlays cost the most.</> },
    ]} />,
  },
]
