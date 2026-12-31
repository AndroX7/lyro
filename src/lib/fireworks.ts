import type { FireworkKind, Fireworks } from '../types'
import { WEATHER_LOOP } from './weather'

/**
 * Fireworks: shells launched from the bottom, each going through
 *
 *  1. the rise: a rocket climbing with a sparkling trail, slowing down as it nears the top;
 *  2. anticipation: it hangs there a moment, swelling, pulsing and sucking sparks in, then pinches in;
 *  3. the burst: a white flash, a shockwave ring racing out, and the stars flying off (drag + gravity),
 *     each a flipbook sprite (a burning star sputtering, a crackling pop as it burns out), white-hot first,
 *     then its colour, cooling to an ember;
 *  4. the light it gives off colouring the sky, the ground and the smoke it leaves behind.
 *
 * Like the rest of the weather, everything is a pure function of the clock that repeats every
 * WEATHER_LOOP seconds: the editor, OBS and exports show the same burst at the same moment, and the
 * sound (fireworksSound.ts) schedules its launches, booms and crackles on the very same timeline.
 *
 * The timeline (which shells, when, where, how big) is worked out once per setting change on the
 * CPU (below); per frame the CPU only fills a few uniform arrays for the shells in the air
 * (fireworksFrame), and the GPU moves every spark (weatherGl.ts).
 */

/** shells in the air at once (GPU slots: 4 vec4 uniforms each, so 80 of the 128 every WebGL device has) */
export const FW_SLOTS = 20
/** per slot: the rocket's trail sparks, its head, the anticipation sparks, then the burst's stars */
export const FW_TRAIL = 36
export const FW_CHARGE = 14
export const FW_STARS = 150
export const FW_PER = FW_TRAIL + 1 + FW_CHARGE + FW_STARS
/** the most shells one loop can hold */
export const FW_MAX = 36

export const FW_KINDS: FireworkKind[] = ['peony', 'chrysanthemum', 'ring', 'willow', 'palm', 'heart']
/** how long each kind's stars burn (s); the shader has the same table */
export const KIND_LIFE = [1.45, 1.9, 1.5, 3.1, 2.3, 1.6]
const KIND_COUNT = [130, 120, 72, 95, 12, 96]
/** a spark lives up to this much longer than its kind (its own random spread) */
const LIFE_SPREAD = 1.12
/** smoke lingers this long after the burst */
const SMOKE_LIFE = 6.5
/** the radius a size-1 shell bursts to, as a share of the screen height */
const BASE_R = 0.17

export interface Shell {
  /** index among the FW_MAX (fixes its random numbers) */
  i: number
  /** launch time in the loop (s) */
  t0: number
  rise: number
  hang: number
  life: number
  /** launch x and burst x / y, as shares of the screen; R: burst radius, share of the height */
  x0: number
  bx: number
  by: number
  R: number
  /** 0..1 how big it is among the possible sizes (sound: bigger = louder, deeper) */
  big: number
  kind: number
  count: number
  c1: [number, number, number]
  c2: [number, number, number]
  /** a centre (pistil) of the second colour */
  multi: boolean
  /** two-tone: one colour on each side */
  split: boolean
  crackle: boolean
  /** rockets that whistle on the way up (the others whoosh) */
  whistle: boolean
  seed: number
  /** part of the grand firework (never dropped to make room; a timed show's finale) */
  grand: boolean
  /** a layer of the grand firework riding on its main shell: no rocket, no anticipation of its own */
  ghost: boolean
}

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const rgb = (hex: string): [number, number, number] => { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255] }

/** van der Corput order: shell i is used when its rank is below the rate, so they stay spread out at any rate */
const ORDER: number[] = (() => {
  const out: number[] = []
  for (let j = 0; out.length < FW_MAX && j < 4096; j++) {
    let v = 0, d = 0.5
    for (let n = j; n; n >>= 1, d /= 2) if (n & 1) v += d
    const i = Math.floor(v * FW_MAX)
    if (!out.includes(i)) out.push(i)
  }
  for (let i = 0; i < FW_MAX; i++) if (!out.includes(i)) out.push(i)
  return out
})()
const RANK = Array.from({ length: FW_MAX }, (_, i) => ORDER.indexOf(i))

/** what a shell's spark window is: from its launch to its last star going out */
export const sparkEnd = (s: Shell) => s.rise + s.hang + s.life * LIFE_SPREAD + 0.1
/** when it bursts, from its launch */
export const burstAt = (s: Shell) => s.rise + s.hang

const timeline = new Map<string, Shell[]>()

/** the settings that shape the timeline (the light, smoke, intensity and sound do not) */
const keyOf = (f: Fireworks) => [f.rate, f.pattern, f.size, f.variety, f.height, f.zone, f.kinds.join(','), f.crackle, f.rockets, f.c1, f.c2, f.c3, f.big].join('|')

/** The loop's shells for these settings (memoised: the same array until a setting that shapes it changes). */
export function shellsOf(f: Fireworks): Shell[] {
  const key = keyOf(f)
  const hit = timeline.get(key)
  if (hit) return hit
  if (timeline.size > 24) timeline.clear()
  const shells = build(f)
  timeline.set(key, shells)
  return shells
}

function build(f: Fireworks): Shell[] {
  const kinds = f.kinds.length ? f.kinds.map(k => FW_KINDS.indexOf(k)).filter(k => k >= 0) : [0]
  const pal = [rgb(f.c1), rgb(f.c2), rgb(f.c3)]
  const GROUP = 6, slot = WEATHER_LOOP / FW_MAX
  const all: Shell[] = []
  for (let i = 0; i < FW_MAX; i++) {
    if (RANK[i] >= f.rate) continue
    // the same random numbers for shell i whatever the settings: more shells add to the show, never reshuffle it
    const r = rng(0xf1e0 + i * 7919)
    const rt = r(), rx = r(), rh = r(), rs = r(), rk = r(), rc = r(), rm = r(), rcr = r(), rw = r(), rd = r(), rl = r()
    const t0 = f.pattern === 'volleys'
      ? Math.floor(i / GROUP) * (WEATHER_LOOP / (FW_MAX / GROUP)) + 0.15 + (i % GROUP) * 0.24 + rt * 0.12
      : (i + 0.1 + 0.8 * rt) * slot
    // sizes: from small and quick to big and slow, the variety setting widening the spread
    const vary = 1 + (rs * 2 - 1) * 0.62 * f.variety + (rs > 0.86 ? 0.35 * f.variety : 0)
    const R = Math.min(0.42, Math.max(0.05, BASE_R * f.size * vary))
    const big = Math.min(1, Math.max(0, (vary - 0.38) / 1.6))
    const x = f.zone === 'sides' ? (rx < 0.5 ? 0.07 + rx * 0.6 : 0.63 + (rx - 0.5) * 0.6) : f.zone === 'center' ? 0.3 + rx * 0.4 : 0.1 + rx * 0.8
    // high enough that the burst is not cut by the top edge
    const by = Math.max(R * 0.92 + 0.03, 1 - f.height * (0.74 + 0.26 * rh))
    const kind = kinds[Math.floor(rk * kinds.length) % kinds.length]
    const life = KIND_LIFE[kind]
    const count = kind === 4 ? 12 + Math.floor(rd * 5) : Math.min(FW_STARS, Math.round(KIND_COUNT[kind] * (0.62 + 0.42 * Math.min(1.7, R / BASE_R))))
    const ci = Math.floor(rc * 3) % 3
    const c1 = pal[ci], c2 = pal[(ci + 1 + (rm < 0.5 ? 0 : 1)) % 3]
    const rise = f.rockets ? (1.0 + 0.75 * f.height) * (0.85 + 0.3 * rl) : 0
    all.push({
      i, t0, rise, hang: 0.2 + 0.14 * big, life, x0: Math.min(0.97, Math.max(0.03, x + (rd - 0.5) * 0.08)), bx: x, by, R, big, kind, count, c1, c2,
      multi: kind !== 3 && kind !== 4 && rm < 0.6, split: kind !== 3 && rm >= 0.6 && rm < 0.85, crackle: f.crackle && (kind === 3 ? rcr < 0.8 : rcr < 0.45), whistle: f.rockets && rw < 0.45, seed: (i * 0.618034 + rd * 0.37) % 1,
      grand: false, ghost: false,
    })
  }
  if (f.big) all.push(...grandShells(f, pal))
  return capped(all)
}

/** when the grand firework goes up in each loop */
const GRAND_T0 = 9.4

/**
 * The grand firework: one rocket, a long anticipation, then the biggest burst of the show in layers: a huge
 * two-tone peony with a centre of the second colour, a tilted ring, a gold willow canopy drooping over it
 * all, an inner chrysanthemum, and a moment later a crown of crackling salutes popping around it.
 */
function grandShells(f: Fireworks, pal: [number, number, number][]): Shell[] {
  const R = Math.min(0.42, Math.max(0.26, 0.33 * Math.sqrt(f.size)))
  const bx = f.zone === 'sides' ? 0.25 : 0.5
  const by = Math.max(R * 0.92 + 0.03, 1 - Math.max(0.6, f.height) * 0.86)
  const rise = f.rockets ? (1.15 + 0.8 * f.height) : 0
  const hang = 0.5
  const gold: [number, number, number] = [1, 0.78, 0.36]
  const base = { t0: GRAND_T0, rise, x0: bx, bx, by, big: 1, whistle: true, grand: true, multi: false, split: false, crackle: false }
  const at = (delay: number) => hang + delay
  const out: Shell[] = [
    // the main burst (the only one with a rocket and an anticipation)
    { ...base, i: 100, hang, life: KIND_LIFE[0], R, kind: 0, count: FW_STARS, c1: pal[0], c2: pal[1], multi: true, split: true, crackle: f.crackle, seed: 0.137, ghost: false },
    { ...base, i: 101, hang: at(0.06), life: KIND_LIFE[2], R: R * 1.08, kind: 2, count: 90, c1: pal[2], c2: pal[2], seed: 0.411, ghost: true },
    { ...base, i: 102, hang: at(0.14), life: KIND_LIFE[3], R: R * 0.9, kind: 3, count: 110, c1: gold, c2: gold, crackle: f.crackle, seed: 0.733, ghost: true },
    { ...base, i: 103, hang: at(0.24), life: KIND_LIFE[1], R: R * 0.55, kind: 1, count: 100, c1: pal[1], c2: pal[0], multi: true, seed: 0.902, ghost: true },
  ]
  // the salutes: small crackling pops in a crown around it
  for (let k = 0; k < 5; k++) {
    const an = (k / 5) * Math.PI * 2 + 0.4, d = R * 0.78
    out.push({
      ...base, i: 104 + k, hang: at(0.95 + k * 0.09), life: KIND_LIFE[0] * 0.75, R: R * 0.2, kind: 0, count: 50,
      bx: bx + (Math.cos(an) * d * 9) / 16, by: by + Math.sin(an) * d * 0.9, c1: k % 2 ? pal[2] : gold, c2: [1, 1, 1], crackle: true, big: 0.15,
      seed: (0.21 + k * 0.173) % 1, ghost: true,
    })
  }
  return out
}

/* ---------- a show started from the Replace tab ---------- */

/** the regular shells stop going up this long before a timed show ends (they still burn out) */
const TAIL = 2.5
/** a timed show's finale: when the grand firework goes up, from the start (s) */
export const finaleAt = (dur: number) => Math.max(0.3, dur - 6)
/** how long after its start a timed show has gone quiet (its last spark and smoke gone) */
export const showEnd = (dur: number) => dur + 7.5

/**
 * Every shell in the air at `clock` (`fn` gets it and how long since it was launched; `end`: how long a
 * shell counts from its launch). Without a show: the loop, forever. In a show: launched from its start on
 * the same timeline; a timed show stops launching near its end and closes with the grand firework.
 */
function eachShell(f: Fireworks, clock: number, end: (s: Shell) => number, fn: (s: Shell, tl: number) => void) {
  const shells = shellsOf(f), show = f.show
  if (!show) {
    const t = ((clock % WEATHER_LOOP) + WEATHER_LOOP) % WEATHER_LOOP
    // the grand firework first, so it always gets a slot
    for (const pass of [true, false]) for (const s of shells) if (s.grand === pass) { const tl = since(s, t, end(s)); if (tl >= 0) fn(s, tl) }
    return
  }
  const ts = clock - show.start
  if (ts < 0) return
  const timed = Number.isFinite(show.dur)
  if (timed && f.big) for (const s of shells) if (s.grand) { const tl = ts - finaleAt(show.dur); if (tl >= 0 && tl < end(s)) fn(s, tl) }
  const stop = !timed ? Infinity : f.big ? Math.min(show.dur - TAIL, finaleAt(show.dur) - TAIL) : show.dur - TAIL
  for (const pass of [true, false]) for (const s of shells) {
    if (s.grand !== pass || (timed && s.grand)) continue
    const L = Math.floor((ts - s.t0) / WEATHER_LOOP)
    if (L < 0) continue
    const launch = L * WEATHER_LOOP + s.t0
    if (launch >= stop) continue
    const tl = ts - launch
    if (tl < end(s)) fn(s, tl)
  }
}

/**
 * The launches of shell `s` (on the renderer clock) in [a, b], for the sound: the same timeline as the
 * drawing's, with or without a show.
 */
export function launchesIn(f: Fireworks, s: Shell, a: number, b: number, out: number[]) {
  out.length = 0
  const show = f.show
  if (!show) {
    for (let L = Math.floor((a - s.t0) / WEATHER_LOOP); L * WEATHER_LOOP + s.t0 <= b; L++) { const c = L * WEATHER_LOOP + s.t0; if (c >= a) out.push(c) }
    return out
  }
  const timed = Number.isFinite(show.dur)
  if (timed && s.grand) {
    if (!f.big) return out
    const c = show.start + finaleAt(show.dur)
    if (c >= a && c <= b) out.push(c)
    return out
  }
  const stop = !timed ? Infinity : f.big ? Math.min(show.dur - TAIL, finaleAt(show.dur) - TAIL) : show.dur - TAIL
  for (let L = Math.max(0, Math.floor((a - show.start - s.t0) / WEATHER_LOOP)); ; L++) {
    const rel = L * WEATHER_LOOP + s.t0, c = show.start + rel
    if (c > b || rel >= stop) break
    if (c >= a) out.push(c)
  }
  return out
}

/** shell s is in the air at loop time t: how long since it was launched, or -1 */
function since(s: Shell, t: number, end: number) {
  const dt = (((t - s.t0) % WEATHER_LOOP) + WEATHER_LOOP) % WEATHER_LOOP
  return dt < end ? dt : -1
}

/** never more shells in the air at once than the GPU has slots: the last ones switched on give way (never the grand firework) */
function capped(shells: Shell[]): Shell[] {
  let list = shells
  for (let guard = 0; guard < FW_MAX; guard++) {
    let worst: Shell | null = null
    for (let k = 0; k < 800 && !worst; k++) {
      const t = (k / 800) * WEATHER_LOOP
      const on = list.filter(s => since(s, t, sparkEnd(s)) >= 0)
      const regular = on.filter(s => !s.grand)
      if (on.length > FW_SLOTS && regular.length) worst = regular.reduce((a, b) => (RANK[b.i] > RANK[a.i] ? b : a))
    }
    if (!worst) return list
    list = list.filter(s => s !== worst)
  }
  return list
}

/** where the rocket is `tl` seconds after launch (px), the same curve as the shader's */
function rocketAt(s: Shell, tl: number, W: number, H: number): [number, number] {
  if (s.rise <= 0) return [s.bx * W, s.by * H]
  const u = Math.min(1, Math.max(0, tl / s.rise)), e = 1 - (1 - u) * (1 - u)
  return [(s.x0 + (s.bx - s.x0) * e) * W, H + 8 * (H / 1080) + (s.by * H - H - 8 * (H / 1080)) * e]
}

/** the per-frame data the GPU needs; made once per engine */
export interface FireworksBuffers {
  p: Float32Array
  q: Float32Array
  c1: Float32Array
  c2: Float32Array
  lights: Float32Array
  smoke: Float32Array
}
export const fireworksBuffers = (nLights: number, nSmoke: number): FireworksBuffers => ({
  p: new Float32Array(FW_SLOTS * 4), q: new Float32Array(FW_SLOTS * 4), c1: new Float32Array(FW_SLOTS * 4), c2: new Float32Array(FW_SLOTS * 4),
  lights: new Float32Array(nLights * 8), smoke: new Float32Array(nSmoke * 4),
})

/** scratch for picking the brightest lights / densest smoke (no allocation per frame) */
const candL = new Float32Array(FW_SLOTS * 8)
const candS = new Float32Array((FW_MAX + 16) * 4)
const usedScratch = new Uint8Array(FW_MAX + 16)

/**
 * The show at `clock` for an overlay W × H, into `b`: per slot p (burst x, y, radius px, time since
 * the burst), q (launch x, rise, hang, seed), c1 / c2 (colours; kind + 8 × stars, flags); the brightest
 * lights (x, y, radius as shares; strength; colour, whiteness) and the densest smoke (x, y, radius, density).
 * Returns how many slots are in use, how many lights and puffs of smoke, and whether anything shows.
 */
export function fireworksFrame(f: Fireworks, clock: number, W: number, H: number, wind: number, b: FireworksBuffers, nLights: number, nSmoke: number) {
  b.c1.fill(0)
  for (let k = 0; k < FW_SLOTS; k++) b.c1[k * 4 + 3] = -1
  let slots = 0, nl = 0, ns = 0
  eachShell(f, clock, s => SMOKE_LIFE + burstAt(s), (s, tl) => {
    const a = tl - burstAt(s)
    // the smoke it leaves (lit by everything bursting near it)
    if (a > 0 && f.smoke > 0) {
      const d = f.smoke * 0.42 * (1 - Math.exp(-a / 0.35)) * (1 - smooth(2, SMOKE_LIFE, a)) * (0.6 + 0.4 * s.big)
      if (d > 0.004 && ns < FW_MAX + 16) {
        const o = ns * 4
        candS[o] = s.bx + wind * 0.012 * a; candS[o + 1] = s.by + 0.016 * a; candS[o + 2] = s.R * (0.72 + 0.55 * smooth(0, 4, a)); candS[o + 3] = d
        ns++
      }
    }
    if (tl >= sparkEnd(s) || slots >= FW_SLOTS) return
    const o = slots * 4
    b.p[o] = s.bx * W; b.p[o + 1] = s.by * H; b.p[o + 2] = s.R * H; b.p[o + 3] = a
    b.q[o] = s.x0 * W; b.q[o + 1] = s.rise; b.q[o + 2] = s.hang; b.q[o + 3] = s.seed
    b.c1[o] = s.c1[0]; b.c1[o + 1] = s.c1[1]; b.c1[o + 2] = s.c1[2]; b.c1[o + 3] = s.kind + 8 * s.count
    b.c2[o] = s.c2[0]; b.c2[o + 1] = s.c2[1]; b.c2[o + 2] = s.c2[2]; b.c2[o + 3] = (s.crackle ? 1 : 0) + (s.multi ? 2 : 0) + (s.split ? 4 : 0) + (s.ghost ? 8 : 0)
    slots++
    // its light: the rocket's glow, swelling while it hangs, then the flash and the stars' glow
    if (f.light > 0 && !(s.ghost && a < 0)) {
      let x: number, y: number, r: number, I: number, white = 0
      if (a < 0) {
        const hp = s.rise > 0 && tl < s.rise ? 0 : Math.min(1, (tl - s.rise) / s.hang)
        ;[x, y] = rocketAt(s, tl, W, H)
        I = s.rise > 0 && tl < s.rise ? 0.06 : 0.06 + 0.3 * hp * hp
        r = 0.1 * H + 0.12 * s.R * H * hp
        white = 0.4
      } else {
        const fl = Math.exp(-a / 0.09)
        I = 1.25 * fl + 0.42 * Math.exp(-a / (0.5 * s.life)) * (1 - smooth(0.7 * s.life, 1.1 * s.life, a))
        x = s.bx * W; y = s.by * H + 0.05 * H * Math.min(a, 2)
        r = s.R * H * (1.5 + 0.6 * Math.min(1, a))
        white = fl
      }
      I *= f.light * (0.7 + 0.3 * s.big) * (s.grand && !s.ghost ? 1.35 : 1)
      if (I > 0.003 && nl < FW_SLOTS) {
        const lo = nl * 8
        candL[lo] = x / W; candL[lo + 1] = y / H; candL[lo + 2] = r / H; candL[lo + 3] = I
        candL[lo + 4] = (s.c1[0] * 0.65 + s.c2[0] * 0.35); candL[lo + 5] = (s.c1[1] * 0.65 + s.c2[1] * 0.35); candL[lo + 6] = (s.c1[2] * 0.65 + s.c2[2] * 0.35); candL[lo + 7] = white
        nl++
      }
    }
  })
  const lights = pickTop(candL, nl, 8, 3, b.lights, nLights)
  const smoke = pickTop(candS, ns, 4, 3, b.smoke, nSmoke)
  return { slots, lights, smoke, any: slots > 0 || smoke > 0 }
}

/** the `max` entries of `src` (n of them, `stride` floats each) strongest by field `by`, copied into `dst`, the rest zeroed */
function pickTop(src: Float32Array, n: number, stride: number, by: number, dst: Float32Array, max: number) {
  dst.fill(0)
  if (n <= max) { dst.set(src.subarray(0, n * stride)); return n }
  // a few entries: a selection by repeated max is cheaper than sorting, and allocates nothing
  let picked = 0
  const used = usedScratch.fill(0, 0, n)
  for (; picked < max; picked++) {
    let best = -1
    for (let i = 0; i < n; i++) if (!used[i] && (best < 0 || src[i * stride + by] > src[best * stride + by])) best = i
    used[best] = 1
    dst.set(src.subarray(best * stride, best * stride + stride), picked * stride)
  }
  return picked
}

/* ---------- the flipbook ---------- */

/**
 * The sparks' flipbook: 4 × 4 frames of 64 px. Frames 0-11 are a burning star sputtering (a hot core,
 * rays turning and flickering, specks flying off); 12-15 a crackling pop. White on transparent: the
 * shader tints it. Drawn once, at first use.
 */
let book: HTMLCanvasElement | null = null
export function fireworkBook(): HTMLCanvasElement {
  if (book) return book
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const r = rng(0xb00c)
  g.globalCompositeOperation = 'lighter'
  const dot = (x: number, y: number, rad: number, a: number) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad)
    gr.addColorStop(0, `rgba(255,255,255,${a})`)
    gr.addColorStop(0.35, `rgba(255,255,255,${a * 0.45})`)
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill()
  }
  const ray = (x: number, y: number, ang: number, len: number, w: number, a: number) => {
    const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len
    const gr = g.createLinearGradient(x, y, ex, ey)
    gr.addColorStop(0, `rgba(255,255,255,${a})`)
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.strokeStyle = gr
    g.lineWidth = w
    g.lineCap = 'round'
    g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke()
  }
  for (let f = 0; f < 16; f++) {
    const cx = (f % 4) * 64 + 32, cy = Math.floor(f / 4) * 64 + 32
    g.save()
    g.beginPath(); g.rect(cx - 32, cy - 32, 64, 64); g.clip()
    if (f < 12) {
      // soft halo, the hot core, and rays that turn and flicker from frame to frame
      dot(cx, cy, 28, 0.22 + 0.08 * r())
      dot(cx, cy, 9 + r() * 2, 1)
      const n = 4 + (f % 3), a0 = f * 0.41 + r() * 0.3
      for (let k = 0; k < n; k++) ray(cx, cy, a0 + (k / n) * Math.PI * 2 + (r() - 0.5) * 0.3, 9 + r() * 19, 1.4 + r() * 1.2, 0.55 + 0.4 * r())
      // specks sputtering off
      for (let k = 0; k < 3; k++) { const an = r() * Math.PI * 2, d = 9 + r() * 14; dot(cx + Math.cos(an) * d, cy + Math.sin(an) * d, 2 + r() * 2.5, 0.35 + 0.5 * r()) }
    } else {
      // the pop: a sharp star of many thin rays and a ring of dots
      dot(cx, cy, 26, 0.3)
      dot(cx, cy, 6, 1)
      const n = 10 + Math.floor(r() * 5)
      for (let k = 0; k < n; k++) ray(cx, cy, (k / n) * Math.PI * 2 + r() * 0.25, 14 + r() * 16, 0.9 + r() * 0.6, 0.9)
      for (let k = 0; k < 7; k++) { const an = r() * Math.PI * 2, d = 16 + r() * 12; dot(cx + Math.cos(an) * d, cy + Math.sin(an) * d, 1.6 + r() * 1.4, 0.8) }
    }
    g.restore()
  }
  return (book = c)
}
