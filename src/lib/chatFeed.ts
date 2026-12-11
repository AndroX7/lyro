/**
 * Live comments from Social Stream Ninja (SSN): it captures TikTok (and YouTube, Twitch, Kick…) chat
 * on the streamer's computer and relays it through its API server. We only listen:
 *   wss://io.socialstream.ninja/join/<session>/4   (channel 4 = chat, needs SSN's
 *   "Send chat messages to API server" on)
 * One connection per session id, shared by every chat layer using it. Messages are plain objects
 * ({ chatname, chatmessage, chatimg, type, event… }); events (follows, gifts…) and private messages
 * are dropped, so only comments remain.
 */

export interface ChatMsg {
  id: string
  name: string
  text: string
  avatar: string | null
  /** source platform, lower-case ("tiktok", "youtube", "twitch"…) */
  type: string
  nameColor: string | null
  /** performance.now() when it arrived */
  at: number
}

export type ChatStatus = 'connecting' | 'live' | 'error'

interface Feed {
  ws: WebSocket | null
  msgs: ChatMsg[]
  status: ChatStatus
  retry: ReturnType<typeof setTimeout> | undefined
  closed: boolean
}

const KEEP = 60
const feeds = new Map<string, Feed>()
const listeners = new Set<() => void>()
let version = 0
const emit = () => { version++; for (const l of listeners) l() }
/** bumps on every change (for React's useSyncExternalStore) */
export const chatVersion = () => version

/** Called whenever a comment arrives, an avatar loads or a connection changes. */
export function onChat(cb: () => void) {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export const validSession = (s: string) => /^[\w-]{3,80}$/.test(s.trim())

/** Keep connections open for exactly these session ids. */
export function syncChatFeeds(sessions: Iterable<string>) {
  const want = new Set([...sessions].map(s => s.trim()).filter(validSession))
  for (const [s, f] of feeds) if (!want.has(s)) { close(f); feeds.delete(s) }
  for (const s of want) if (!feeds.has(s)) open(s)
}

export function chatMessages(session: string): readonly ChatMsg[] {
  const real = feeds.get(session.trim())?.msgs ?? []
  if (!demo) return real
  return [...real, ...demo.msgs].sort((a, b) => a.at - b.at).slice(-KEEP)
}

/* ---------- demo (editor only): a stream of made-up comments to style the box with ---------- */

const DEMO_LINES: [string, string][] = [
  ['nova.gg', 'Let\'s gooo 🔥🔥🔥'], ['rizky_live', 'That clutch was insane'], ['anya', 'Hi from Jakarta! 👋'],
  ['budi.santoso', 'GG WP both teams'], ['kaito', 'Who\'s winning this?'], ['mod_team', 'Remember to follow for the next match ❤️'],
  ['sora', 'first time here, love the overlay'], ['dimas_07', 'ALPHA ALPHA ALPHA'], ['lunaa', 'can you play one more round pls'],
  ['xavier', 'that was a 1v3 😱'], ['putri', 'hello from Bandung 🌧️'], ['reza.gaming', 'W stream'],
]
let demo: { msgs: ChatMsg[]; timer: ReturnType<typeof setInterval>; stop: ReturnType<typeof setTimeout>; n: number } | null = null

export const chatDemoOn = () => !!demo

/** Start / stop a demo: a made-up comment from one of `types` every ~1.4 s, for a minute. Never leaves this page. */
export function setChatDemo(on: boolean, types: string[] = ['tiktok']) {
  if (demo) { clearInterval(demo.timer); clearTimeout(demo.stop); demo = null }
  if (on) {
    const d = { msgs: [] as ChatMsg[], n: 0, timer: 0 as unknown as ReturnType<typeof setInterval>, stop: 0 as unknown as ReturnType<typeof setTimeout> }
    const tick = () => {
      const [name, text] = DEMO_LINES[d.n % DEMO_LINES.length]
      d.msgs = [...d.msgs, { id: `demo-${d.n}`, name, text, avatar: null, type: types[d.n % types.length] ?? 'tiktok', nameColor: null, at: performance.now() }].slice(-KEEP)
      d.n++
      emit()
    }
    d.timer = setInterval(tick, 1400)
    d.stop = setTimeout(() => setChatDemo(false), 60_000)
    demo = d
    tick()
  }
  emit()
}
export const chatStatus = (session: string): ChatStatus | null => feeds.get(session.trim())?.status ?? null

/** Show a made-up comment (the editor's "Test comment"); it is never sent anywhere. */
export function pushTestComment(session: string, msg: Partial<ChatMsg> = {}) {
  const f = feeds.get(session.trim())
  if (!f) return
  add(f, { id: 'test-' + Math.random().toString(36).slice(2), name: 'lyro_tester', text: 'This is how comments will look 👋', avatar: null, type: 'tiktok', nameColor: null, at: performance.now(), ...msg })
}

function close(f: Feed) {
  f.closed = true
  clearTimeout(f.retry)
  f.ws?.close()
}

function open(session: string) {
  const f: Feed = { ws: null, msgs: [], status: 'connecting', retry: undefined, closed: false }
  feeds.set(session, f)
  connect(session, f, 0)
}

function connect(session: string, f: Feed, attempt: number) {
  if (f.closed) return
  f.status = 'connecting'
  emit()
  let ws: WebSocket
  try {
    ws = new WebSocket(`wss://io.socialstream.ninja/join/${encodeURIComponent(session)}/4`)
  } catch {
    f.status = 'error'
    emit()
    return
  }
  f.ws = ws
  ws.onopen = () => { f.status = 'live'; attempt = 0; emit() }
  ws.onmessage = e => {
    if (typeof e.data !== 'string') return
    let data: unknown
    try { data = JSON.parse(e.data) } catch { return }
    const m = parse(data)
    if (m) add(f, m)
  }
  ws.onerror = () => ws.close()
  ws.onclose = () => {
    if (f.closed || f.ws !== ws) return
    f.status = 'error'
    emit()
    // back off a little on repeated failures (3 s … 30 s)
    f.retry = setTimeout(() => connect(session, f, attempt + 1), Math.min(30_000, 3000 * (attempt + 1)))
  }
}

function add(f: Feed, m: ChatMsg) {
  if (f.msgs.some(x => x.id === m.id)) return
  f.msgs = [...f.msgs, m].slice(-KEEP)
  if (m.avatar) loadAvatar(m.avatar)
  emit()
}

let seq = 0

/** An SSN payload → a comment, or null for events, commands and anything without a name and text. */
export function parse(raw: unknown): ChatMsg | null {
  if (!raw || typeof raw !== 'object') return null
  let d = raw as Record<string, unknown>
  // some relays wrap the message
  if (d.overlayNinja && typeof d.overlayNinja === 'object') d = d.overlayNinja as Record<string, unknown>
  if (d.event || d.private === true) return null
  const name = typeof d.chatname === 'string' ? d.chatname.trim() : ''
  const rawText = typeof d.chatmessage === 'string' ? d.chatmessage : ''
  if (!name || !rawText) return null
  const text = (d.textonly === true ? rawText : htmlToText(rawText)).replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!text) return null
  const img = typeof d.chatimg === 'string' && /^(https:\/\/|data:image\/)/.test(d.chatimg) ? d.chatimg : null
  const color = typeof d.nameColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(d.nameColor) ? d.nameColor : null
  return {
    id: d.id != null ? String(d.id) : `m${++seq}`,
    name: name.slice(0, 40),
    text,
    avatar: img,
    type: typeof d.type === 'string' ? d.type.toLowerCase().slice(0, 20) : '',
    nameColor: color,
    at: performance.now(),
  }
}

/** Comments may hold HTML (emotes as <img>): keep the text, emotes become their alt text. Never inserted into the page. */
function htmlToText(html: string) {
  if (!/[<&]/.test(html)) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('img').forEach(img => img.replaceWith(img.getAttribute('alt') ?? ''))
  return doc.body.textContent ?? ''
}

/* ---------- avatars ---------- */

const avatars = new Map<string, HTMLImageElement | 'loading' | 'failed'>()

/**
 * Avatars load with CORS so they never "taint" the canvas (that would break transitions and exports);
 * a server without CORS just gets the initial-letter circle instead.
 */
function loadAvatar(url: string) {
  if (avatars.has(url)) return
  if (avatars.size > 300) avatars.clear()
  avatars.set(url, 'loading')
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.referrerPolicy = 'no-referrer'
  img.onload = () => { avatars.set(url, img); emit() }
  img.onerror = () => avatars.set(url, 'failed')
  img.src = url
}

export function avatarImage(url: string | null): HTMLImageElement | null {
  const a = url ? avatars.get(url) : undefined
  return a instanceof HTMLImageElement ? a : null
}
