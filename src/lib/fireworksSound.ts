import type { FireworkSound, Fireworks } from '../types'
import { KIND_LIFE, type Shell, burstAt, launchesIn, shellsOf } from './fireworks'
import { type SynthBank, synthBank } from './fireworksSynth'

/**
 * The fireworks' sound: per shell a mortar thump at the launch, a whistle or a whoosh on the way up,
 * the fuse fizzing while it hangs (the anticipation), the boom at the burst and a crackle as crackling
 * stars pop. All synthesised once into a few buffers (no files to load), in a worker so the drawing never
 * stalls for it; each sound is one buffer source with a gain and a stereo pan (by where on the screen it happens).
 *
 * Timing: the shells' timeline is the drawing's (shellsOf), so every sound is scheduled on the Web Audio
 * clock for the moment its frame is on screen: the renderer's clock is mapped to the audio output time
 * (getOutputTimestamp, which includes the output latency), a little ahead (LOOKAHEAD), so a busy frame
 * never makes a boom late. Sounds whose moment has passed by more than a frame or two are skipped
 * rather than played out of step.
 */

const LOOKAHEAD = 0.3
/** the frame drawn now reaches the screen about this much later */
const DISPLAY_LAG = 0.022
/** a sound more than this late is skipped (it would no longer match the picture) */
const LATE = 0.06

let ac: AudioContext | null = null
let master: GainNode | null = null
let bank: Bank | null = null
let bankLoading = false
const onBank: ((b: Bank) => void)[] = []
let muted = false

interface Bank { boom: AudioBuffer[]; crackle: AudioBuffer; whistle: AudioBuffer; whoosh: AudioBuffer; fuse: AudioBuffer; thump: AudioBuffer }

/** the control page's monitor is silent (like the elimination sound) */
export function setFireworksMuted(m: boolean) { muted = m; if (m) stopAll() }

/**
 * The audio context. Opening it takes the browser a moment (~0.25 s on a Mac, the sound device opening,
 * blocking), so it is never made inside a frame: on the first click or key (which a tab needs anyway
 * before it may play sound), or when the browser is idle (OBS, which needs no click). Null until then.
 */
let wanted = false
function open() {
  if (ac) { if (ac.state !== 'running') void ac.resume().catch(() => {}); return }
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) return
  try { ac = new AC({ latencyHint: 'interactive' }) } catch { return }
  // a limiter at the end: many booms at once never clip
  const comp = ac.createDynamicsCompressor()
  comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.25
  master = ac.createGain()
  master.connect(comp)
  comp.connect(ac.destination)
  loadBank(ac)
}
function context(): AudioContext | null {
  if (ac) return ac
  if (!wanted) {
    wanted = true
    for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, open, { capture: true, passive: true })
    if (typeof requestIdleCallback === 'function') requestIdleCallback(open, { timeout: 1500 })
    else setTimeout(open, 300)
  }
  return null
}

/** the sounds, synthesised in a worker (null until they are ready; meanwhile the show is silent) */
function loadBank(ctx: AudioContext): Bank | null {
  if (bank || bankLoading) return bank
  bankLoading = true
  const done = (sb: SynthBank) => {
    const mk = (clip: Float32Array[]) => {
      const b = ctx.createBuffer(clip.length, clip[0].length, ctx.sampleRate)
      clip.forEach((d, c) => b.getChannelData(c).set(d))
      return b
    }
    bank = { boom: sb.boom.map(mk), crackle: mk(sb.crackle), whistle: mk(sb.whistle), whoosh: mk(sb.whoosh), fuse: mk(sb.fuse), thump: mk(sb.thump) }
    for (const f of onBank.splice(0)) f(bank)
  }
  try {
    const wk = new Worker(new URL('./fireworksSynth.worker.ts', import.meta.url), { type: 'module' })
    wk.onmessage = (e: MessageEvent<SynthBank>) => { done(e.data); wk.terminate() }
    wk.onerror = () => { wk.terminate(); setTimeout(() => done(synthBank(ctx.sampleRate)), 0) }
    wk.postMessage(ctx.sampleRate)
  } catch {
    // no workers here: made on the main thread, once
    setTimeout(() => done(synthBank(ctx.sampleRate)), 0)
  }
  return null
}

/* ---------- scheduling ---------- */

interface Playing { src: AudioBufferSourceNode; at: number; key: string }
const playing: Playing[] = []
/** events already scheduled (loop number : shell : sound), so two renderers of one show play it once */
const done = new Map<string, number>()
/** the timeline last heard, and how far ahead it is scheduled (renderer clock) */
let lastKey = ''
let ahead = -Infinity
/** when a renderer last drew a show with sound (performance.now) */
let lastLive = -Infinity
const launches: number[] = []

function stopAll() {
  for (const p of playing) { try { p.src.stop() } catch { /* not started */ } }
  playing.length = 0
  done.clear()
  ahead = -Infinity
}

/** drop sounds not yet started (the timeline changed under them) */
function dropPending(now: number) {
  for (let i = playing.length - 1; i >= 0; i--) {
    const p = playing[i]
    if (p.at > now + 0.005) { try { p.src.stop() } catch { /* fine */ } playing.splice(i, 1); done.delete(p.key) }
  }
}

/** the audio time at which something drawn for renderer clock `c` is on screen (`now`: the renderer clock at performance time `pAt` ms) */
function audioTimeOf(ctx: AudioContext, c: number, now: number, pAt: number) {
  const pnow = performance.now()
  const perf = pAt + (c - now + DISPLAY_LAG) * 1000
  const lat = (ctx as AudioContext & { outputLatency?: number }).outputLatency ?? ctx.baseLatency ?? 0
  // the context clock, less what the output buffers hold
  const rough = ctx.currentTime + (perf - pnow) / 1000 - lat
  const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null
  if (!ts || !ts.performanceTime || ts.contextTime == null) return rough
  // the output timestamp is exact once sound flows; just after a start it can be stale: then the rough one
  const exact = ts.contextTime + (perf - ts.performanceTime) / 1000
  return Math.abs(exact - rough) < 0.15 ? exact : rough
}

/** `track`: a show's sound, stopped with it (a Test plays out on its own) */
function play(ctx: AudioContext, b: AudioBuffer, at: number, key: string, gain: number, pan: number, rate = 1, dur?: number, track = true) {
  if (!master) return
  const late = ctx.currentTime - at
  if (late > LATE) return
  const src = ctx.createBufferSource()
  src.buffer = b
  src.playbackRate.value = rate
  const g = ctx.createGain()
  g.gain.value = gain
  let out: AudioNode = g
  if (typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner()
    p.pan.value = Math.max(-1, Math.min(1, pan))
    g.connect(p)
    out = p
  }
  out.connect(master)
  src.connect(g)
  const start = Math.max(at, ctx.currentTime)
  const offset = late > 0 ? late * rate : 0
  if (dur != null) {
    // cut to its moment, with a short fade (no click)
    const end = start + Math.max(0.02, dur - (late > 0 ? late : 0))
    g.gain.setValueAtTime(gain, Math.max(start, end - 0.03))
    g.gain.linearRampToValueAtTime(0, end)
    src.start(start, offset)
    src.stop(end + 0.01)
  } else src.start(start, offset)
  const p: Playing = { src, at: start, key }
  if (track) playing.push(p)
  src.onended = () => { const i = playing.indexOf(p); if (i >= 0) playing.splice(i, 1); g.disconnect(); out.disconnect() }
}

/** one shell's sounds in one loop (`base`: the loop's start on the renderer clock) */
/** each sound's level (0 = off), the volume included */
type Levels = Record<FireworkSound, number>
const levelsOf = (f: Fireworks, vol: number): Levels => ({
  launch: f.mix.launch.on ? vol * f.mix.launch.vol : 0, whistle: f.mix.whistle.on ? vol * f.mix.whistle.vol : 0,
  boom: f.mix.boom.on ? vol * f.mix.boom.vol : 0, crackle: f.mix.crackle.on ? vol * f.mix.crackle.vol : 0,
})

/** one launch of shell `s` (at `launch` on the renderer clock): its sounds that fall in (from, to] */
function shellSounds(ctx: AudioContext, s: Shell, launch: number, from: number, to: number, now: number, pAt: number, lv: Levels, b: Bank) {
  const pan = (s.bx * 2 - 1) * 0.75
  const ev = (kind: string, c: number, fn: (at: number, key: string) => void) => {
    if (c <= from || c > to) return
    const key = `${Math.round(launch * 1000)}:${s.i}:${kind}`
    if (done.has(key)) return
    done.set(key, c)
    fn(audioTimeOf(ctx, c, now, pAt), key)
  }
  const burst = launch + burstAt(s)
  const main = s.grand && !s.ghost
  if (s.rise > 0 && !s.ghost) {
    if (lv.launch > 0) ev('thump', launch, (at, k) => play(ctx, b.thump, at, k, lv.launch * (0.28 + 0.2 * s.big) * (main ? 1.4 : 1), (s.x0 * 2 - 1) * 0.75, main ? 0.78 : 0.9 + 0.2 * s.seed))
    if (lv.whistle > 0) ev('rise', launch + 0.03, (at, k) => s.whistle
      ? play(ctx, b.whistle, at, k, lv.whistle * 0.16 * (main ? 1.3 : 1), (s.x0 * 2 - 1) * 0.6, main ? 0.86 : 0.92 + 0.16 * s.seed, s.rise - 0.03)
      : play(ctx, b.whoosh, at, k, lv.whistle * 0.2, (s.x0 * 2 - 1) * 0.6, 0.9 + 0.2 * s.seed, s.rise - 0.03))
  }
  if (lv.boom > 0) {
    // the fuse fizzing up to the burst: the breath before the boom
    if (!s.ghost) ev('fuse', burst - s.hang, (at, k) => play(ctx, b.fuse, at, k, lv.boom * (main ? 0.16 : 0.1), pan, 0.6 / Math.max(0.12, s.hang - 0.025), s.hang - 0.025))
    // bigger shells boom louder and deeper; the grand firework's layers stack (its own boom is deeper still, doubled)
    ev('boom', burst, (at, k) => play(ctx, b.boom[Math.floor(s.seed * 3) % 3], at, k, lv.boom * (0.45 + 0.55 * s.big) * (main ? 1.35 : s.ghost && s.big > 0.5 ? 0.35 : 1), pan, main ? 0.74 : 1.15 - 0.38 * s.big + 0.06 * (s.seed - 0.5)))
    if (main) ev('boom2', burst + 0.035, (at, k) => play(ctx, b.boom[(Math.floor(s.seed * 3) + 1) % 3], at, k, lv.boom * 0.8, -pan, 0.62))
  }
  if (s.crackle && lv.crackle > 0) {
    // over the stars' pops (see the shader: between 40% and 100% of their life)
    const life = KIND_LIFE[s.kind], len = 0.6 * life
    ev('crackle', burst + 0.4 * life, (at, k) => play(ctx, b.crackle, at, k, lv.crackle * (0.32 + 0.2 * s.big), pan, 1.2 / len, len))
  }
}

/**
 * Called by the overlay renderer each frame it draws the fireworks (editor, OBS; never for exports or
 * thumbnails): schedules the sounds of the next moments on the audio clock.
 */
export function fireworksSoundTick(f: Fireworks | null, clock: number) {
  if (muted) return
  const pAt = performance.now()
  if (!f || !f.on || !f.sound || f.volume <= 0) {
    // another renderer may still be drawing a show (a transition draws two slides): stop only once none has for a moment
    if ((playing.length || ahead > -Infinity) && performance.now() - lastLive > 250) stopAll()
    return
  }
  lastLive = pAt
  const ctx = context()
  if (!ctx || !master) { ahead = clock; return }
  if (ctx.state !== 'running') {
    // waiting for a click: nothing piles up meanwhile
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    ahead = clock
    return
  }
  const b = loadBank(ctx)
  if (!b) { ahead = clock; return }
  const vol = f.volume * f.volume * (0.5 + 0.5 * f.intensity)
  const shells = shellsOf(f)
  const lv = levelsOf(f, vol)
  const key = [f.rate, f.pattern, f.size, f.variety, f.height, f.zone, f.kinds.join(','), f.crackle, f.rockets, f.volume, f.intensity, f.big, f.show?.start, f.show?.dur, lv.launch, lv.whistle, lv.boom, lv.crackle].join('|')
  if (key !== lastKey) { lastKey = key; dropPending(ctx.currentTime); ahead = Math.min(ahead, clock) }
  // the clock jumped (a slide switched, the page slept): start from now, nothing from the past
  if (!(ahead > clock - 1) || ahead > clock + LOOKAHEAD + 1) ahead = clock
  const from = ahead, to = clock + LOOKAHEAD
  if (to <= from) return
  // every launch whose sounds may fall in the window (a shell's last sound comes ~9 s after its launch)
  for (const s of shells) for (const c of launchesIn(f, s, from - 10, to, launches)) shellSounds(ctx, s, c, from, to, clock, pAt, lv, b)
  ahead = to
  // forget events long past
  if (done.size > 400) for (const [k, c] of done) if (c < clock - 2) done.delete(k)
}

let tests = 0
/**
 * Sound settings' Test: one shell's sounds right now, as set (each sound's on / off and level, the volume),
 * whatever is on screen; `only`: that one sound alone. Called from a click, so the tab may start sound.
 */
export function testFireworksSound(f: Fireworks, only?: FireworkSound) {
  if (muted) return
  open()
  const ctx = ac
  if (!ctx) return
  if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  const lv = levelsOf(f, f.volume * f.volume)
  const go = (b: Bank) => {
    const n = ++tests
    // one sound alone plays at once; the whole shell in its order
    const t = ctx.currentTime + 0.05, at = (x: number) => (only ? t : t + x)
    const on = (k: FireworkSound) => (!only || only === k) && lv[k] > 0
    if (on('launch')) play(ctx, b.thump, at(0), `test${n}:thump`, lv.launch * 0.4, 0, 1, undefined, false)
    if (on('whistle')) play(ctx, b.whistle, at(0.03), `test${n}:rise`, lv.whistle * 0.16, 0, 1, 1.1, false)
    if (on('boom')) {
      play(ctx, b.fuse, at(1.13), `test${n}:fuse`, lv.boom * 0.1, 0, 0.6 / 0.24, 0.24, false)
      play(ctx, b.boom[n % 3], at(1.13) + 0.27, `test${n}:boom`, lv.boom, 0, 0.95, undefined, false)
    }
    if (on('crackle')) play(ctx, b.crackle, at(2.0), `test${n}:crackle`, lv.crackle * 0.45, 0, 1.2 / 1.1, 1.1, false)
  }
  if (bank) go(bank)
  else onBank.push(go)
}
