import { artImage, bead, paint, type ArtName, type Sprite3d } from './gl3d'
import { drop3d, drawSprite } from './blood3d'

/**
 * The 3D blood art in motion: bleeding from letters / pictures, splats, and the hook
 * counter's claw marks. Sprites come lit from gl3d.ts and are cached; per frame this only decides
 * what part of them to show (a few drawImage calls), as a pure function of the clock, so exports
 * and OBS match the editor.
 */

type Ctx = CanvasRenderingContext2D
const hash = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) }
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const easeOut = (t: number) => 1 - (1 - t) ** 3

/* ---------- bleeding ---------- */

/*
 * Blood oozing from a few wounds along the bottom edge of the letters / picture, each on its own
 * rhythm (all a pure function of the clock):
 *
 *   ooze 0 → .62   a run creeps out of the wound, slowly, then faster as gravity takes it; the bead
 *                  at its tip swells and sags
 *   pinch .62→.68  the neck thins, the bead drops away
 *   fall .68 → .86 the drop accelerates and stretches; the run springs back a little and wobbles
 *   hit  .86 → 1   it lands below in a small splat (seen at a low angle) that soaks away; the run
 *                  fades out before the next one creeps out
 *
 * The wound stains (a bit of the drip art, only on the letters) are cached per look; the runs are
 * slices of the painted runs in blood_drip.png, the beads / drops 3D sprites.
 */

/** where the art's runs hang separately (fraction of its height) */
const SPLIT = 0.6
const OOZE = 0.62, DETACH = 0.68, LAND = 0.86

interface Run { x0: number; x1: number; end: number }
let runs: Run[] | null = null

/** The separate runs of the drip art below SPLIT that are long and thin enough to be a bleeding run, measured once. */
function dripRuns(): Run[] | null {
  if (runs) return runs
  const img = artImage('drip')
  if (!img) return null
  const N = 320
  const c = Object.assign(document.createElement('canvas'), { width: N, height: N })
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.drawImage(img, 0, 0, N, N)
  const d = x.getImageData(0, 0, N, N).data
  const end = new Float32Array(N).fill(-1)
  for (let col = 0; col < N; col++) {
    for (let row = Math.floor(SPLIT * N); row < N; row++) if (d[(row * N + col) * 4 + 3] > 60) end[col] = (row + 1) / N
  }
  const all: Run[] = []
  let start = -1
  for (let col = 0; col <= N; col++) {
    const on = col < N && end[col] > SPLIT + 0.01
    if (on && start < 0) start = col
    if (!on && start >= 0) {
      let e = 0
      for (let k = start; k < col; k++) e = Math.max(e, end[k])
      all.push({ x0: Math.max(0, start - 1) / N, x1: Math.min(N, col + 1) / N, end: e })
      start = -1
    }
  }
  const good = all.filter(r => r.end > 0.78 && r.x1 - r.x0 < 0.045)
  runs = good.length >= 3 ? good : all
  return runs
}

interface Pt { x: number; y: number }

/** wounds: spread along the lowest edge of the ink, a stable choice per look */
function woundsOf(bottom: Pt[], unit: number, seed: number): Pt[] {
  if (!bottom.length) return []
  let low = -Infinity
  for (const p of bottom) low = Math.max(low, p.y)
  // the lowest edges (the baseline), not the bottoms of crossbars higher up; left to right
  const base = bottom.filter(p => p.y >= low - unit * 0.22).sort((a, b) => a.x - b.x)
  const pts = base.length >= 3 ? base : bottom
  const x0 = pts[0].x, x1 = pts[pts.length - 1].x
  const n = Math.max(1, Math.min(7, Math.round((x1 - x0) / (unit * 0.95)) + 1))
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const at = (i + 0.5 + (hash(i * 4.3 + seed) - 0.5) * 0.35) / n
    const tx = x0 + (x1 - x0) * at
    let best = pts[0]
    for (const p of pts) if (Math.abs(p.x - tx) < Math.abs(best.x - tx)) best = p
    if (!out.some(q => Math.abs(q.x - best.x) < unit * 0.3)) out.push(best)
  }
  return out
}

const woundCache = new WeakMap<Pt[], { unit: number; seed: number; pts: Pt[] }>()

/** the wound stains, on the letters only: cached per look */
const stains = new Map<string, HTMLCanvasElement>()
function stainsOf(o: BleedOpts, wounds: Pt[], mw: number, mh: number, key: string) {
  let c = stains.get(key)
  if (c) return c
  c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.ceil(mw)), height: Math.max(1, Math.ceil(mh)) })
  const x = c.getContext('2d')!
  const art = paint('drip', 512, 512, { color: o.color, shadow: false })
  if (art) {
    wounds.forEach((w, i) => {
      // blood seeping down to the wound: a stretch of the art's runs where they still join, under a
      // soft oval that is heaviest at the wound and thins out upwards
      const sw = o.unit * (0.36 + 0.22 * hash(i * 2.9 + o.seed)), sh = sw * (1.5 + 0.5 * hash(i * 4.7 + o.seed))
      const tx = 0.12 + 0.68 * hash(i * 6.1 + o.seed), ty = 0.36 + 0.08 * hash(i * 3.3 + o.seed)
      const patch = Object.assign(document.createElement('canvas'), { width: Math.max(2, Math.ceil(sw)), height: Math.max(2, Math.ceil(sh)) })
      const px = patch.getContext('2d')!
      px.drawImage(art.canvas, art.pad + tx * art.w, art.pad + ty * art.h, art.w * 0.1, art.h * 0.16, 0, 0, patch.width, patch.height)
      px.globalCompositeOperation = 'destination-in'
      px.save()
      px.translate(patch.width / 2, patch.height)
      px.scale(1, patch.height / (patch.width / 2))
      const g = px.createRadialGradient(0, 0, 0, 0, 0, patch.width / 2)
      g.addColorStop(0, 'rgba(0,0,0,1)')
      g.addColorStop(0.45, 'rgba(0,0,0,.85)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      px.fillStyle = g
      px.fillRect(-patch.width / 2, -patch.width / 2, patch.width, patch.width)
      px.restore()
      x.drawImage(patch, w.x - o.mx - patch.width / 2, w.y - o.my - patch.height + o.unit * 0.04)
    })
  }
  x.globalCompositeOperation = 'destination-in'
  x.drawImage(o.mask, 0, 0, o.sw ?? o.mask.width, o.sh ?? o.mask.height, 0, 0, mw, mh)
  if (stains.size > 60) stains.clear()
  stains.set(key, c)
  return c
}

export interface BleedOpts {
  /** the letters / picture as a bitmap: its top-left sw × sh px (default all of it) drawn at mx, my, mw × mh */
  mask: HTMLCanvasElement
  sw?: number
  sh?: number
  mx: number
  my: number
  mw?: number
  mh?: number
  /** points along the bottom edges of the ink, in the mask's own pixels */
  bottom: Pt[]
  /** changes whenever the mask's look changes */
  key: string
  /** the size things scale with: the font size, or about a third of a picture's smaller side */
  unit: number
  color: string
  /** clock in seconds, and the seconds one drip takes */
  clock: number
  speed: number
  seed: number
}

/** a 3D bead (or the 2D one while there is no WebGL), centred on x, y */
function drawBead(ctx: Ctx, x: number, y: number, r: number, stretch: number, color: string) {
  if (r < 0.4) return
  const b = bead(r * 2, r * 2 * stretch, color)
  if (b) drawSprite(ctx, b, x - r, y - r * stretch, r * 2, r * 2 * stretch)
  else drop3d(ctx, x, y, r, color, stretch)
}

/**
 * Bleeding from the bottom edge of the letters / picture (see above). False while the art is not
 * loaded yet (the caller draws its fallback).
 */
export function drawBleed(ctx: Ctx, o: BleedOpts): boolean {
  const rs = dripRuns()
  if (!rs) return false
  const sw = o.sw ?? o.mask.width, sh = o.sh ?? o.mask.height
  const mw = o.mw ?? sw, mh = o.mh ?? sh
  const k = mw / sw
  // chosen once per look (the spots array is kept with the look), then placed
  let local = woundCache.get(o.bottom)
  if (!local || local.unit !== o.unit || local.seed !== o.seed) {
    local = { unit: o.unit, seed: o.seed, pts: woundsOf(o.bottom, o.unit / k, o.seed) }
    woundCache.set(o.bottom, local)
  }
  const wounds = local.pts.map(p => ({ x: o.mx + p.x * k, y: o.my + p.y * k }))
  if (!wounds.length) return true
  const skey = `${o.key}|${o.color}|${Math.round(o.unit)}|${wounds.map(w => `${Math.round(w.x - o.mx)},${Math.round(w.y - o.my)}`).join(';')}`
  ctx.drawImage(stainsOf(o, wounds, mw, mh, skey), o.mx, o.my, Math.ceil(mw), Math.ceil(mh))

  // one lit copy of the art for the runs, sized so a run comes out about the width we want
  const medW = rs.map(r => r.x1 - r.x0).sort((a, b) => a - b)[rs.length >> 1]
  const want = o.unit * 0.085
  const art = paint('drip', Math.min(1024, want / medW), Math.min(1024, want / medW), { color: o.color, shadow: false })
  if (!art) return false
  const a0 = ctx.globalAlpha
  const u = o.unit

  for (let i = 0; i < wounds.length; i++) {
    const w = wounds[i]
    const hi = hash(i * 9.7 + o.seed)
    const period = o.speed * (0.85 + 0.6 * hi)
    // phases spread evenly over the wounds (plus a little chance), so they never drip in step
    const pos = o.clock / period + i / wounds.length + 0.25 * hash(i * 1.3 + o.seed)
    const q = pos - Math.floor(pos)
    const run = rs[Math.floor(hash(i * 5.1 + o.seed + Math.floor(pos) * 0.37) * rs.length)]
    const width = u * (0.07 + 0.045 * hash(i * 2.2 + o.seed))
    const maxLen = u * (0.4 + 0.65 * hash(i * 3.7 + o.seed))
    const r0 = width * 0.62

    // the run's length and its bead
    let len: number, br: number, sag = 0, runA = 1
    if (q < OOZE) {
      const t = q / OOZE
      len = maxLen * t ** 1.7 // slow at first, then gravity takes it
      br = r0 * (0.55 + 0.75 * t)
    } else if (q < DETACH) {
      const t = (q - OOZE) / (DETACH - OOZE)
      len = maxLen
      br = r0 * 1.3
      sag = br * 0.9 * t * t // the bead hangs lower on a thinning neck
    } else {
      const t = (q - DETACH) / (1 - DETACH)
      // the run springs back a little, wobbling, and soaks away at the end
      len = maxLen * (0.8 + 0.2 * Math.exp(-7 * t) * Math.cos(t * 26))
      br = r0 * 0.55
      runA = q > 0.9 ? 1 - (q - 0.9) / 0.1 : 1
    }

    // the run: a slice of a painted run, stretched to its length
    ctx.globalAlpha = a0 * runA
    if (len > 1) {
      const sx = art.pad + run.x0 * art.w, sy = art.pad + SPLIT * art.h
      const sw = (run.x1 - run.x0) * art.w, sh = (run.end - SPLIT) * art.h * Math.min(1, len / maxLen)
      ctx.drawImage(art.canvas, sx, sy, sw, sh, w.x - width / 2, w.y - width * 0.3, width, len + width * 0.3)
      if (q >= OOZE && q < DETACH) {
        // the neck: a thin thread down to the sagging bead
        ctx.drawImage(art.canvas, sx + sw * 0.3, sy + sh * 0.9, sw * 0.4, sh * 0.1, w.x - width * 0.18, w.y + len - 1, width * 0.36, sag + 2)
      }
    }
    // the wound itself: blood welling at the edge
    drawBead(ctx, w.x, w.y, width * 0.8, 0.55, o.color)
    // the bead at the tip
    drawBead(ctx, w.x, w.y + len + sag, br, q < DETACH ? 1 + 0.35 * Math.min(1, q / OOZE) : 1, o.color)

    // the falling drop and its splat
    const fall = u * (0.4 + 0.35 * hash(i * 8.1 + o.seed))
    const top = w.y + maxLen
    if (q >= DETACH && q < LAND) {
      const t = (q - DETACH) / (LAND - DETACH)
      ctx.globalAlpha = a0
      drawBead(ctx, w.x, top + br * 1.4 + fall * t * t, r0 * 1.15, 1.3 + 0.5 * t, o.color)
    } else if (q >= LAND) {
      const t = (q - LAND) / (1 - LAND)
      const pop = easeOut(clamp01(t / 0.18))
      ctx.globalAlpha = a0 * (t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45)
      const size = u * (0.6 + 0.25 * hash(i * 4.4 + o.seed))
      // the splat lies on the ground: seen at a low angle, so squashed
      const spr = paint('splatter', size, size, { color: o.color, rot: Math.floor(hash(i * 7.7 + o.seed + Math.floor(pos)) * 8) * Math.PI / 4 })
      const sy = top + br * 1.4 + fall
      if (spr) drawSprite(ctx, spr, w.x - size * pop / 2, sy - size * 0.2 * pop, size * pop, size * 0.4 * pop)
      // and a couple of droplets bouncing off
      for (let k = 0; k < 2; k++) {
        const dir = k ? 1 : -1, bt = clamp01(t / 0.5)
        const dx = dir * u * (0.12 + 0.1 * hash(i + k * 3.1 + o.seed)) * bt
        const dy = -u * 0.16 * Math.sin(Math.PI * bt)
        if (bt < 1) drawBead(ctx, w.x + dx, sy + dy, r0 * 0.35, 1, o.color)
      }
    }
  }
  ctx.globalAlpha = a0
  return true
}

/* ---------- blood splatter ---------- */

/**
 * A splat of the splatter art, `size` px across at rest and drawn at `scale` of that (its pop),
 * centred on x, y; one of 16 turned / mirrored variants. The sprite is rendered at the resting size
 * only, so the pop does not render new ones. False until the art is loaded.
 */
export function drawSplatArt(ctx: Ctx, x: number, y: number, size: number, scale: number, color: string, variant: number): boolean {
  const d = size * scale
  if (d < 2) return true
  const v = ((variant % 16) + 16) % 16
  const spr = paint('splatter', size, size, { color, rot: (v % 8) * Math.PI / 4, flip: v >= 8 })
  if (!spr) return false
  drawSprite(ctx, spr, x - d / 2, y - d / 2, d, d)
  return true
}

/* ---------- hook counter claw marks ---------- */

/** the art used in each slot, by count; heights relative to the middle claw */
const SLOTS: Record<number, { art: ArtName; at: number; tall: number; lift: number }[]> = {
  1: [{ art: 'claw2', at: 0, tall: 1, lift: 0 }],
  2: [{ art: 'claw1', at: -0.5, tall: 0.94, lift: 0.03 }, { art: 'claw2', at: 0.5, tall: 1, lift: 0 }],
  3: [{ art: 'claw1', at: -1, tall: 0.94, lift: 0.03 }, { art: 'claw2', at: 0, tall: 1, lift: 0 }, { art: 'claw3', at: 1, tall: 0.86, lift: 0.07 }],
}
const CLAW_MS = 520

const LAST_ROMAN = /(?<![A-Za-z])(III|II|I)(?![A-Za-z])(?![\s\S]*(?<![A-Za-z])(?:III|II|I)(?![A-Za-z]))/
/** how many claws a text layer shows: a hook counter's count (I…III), or 3 for an old "claw" text */
export function clawCount(l: { countMode?: string; text: string; claw?: boolean }) {
  if (l.countMode === 'roman') { const m = l.text.match(LAST_ROMAN); return m ? m[1].length : 0 }
  return l.claw && l.text.trim() ? 3 : 0
}

/* transitions (renderer-local, like the eliminated marks: no timestamps travel in the scene) */
interface ClawState { n: number; white: boolean; prevN: number; prevWhite: boolean; at: number }
const states = new Map<string, ClawState>()
const bootAt = typeof performance !== 'undefined' ? performance.now() : 0

function clawTransition(id: string, n: number, white: boolean, instant: boolean) {
  const now = performance.now()
  let s = states.get(id)
  if (!s) {
    // first seen while the page loads: settled; later (a counter just added) it animates in
    s = { n, white, prevN: now - bootAt > 1500 && !instant ? 0 : n, prevWhite: white, at: now - bootAt > 1500 && !instant ? now : -Infinity }
    if (states.size > 500) states.clear()
    states.set(id, s)
  } else if (s.n !== n || s.white !== white) {
    s.prevN = n > s.n ? s.n : n // counting down / resetting simply removes claws
    s.prevWhite = s.white
    s.n = n
    s.white = white
    s.at = n > s.prevN || s.prevWhite !== white ? now : -Infinity
  }
  return { k: instant ? 1 : clamp01((now - s.at) / CLAW_MS), prevN: s.prevN, prevWhite: s.prevWhite }
}

/** true while a claw is still slashing in (the editor and OBS keep redrawing until it settles) */
export const clawsAnimating = () => {
  const now = performance.now()
  for (const s of states.values()) if (now - s.at < CLAW_MS) return true
  return false
}

export interface ClawBox { cx: number; top: number; bottom: number }

/**
 * Claw marks standing upright side by side in place of the numeral: white below III, the bloody
 * claw art at III. A new claw slashes in from the top; at III the white marks fill with blood from
 * the top down while the third one tears in. False until the art is loaded.
 */
export function drawHookClaws(ctx: Ctx, id: string, n: number, box: ClawBox, color: string, instant: boolean, glow?: { color: string; blur: number }): boolean {
  if (n <= 0) return true
  n = Math.min(3, n)
  const white = n < 3
  const tr = clawTransition(id, n, white, instant)
  const e = easeOut(tr.k)
  const H = box.bottom - box.top
  const step = H * 0.26
  const a0 = ctx.globalAlpha
  const slots = SLOTS[n], before = SLOTS[Math.max(1, tr.prevN)]
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]
    const img = artImage(s.art)
    if (!img) return false
    const h = H * s.tall, w = h * img.naturalWidth / img.naturalHeight * 1.3
    // existing claws glide from their old slot into the new layout
    const old = i < tr.prevN ? before[Math.min(i, before.length - 1)] : null
    const at = old ? old.at + (s.at - old.at) * e : s.at
    const x = box.cx + at * step - w / 2, y = box.top + H * s.lift
    const isNew = i >= tr.prevN
    const opts = { color, white, glow, shadow: true }
    const spr = paint(s.art, w, h, opts)
    if (!spr) return false
    if (isNew && tr.k < 1) {
      // slashing in: revealed from the top, with a quick flash
      ctx.globalAlpha = a0 * Math.min(1, tr.k * 3)
      reveal(ctx, spr, x, y, w, h, easeOut(clamp01(tr.k * 1.4)))
    } else if (!white && tr.prevWhite && tr.k < 1) {
      // turning bloody: the white mark under, blood filling it from the top
      const was = paint(s.art, w, h, { ...opts, white: true })
      if (was) { ctx.globalAlpha = a0 * (1 - e * 0.85); drawSprite(ctx, was, x, y, w, h) }
      ctx.globalAlpha = a0
      reveal(ctx, spr, x, y, w, h, e)
    } else {
      ctx.globalAlpha = a0
      drawSprite(ctx, spr, x, y, w, h)
    }
  }
  ctx.globalAlpha = a0
  return true
}

let scratch: HTMLCanvasElement | null = null

/** the top `k` (0..1) of a sprite, fading out over a soft front (only used while a claw animates) */
function reveal(ctx: Ctx, spr: Sprite3d, x: number, y: number, w: number, h: number, k: number) {
  if (k <= 0) return
  if (k >= 1) return drawSprite(ctx, spr, x, y, w, h)
  const cw = spr.canvas.width, ch = spr.canvas.height
  scratch ??= document.createElement('canvas')
  if (scratch.width < cw || scratch.height < ch) { scratch.width = Math.max(scratch.width, cw); scratch.height = Math.max(scratch.height, ch) }
  const s = scratch.getContext('2d')!
  s.globalCompositeOperation = 'copy'
  s.drawImage(spr.canvas, 0, 0)
  s.globalCompositeOperation = 'destination-in'
  const front = spr.pad + spr.h * k, soft = spr.h * 0.12
  const g = s.createLinearGradient(0, front - soft, 0, front)
  g.addColorStop(0, 'rgba(0,0,0,1)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  s.fillStyle = g
  s.fillRect(0, 0, cw, ch)
  s.globalCompositeOperation = 'source-over'
  const kx = w / spr.w, ky = h / spr.h
  ctx.drawImage(scratch, 0, 0, cw, ch, x - spr.pad * kx, y - spr.pad * ky, cw * kx, ch * ky)
}
