import type { Thunder } from '../types'
import { WEATHER_LOOP } from './weather'

/**
 * Thunderstorm: lightning bolts striking down from the top edge.
 *
 * The bolts' shapes are built once (3D midpoint displacement, with forks and sub-forks) into one
 * static vertex buffer: up to MAX_STRIKES strikes per loop. Each frame the CPU only works out, for
 * each strike, how far it has grown, how bright it is and where it sits (a dozen vec4 uniforms); the
 * GPU does the rest in one draw call. Everything is a pure function of the clock, so the editor, OBS
 * and exports show the same strike at the same moment and the loop is seamless.
 *
 * A strike: a dim stepped leader zig-zags down (~0.1 s), the return stroke flashes it white, it
 * re-strikes a few times (the channel shifting a little each time) and fades out with an afterglow.
 * Each bolt sits at its own depth (far ones smaller, dimmer, hazier) and turns slowly in 3D.
 */

export const MAX_STRIKES = 12
/** the order strikes are switched on as the rate goes up, so any number of them is spread over the loop */
const ORDER = [0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11]
/** each strike's place in ORDER: it shows when that is below the rate */
const RANK = ORDER.map((_, i) => ORDER.indexOf(i))
const LEADER = 0.1
const LIFE = 1.25

/** floats per vertex: a_a (3), a_b (3), a_c (4: along, side, strike, width), a_d (4: grow from, grow to, fork rank, brightness) */
export const BOLT_STRIDE = 14

interface Strike { t0: number; u: number; depth: number; yaw: number; re: number[]; seed: number }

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
  return Array.from({ length: MAX_STRIKES }, (_, i) => {
    const re: number[] = []
    let at = LEADER + 0.12 + r() * 0.08
    for (let k = 0, n = 1 + Math.floor(r() * 3); k < n; k++) { re.push(at); at += 0.09 + r() * 0.14 }
    return { t0: (i + 0.1 + r() * 0.75) * (WEATHER_LOOP / MAX_STRIKES), u: r(), depth: r() < 0.35 ? 0.55 + r() * 0.45 : r() * 0.4, yaw: (r() - 0.5) * 1.6, re, seed: i * 17.3 }
  })
})()

type V3 = [number, number, number]

/** a jagged path from a to b: `levels` rounds of midpoint displacement, sideways and in depth */
function jag(a: V3, b: V3, levels: number, rough: number, r: () => number): V3[] {
  let pts: V3[] = [a, b]
  let off = rough * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  for (let k = 0; k < levels; k++) {
    const next: V3[] = []
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1]
      next.push(p, [(p[0] + q[0]) / 2 + (r() - 0.5) * off, (p[1] + q[1]) / 2 + (r() - 0.5) * off * 0.25, (p[2] + q[2]) / 2 + (r() - 0.5) * off])
    }
    next.push(pts[pts.length - 1])
    pts = next
    off *= 0.56
  }
  return pts
}

/**
 * Every strike's bolt, as quads (4 vertices, 6 indices per segment). Coordinates are in bolt units:
 * y 0 (the top edge) → 1 (the reach), x and z the same scale; the shader places and sizes them.
 */
export function buildBolts() {
  const verts: number[] = [], idx: number[] = []
  const seg = (a: V3, b: V3, strike: number, width: number, sa: number, sb: number, rank: number, bright: number) => {
    const base = verts.length / BOLT_STRIDE
    for (const [along, side] of [[0, -1], [0, 1], [1, -1], [1, 1]]) verts.push(...a, ...b, along, side, strike, width, sa, sb, rank, bright)
    idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3)
  }
  /** a polyline grown from `s0`, its length counted in the main bolt's units so it grows at the same speed */
  const line = (pts: V3[], strike: number, w0: number, w1: number, s0: number, k: number, rank: number, b0: number, b1: number) => {
    let s = s0
    const n = pts.length - 1
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * k
      const f = (i + 0.5) / n
      seg(a, b, strike, w0 + (w1 - w0) * f, s, s + len, rank, b0 + (b1 - b0) * f)
      s += len
    }
  }
  STRIKES.forEach((_, si) => {
    const r = rng(0xb017 + si * 7919)
    const lean = (r() < 0.5 ? -1 : 1) * (0.06 + r() * 0.2)
    const main = jag([0, -0.04, 0], [lean, 1, (r() - 0.5) * 0.3], 6, 0.32, r)
    // growth runs along the main bolt's length, normalised so it reaches the tip at 1
    let total = 0
    for (let i = 0; i < main.length - 1; i++) total += Math.hypot(main[i + 1][0] - main[i][0], main[i + 1][1] - main[i][1], main[i + 1][2] - main[i][2])
    const k = 1 / total
    let s = 0
    const sAt: number[] = [0]
    for (let i = 0; i < main.length - 1; i++) {
      const len = Math.hypot(main[i + 1][0] - main[i][0], main[i + 1][1] - main[i][1], main[i + 1][2] - main[i][2]) * k
      const f = (i + 0.5) / (main.length - 1)
      seg(main[i], main[i + 1], si, 1 - 0.45 * f, s, s + len, -1, 1 - 0.3 * f)
      s += len
      sAt.push(s)
    }
    // forks: off the main bolt, angled down and out, each with a smaller fork of its own
    const forks = 8
    for (let b = 0; b < forks; b++) {
      const i = 4 + Math.floor(r() * (main.length - 22))
      const p = main[i], sp = sAt[i]
      const side = r() < 0.5 ? -1 : 1
      const len = (0.12 + r() * 0.3) * (1 - sp * 0.55)
      const d: V3 = [side * (0.25 + r() * 0.55), 0.55 + r() * 0.5, (r() - 0.5) * 0.7]
      const dl = Math.hypot(...d)
      const end: V3 = [p[0] + (d[0] / dl) * len, p[1] + (d[1] / dl) * len, p[2] + (d[2] / dl) * len]
      const pts = jag(p, end, 4, 0.42, r)
      const rank = hash(si * 31 + b * 3.7) * 0.85 + 0.02
      line(pts, si, 0.55, 0.2, sp, k, rank, 0.75, 0.12)
      const j = 4 + Math.floor(r() * 8)
      const q0 = pts[j]
      const sl = len * (0.3 + r() * 0.3)
      const e2: V3 = [q0[0] + side * sl * (0.4 + r() * 0.5), q0[1] + sl * 0.8, q0[2] + (r() - 0.5) * sl]
      line(jag(q0, e2, 3, 0.45, r), si, 0.3, 0.12, sp + len * (j / 16) * k, k, Math.min(1, rank + 0.25 + r() * 0.1), 0.5, 0.08)
    }
  })
  return { data: new Float32Array(verts), index: new Uint16Array(idx) }
}

/** where along the top a strike at `u` (0..1) lands for the zone */
function zoneX(zone: Thunder['zone'], u: number) {
  switch (zone) {
    case 'sides': return u < 0.5 ? 0.03 + u * 0.5 : 0.97 - (u - 0.5) * 0.5
    case 'left': return 0.03 + u * 0.4
    case 'center': return 0.3 + u * 0.4
    case 'right': return 0.57 + u * 0.4
    default: return 0.05 + u * 0.9
  }
}

/**
 * The strikes at `clock`: per strike `st` (brightness, growth, channel shift, 0) and `sp` (x 0..1,
 * depth, turn, 0), and the brightest sky flashes `fl` (x, strength, depth, 0). Returns whether any
 * strike is showing.
 */
export function thunderAt(th: Thunder, clock: number, st: Float32Array, sp: Float32Array, fl: Float32Array) {
  st.fill(0)
  fl.fill(0)
  const t = ((clock % WEATHER_LOOP) + WEATHER_LOOP) % WEATHER_LOOP
  let any = false
  for (let i = 0; i < MAX_STRIKES; i++) {
    const s = STRIKES[i], o = i * 4
    sp[o] = zoneX(th.zone, s.u); sp[o + 1] = s.depth; sp[o + 2] = s.yaw; sp[o + 3] = 0
    if (RANK[i] >= th.rate) continue
    const dt = (((t - s.t0) % WEATHER_LOOP) + WEATHER_LOOP) % WEATHER_LOOP
    if (dt > LIFE) continue
    let b: number, flash: number, shift = 0
    if (dt < LEADER) {
      // the stepped leader: dim, flickering as it jumps down
      b = 0.3 + 0.25 * hash(Math.floor(dt * 90) + s.seed)
      flash = 0.12 * b
    } else {
      const e = dt - LEADER
      flash = Math.exp(-e / 0.07)
      b = 1.3 * flash + 0.38 * Math.exp(-e / 0.4)
      for (const r of s.re) if (dt >= r) { const k = Math.exp(-(dt - r) / 0.05); b += 1.0 * k; flash += 0.85 * k; shift += 1.9 }
      const out = 1 - smooth(0.85, LIFE, dt)
      b *= out
      flash *= out
    }
    sp[o + 2] = s.yaw + dt * 0.45
    st[o] = b; st[o + 1] = dt < LEADER ? dt / LEADER : 100; st[o + 2] = shift + s.seed
    // keep the four brightest flashes, brightest first (no arrays: this runs every frame)
    for (let j = 0; j < 4; j++) {
      if (flash <= fl[j * 4 + 1]) continue
      fl.copyWithin(j * 4 + 4, j * 4, 12)
      fl[j * 4] = sp[o]; fl[j * 4 + 1] = flash; fl[j * 4 + 2] = s.depth; fl[j * 4 + 3] = 0
      break
    }
    any = true
  }
  return any
}
