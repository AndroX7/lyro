import { artImage, paint, type ArtName, type Sprite3d } from './gl3d'
import { drop3d, drawSprite } from './blood3d'

/**
 * The 3D blood art in motion: drips that run down from letters / pictures, splats, and the hook
 * counter's claw marks. Sprites come lit from gl3d.ts and are cached; per frame this only decides
 * what part of them to show (a few drawImage calls), as a pure function of the clock, so exports
 * and OBS match the editor.
 */

type Ctx = CanvasRenderingContext2D
const hash = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) }
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const easeOut = (t: number) => 1 - (1 - t) ** 3

/* ---------- blood drip ---------- */

/** where the art is cut: above it the blood is laid on the letters, below it the runs hang free (art fractions) */
const CUT = 0.5, SPLIT = 0.6
/**
 * Drawn size of the art relative to the ink: a little wider, `tall` × as tall, its splash band
 * (22% down the art) at `at` of the way down the ink. Letters get long runs below them; a picture,
 * which is much taller, gets its upper part coated and shorter runs.
 */
const ART_W = 1.12
const FIT = { text: { tall: 2.5, at: 0.3 }, picture: { tall: 1.45, at: 0.12 } }

interface Run { x0: number; x1: number; end: number }
let runs: Run[] | null = null

/** The separate runs of the drip art below SPLIT (columns of ink), measured once from the art. */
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
  runs = []
  let start = -1
  for (let col = 0; col <= N; col++) {
    const on = col < N && end[col] > SPLIT + 0.01
    if (on && start < 0) start = col
    if (!on && start >= 0) {
      let e = 0
      for (let k = start; k < col; k++) e = Math.max(e, end[k])
      runs.push({ x0: Math.max(0, start - 1) / N, x1: Math.min(N, col + 1) / N, end: e })
      start = -1
    }
  }
  return runs
}

/** ink bounds of a mask bitmap (letters / picture), in its own pixels, measured once per look */
const inkCache = new Map<string, { x: number; y: number; w: number; h: number } | null>()
function inkOf(mask: HTMLCanvasElement, key: string) {
  if (inkCache.has(key)) return inkCache.get(key)!
  const k = Math.min(1, 256 / Math.max(mask.width, mask.height))
  const w = Math.max(1, Math.round(mask.width * k)), h = Math.max(1, Math.round(mask.height * k))
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.drawImage(mask, 0, 0, w, h)
  const d = x.getImageData(0, 0, w, h).data
  let x0 = w, x1 = -1, y0 = h, y1 = -1
  for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] > 40) { const px = i % w, py = (i / w) | 0; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py) }
  const r = x1 < 0 ? null : { x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k }
  if (inkCache.size > 300) inkCache.clear()
  inkCache.set(key, r)
  return r
}

/** the art's upper part laid on the letters only (cached per look) */
const coats = new Map<string, HTMLCanvasElement>()
function coatOf(spr: Sprite3d, mask: HTMLCanvasElement, mw: number, mh: number, ax: number, ay: number, aw: number, ah: number, key: string) {
  const k = `${key}|${spr.canvas.width}x${spr.canvas.height}|${Math.round(aw)}x${Math.round(ah)}`
  let c = coats.get(k)
  if (c) return c
  c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.ceil(mw)), height: Math.max(1, Math.ceil(mh)) })
  const x = c.getContext('2d')!
  // the art (in mask coordinates), only above the cut, then kept where the letters are
  x.save()
  x.beginPath()
  x.rect(0, 0, mw, ay + ah * CUT)
  x.clip()
  drawSprite(x, spr, ax, ay, aw, ah)
  x.restore()
  x.globalCompositeOperation = 'destination-in'
  x.drawImage(mask, 0, 0, mw, mh)
  if (coats.size > 60) coats.clear()
  coats.set(k, c)
  return c
}

export interface DripOpts {
  /** the letters / picture as a bitmap, drawn at mx, my (size mw × mh, default its own) */
  mask: HTMLCanvasElement
  mx: number
  my: number
  mw?: number
  mh?: number
  /** changes whenever the mask's look changes */
  key: string
  /** proportions: long runs under letters (default) or a coat over a picture */
  fit?: 'text' | 'picture'
  color: string
  /** 0..1 through the loop */
  p: number
  seed: number
}

/**
 * Blood laid on the letters / picture, its runs growing down below them, each at its own pace and
 * with a bead at the front, then fading away before the loop starts again. False while the art
 * is not loaded yet (the caller draws its fallback).
 */
export function drawDripArt(ctx: Ctx, o: DripOpts): boolean {
  const mw = o.mw ?? o.mask.width, mh = o.mh ?? o.mask.height
  const ink0 = inkOf(o.mask, o.key)
  const rs = dripRuns()
  if (!ink0) return true // nothing to drip from
  if (!rs) return false
  const sx = mw / o.mask.width, sy = mh / o.mask.height
  const ink = { x: ink0.x * sx, y: ink0.y * sy, w: ink0.w * sx, h: ink0.h * sy }
  const fit = FIT[o.fit ?? 'text']
  const aw = ink.w * ART_W, ah = ink.h * fit.tall
  const ax = ink.x - (aw - ink.w) / 2, ay = ink.y + ink.h * fit.at - 0.22 * ah
  const spr = paint('drip', aw, ah, { color: o.color, shadow: false })
  if (!spr) return false

  // the coat on the letters: always there
  ctx.drawImage(coatOf(spr, o.mask, mw, mh, ax, ay, aw, ah, `${o.key}|${o.color}`), o.mx, o.my)

  // the runs: grow, hold, fade
  const kx = aw / spr.w, ky = ah / spr.h
  const fade = o.p > 0.82 ? 1 - (o.p - 0.82) / 0.18 : 1
  const a0 = ctx.globalAlpha
  const sh = spr.pad // room for the shadow beside / below a run
  ctx.globalAlpha = a0 * fade
  // the band just under the cut (where the runs still join) fills first, across the whole width…
  const band = clamp01(o.p / 0.08)
  if (band > 0) {
    const srcY = spr.pad + CUT * spr.h, srcH = (SPLIT - CUT) * band * spr.h
    ctx.drawImage(spr.canvas, 0, srcY, spr.canvas.width, srcH, o.mx + ax - spr.pad * kx, o.my + ay + CUT * ah, spr.canvas.width * kx, srcH * ky)
  }
  // …then each run on its own, at its own pace
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i]
    const delay = 0.12 * hash(i * 3.1 + o.seed), dur = 0.4 + 0.32 * hash(i * 7.3 + o.seed)
    const g = easeOut(clamp01((o.p - 0.06 - delay) / dur))
    const bottom = SPLIT + (r.end - SPLIT) * g
    if (g <= 0) continue
    const srcX = spr.pad + r.x0 * spr.w, srcY = spr.pad + SPLIT * spr.h
    const srcW = (r.x1 - r.x0) * spr.w + sh, srcH = (bottom - SPLIT) * spr.h + (g >= 1 ? sh : 0)
    ctx.drawImage(spr.canvas, srcX, srcY, srcW, srcH, o.mx + ax + r.x0 * aw, o.my + ay + SPLIT * ah, srcW * kx, srcH * ky)
    // a bead of blood at the front while it runs
    if (g < 1) {
      const wPx = (r.x1 - r.x0) * aw
      if (wPx < ink.h * 0.25) drop3d(ctx, o.mx + ax + (r.x0 + r.x1) / 2 * aw, o.my + ay + bottom * ah, Math.max(1, wPx * 0.32), o.color, 1.25)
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
