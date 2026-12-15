import type { Thunder } from '../types'
import { WEATHER_LOOP } from './weather'

/**
 * Thunderstorm: a big lightning storm along the top edge (no clouds, just the light).
 *
 *  - bolts strike down from the top: a dim stepped leader zig-zags down (~0.1 s), the return stroke
 *    flashes it white, it re-strikes a few times (the channel shifting a little each time) and fades
 *    with an afterglow. Big ones in front, thin dim ones far away.
 *  - in a heavy storm they come in clusters: a second bolt (or a crawler) right after the first.
 *  - crawlers ("spider lightning") creep sideways along the top, dripping short forks.
 *  - sheet lightning: the top of the screen flickers with light now and then, with no bolt.
 *
 * The bolts' shapes are built once (3D midpoint displacement, forks and sub-forks) into one static
 * vertex buffer: MAX_STRIKES per loop. Each frame the CPU works out, per strike, how far it has grown,
 * how bright it is and where it sits (vec4 uniforms); the GPU does the rest in one draw call.
 * Everything is a pure function of the clock, so the editor, OBS and exports show the same strike at
 * the same moment and the loop is seamless. Each bolt has its own depth and turns slowly in 3D.
 */

export const MAX_STRIKES = 48
/** sky flashes the shader lights the top with (the brightest of strikes and sheet lightning) */
export const MAX_FLASHES = 6
/** one group a second: a lead strike and two companions */
const GROUPS = 16
const PER = MAX_STRIKES / GROUPS
const SHEETS = 24
const LIFE = 1.6

const bitrev = (n: number, bits: number) => { let r = 0; for (let i = 0; i < bits; i++) r = (r << 1) | ((n >> i) & 1); return r }
/**
 * The order strikes are switched on as the rate goes up: first one per group (one group a second),
 * spread over the loop; above 16, each group gets companions too, so the storm turns into clusters.
 */
const GROUP_ORDER = Array.from({ length: GROUPS }, (_, i) => bitrev(i, 4))
const ORDER = Array.from({ length: PER }, (_, c) => GROUP_ORDER.map(g => g * PER + c)).flat()
/** each strike's place in ORDER: it shows when that is below the rate */
const RANK = Array.from({ length: MAX_STRIKES }, (_, i) => ORDER.indexOf(i))

/** floats per vertex: a_a (3), a_b (3), a_c (4: along, side, strike, width), a_d (4: grow from, grow to, fork rank, brightness) */
export const BOLT_STRIDE = 14

interface Strike {
  t0: number
  u: number
  depth: number
  yaw: number
  re: number[]
  seed: number
  /** creeps sideways along the top instead of striking down */
  crawl: boolean
  /** length multiplier (bolts) or share of the width (crawlers) */
  len: number
  /** how long the leader takes to grow */
  lead: number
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
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

const STRIKES: Strike[] = (() => {
  const r = rng(0x7457)
  const slot = WEATHER_LOOP / GROUPS
  return Array.from({ length: MAX_STRIKES }, (_, i) => {
    const g = Math.floor(i / PER), nth = i % PER, companion = nth > 0
    const crawl = companion ? r() < 0.3 : g === 3 || g === 11
    const re: number[] = []
    const lead = crawl ? 0.28 + r() * 0.12 : 0.08 + r() * 0.04
    let at = lead + 0.1 + r() * 0.08
    for (let k = 0, n = 1 + Math.floor(r() * 3); k < n; k++) { re.push(at); at += 0.08 + r() * 0.14 }
    const t0 = (g + 0.1 + r() * 0.45) * slot + (companion ? 0.1 + nth * 0.12 + r() * 0.25 : 0)
    // companions are mostly further away: the storm has depth
    const far = companion ? r() < 0.6 : r() < 0.3
    return {
      t0, u: r(), depth: far ? 0.55 + r() * 0.45 : r() * 0.35, yaw: (r() - 0.5) * 1.6, re, seed: i * 17.3, crawl,
      len: crawl ? 0.28 + r() * 0.25 : 0.8 + r() * 0.4, lead,
    }
  })
})()

type V3 = [number, number, number]

/** a jagged path from a to b: `levels` rounds of midpoint displacement, weighted per axis */
function jag(a: V3, b: V3, levels: number, rough: number, r: () => number, w: V3 = [1, 0.25, 1]): V3[] {
  let pts: V3[] = [a, b]
  let off = rough * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  for (let k = 0; k < levels; k++) {
    const next: V3[] = []
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1]
      next.push(p, [(p[0] + q[0]) / 2 + (r() - 0.5) * off * w[0], (p[1] + q[1]) / 2 + (r() - 0.5) * off * w[1], (p[2] + q[2]) / 2 + (r() - 0.5) * off * w[2]])
    }
    next.push(pts[pts.length - 1])
    pts = next
    off *= 0.56
  }
  return pts
}

const dist = (a: V3, b: V3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])

/**
 * Every strike's bolt, as quads (4 vertices, 6 indices per segment). Coordinates are in bolt units,
 * y 0 at the top edge; the shader scales them by the strike's length in pixels and places them.
 */
let built: { data: Float32Array; index: Uint16Array } | null = null
let pending = false

/**
 * The bolts' geometry, built once for every engine. Building takes ~15 ms, so it happens when the
 * browser is idle (`now` false: null until then, and the storm shows its sky flashes meanwhile).
 */
export function boltGeometry(now: boolean) {
  if (built || now) return (built ??= buildBolts())
  if (!pending) {
    pending = true
    const run = () => { built ??= buildBolts() }
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 500 })
    else setTimeout(run, 0)
  }
  return null
}

function buildBolts() {
  // written in place into typed arrays, grown when full (no per-vertex arrays: it is built in a frame)
  let verts = new Float32Array(1 << 19), idx = new Uint16Array(1 << 16)
  let nv = 0, ni = 0
  const CORNERS = [0, -1, 0, 1, 1, -1, 1, 1]
  const seg = (a: V3, b: V3, strike: number, width: number, sa: number, sb: number, rank: number, bright: number) => {
    if ((nv + 4) * BOLT_STRIDE > verts.length) { const v = new Float32Array(verts.length * 2); v.set(verts); verts = v }
    if (ni + 6 > idx.length) { const x = new Uint16Array(idx.length * 2); x.set(idx); idx = x }
    for (let c = 0; c < 4; c++) {
      const o = (nv + c) * BOLT_STRIDE
      verts[o] = a[0]; verts[o + 1] = a[1]; verts[o + 2] = a[2]; verts[o + 3] = b[0]; verts[o + 4] = b[1]; verts[o + 5] = b[2]
      verts[o + 6] = CORNERS[c * 2]; verts[o + 7] = CORNERS[c * 2 + 1]; verts[o + 8] = strike; verts[o + 9] = width
      verts[o + 10] = sa; verts[o + 11] = sb; verts[o + 12] = rank; verts[o + 13] = bright
    }
    idx[ni] = nv; idx[ni + 1] = nv + 1; idx[ni + 2] = nv + 2; idx[ni + 3] = nv + 2; idx[ni + 4] = nv + 1; idx[ni + 5] = nv + 3
    nv += 4; ni += 6
  }
  /** a polyline grown from `s0`; `k` turns its length into growth units (the main channel is 0 → 1) */
  const line = (pts: V3[], strike: number, w0: number, w1: number, s0: number, k: number, rank: number, b0: number, b1: number) => {
    let s = s0
    const n = pts.length - 1
    const at: number[] = [s]
    for (let i = 0; i < n; i++) {
      const len = dist(pts[i], pts[i + 1]) * k
      const f = (i + 0.5) / n
      seg(pts[i], pts[i + 1], strike, w0 + (w1 - w0) * f, s, s + len, rank, b0 + (b1 - b0) * f)
      s += len
      at.push(s)
    }
    return at
  }
  STRIKES.forEach((st, si) => {
    const r = rng(0xb017 + si * 7919)
    const big = !st.crawl && st.depth < 0.4 && si % PER === 0
    const wk = big ? 1.3 : st.crawl ? 0.75 : 0.95
    let main: V3[]
    if (st.crawl) {
      // creeping sideways along the very top, wandering up and down a little
      const y0 = 0.02 + r() * 0.05
      main = jag([-0.5, y0, 0], [0.5, y0 + (r() - 0.5) * 0.04, (r() - 0.5) * 0.2], 6, 0.2, r, [0.3, 0.85, 1])
      if (r() < 0.5) main.reverse()
    } else {
      const lean = (r() < 0.5 ? -1 : 1) * (0.06 + r() * 0.2)
      main = jag([0, -0.04, 0], [lean, 1, (r() - 0.5) * 0.3], 6, 0.32, r)
    }
    let total = 0
    for (let i = 0; i < main.length - 1; i++) total += dist(main[i], main[i + 1])
    const k = 1 / total
    const sAt = line(main, si, wk, wk * (st.crawl ? 0.7 : 0.55), 0, k, -1, 1, st.crawl ? 0.8 : 0.7)
    // forks: off the main channel, angled down and out, each with a smaller fork of its own
    const forks = st.crawl ? 12 : big ? 11 : 7
    for (let b = 0; b < forks; b++) {
      const i = 4 + Math.floor(r() * (main.length - (st.crawl ? 8 : 22)))
      const p = main[i], sp = sAt[i]
      const side = r() < 0.5 ? -1 : 1
      // a crawler drips short forks downwards; a bolt's forks branch off down and out
      const len = st.crawl ? 0.06 + r() * 0.16 : (0.12 + r() * 0.32) * (1 - sp * 0.55)
      const d: V3 = st.crawl ? [side * (0.1 + r() * 0.5), 1, (r() - 0.5) * 0.6] : [side * (0.25 + r() * 0.55), 0.55 + r() * 0.5, (r() - 0.5) * 0.7]
      const dl = Math.hypot(...d)
      const end: V3 = [p[0] + (d[0] / dl) * len, p[1] + (d[1] / dl) * len, p[2] + (d[2] / dl) * len]
      const pts = jag(p, end, 4, 0.42, r)
      const rank = hash(si * 31 + b * 3.7) * 0.85 + 0.02
      line(pts, si, 0.55 * wk, 0.2 * wk, sp, k, rank, 0.75, 0.12)
      const j = 4 + Math.floor(r() * 8)
      const q0 = pts[j]
      const sl = len * (0.3 + r() * 0.3)
      const e2: V3 = [q0[0] + side * sl * (0.4 + r() * 0.5), q0[1] + sl * 0.8, q0[2] + (r() - 0.5) * sl]
      line(jag(q0, e2, 3, 0.45, r), si, 0.3 * wk, 0.12 * wk, sp + len * (j / 16) * k, k, Math.min(1, rank + 0.25 + r() * 0.1), 0.5, 0.08)
    }
  })
  if (nv > 65535) throw new Error('too many lightning vertices')
  return { data: verts.subarray(0, nv * BOLT_STRIDE), index: idx.subarray(0, ni) }
}

/** where along the top something at `u` (0..1) lands for the zone */
function zoneX(zone: Thunder['zone'], u: number) {
  switch (zone) {
    case 'sides': return u < 0.5 ? 0.03 + u * 0.5 : 0.97 - (u - 0.5) * 0.5
    case 'left': return 0.03 + u * 0.4
    case 'center': return 0.3 + u * 0.4
    case 'right': return 0.57 + u * 0.4
    default: return 0.05 + u * 0.9
  }
}

/** sheet lightning: flickers of light along the top with no bolt, more of them as the storm grows */
interface Sheet { t0: number; u: number; k: number; flicks: number[] }
const SHEET: Sheet[] = (() => {
  const r = rng(0x5eef)
  return Array.from({ length: SHEETS }, (_, j) => {
    const flicks: number[] = []
    let at = 0
    for (let n = 0, c = 2 + Math.floor(r() * 3); n < c; n++) { flicks.push(at); at += 0.05 + r() * 0.12 }
    return { t0: (j + 0.2 + r() * 0.6) * (WEATHER_LOOP / SHEETS), u: r(), k: 0.4 + r() * 0.5, flicks }
  })
})()
/** spread: the j-th sheet switched on is SHEET[(j * 7) % 24] */
const SHEET_RANK = Array.from({ length: SHEETS }, (_, i) => { for (let j = 0; j < SHEETS; j++) if ((j * 7) % SHEETS === i) return j; return SHEETS })

/** keep the brightest flashes in `fl`, brightest first (no arrays: this runs every frame) */
function addFlash(fl: Float32Array, x: number, strength: number, depth: number) {
  for (let j = 0; j < MAX_FLASHES; j++) {
    if (strength <= fl[j * 4 + 1]) continue
    fl.copyWithin(j * 4 + 4, j * 4, (MAX_FLASHES - 1) * 4)
    fl[j * 4] = x; fl[j * 4 + 1] = strength; fl[j * 4 + 2] = depth; fl[j * 4 + 3] = 0
    return
  }
}

/**
 * The storm at `clock` for an overlay W × H: per strike `st` (brightness, growth, channel shift, 0) and
 * `sp` (x 0..1, depth, turn, length in px), and the brightest sky flashes `fl` (x, strength, depth, 0).
 * Returns whether anything is showing.
 */
export function thunderAt(th: Thunder, clock: number, W: number, H: number, st: Float32Array, sp: Float32Array, fl: Float32Array) {
  st.fill(0)
  fl.fill(0)
  const t = ((clock % WEATHER_LOOP) + WEATHER_LOOP) % WEATHER_LOOP
  let any = false
  for (let i = 0; i < MAX_STRIKES; i++) {
    const s = STRIKES[i], o = i * 4
    const k = 1 - 0.4 * s.depth
    // a crawler spans a share of the width (less in a narrow zone); a bolt reaches down by the reach
    const L = s.crawl ? W * s.len * (th.zone === 'across' ? 1 : 0.6) * k : th.reach * H * k * s.len
    sp[o] = zoneX(th.zone, s.u); sp[o + 1] = s.depth; sp[o + 2] = s.yaw; sp[o + 3] = L
    if (RANK[i] >= th.rate) continue
    const dt = (((t - s.t0) % WEATHER_LOOP) + WEATHER_LOOP) % WEATHER_LOOP
    if (dt > LIFE) continue
    let b: number, flash: number, shift = 0
    if (dt < s.lead) {
      // the stepped leader: dim, flickering as it jumps along
      b = 0.3 + 0.25 * hash(Math.floor(dt * 90) + s.seed)
      flash = 0.12 * b
    } else {
      const e = dt - s.lead
      flash = Math.exp(-e / 0.07)
      // the flash, then an afterglow: the channel keeps glowing a moment after it strikes
      b = 1.3 * flash + 0.55 * Math.exp(-e / 0.55)
      for (const r of s.re) if (dt >= r) { const q = Math.exp(-(dt - r) / 0.05); b += 1.0 * q; flash += 0.85 * q; shift += 1.9 }
      const out = 1 - smooth(1.0, LIFE, dt)
      b *= out
      flash *= out
    }
    sp[o + 2] = s.yaw + dt * 0.45
    st[o] = b; st[o + 1] = dt < s.lead ? dt / s.lead : 100; st[o + 2] = shift + s.seed
    addFlash(fl, sp[o], flash * (1 - 0.35 * s.depth), s.depth)
    any = true
  }
  // sheet lightning: about one for each strike switched on
  const sheets = Math.min(SHEETS, Math.round(th.rate * 0.6))
  for (let i = 0; i < SHEETS; i++) {
    if (SHEET_RANK[i] >= sheets) continue
    const s = SHEET[i]
    const dt = (((t - s.t0) % WEATHER_LOOP) + WEATHER_LOOP) % WEATHER_LOOP
    if (dt > 0.7) continue
    let f = 0
    for (const at of s.flicks) if (dt >= at) f += Math.exp(-(dt - at) / 0.06)
    f *= s.k * (1 - smooth(0.4, 0.7, dt))
    if (f > 0.01) { addFlash(fl, zoneX(th.zone, s.u), f, 0.75); any = true }
  }
  return any
}

/**
 * The storm's own light along the top between strikes: a faint glow that rumbles (flickers) with it,
 * stronger the heavier the storm. Periodic over the loop.
 */
export function stormGlow(th: Thunder, clock: number) {
  const t = ((clock % WEATHER_LOOP) + WEATHER_LOOP) % WEATHER_LOOP, w = (Math.PI * 2) / WEATHER_LOOP
  const rumble = 0.6 + 0.2 * Math.sin(t * w * 3) * Math.sin(t * w * 11 + 1.3) + 0.2 * Math.sin(t * w * 29 + 0.4) * Math.sin(t * w * 5)
  return (0.05 + 0.1 * Math.min(1, th.rate / 32)) * rumble
}
