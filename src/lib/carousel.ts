import type { Asset, Carousel, CarouselFit, CarouselFx, CarouselWind, Doc, ImageLayer, Layer } from '../types'
import { assetFrame } from './media'
import { applyKey } from './chroma'
import { layerX, layerY } from './geometry'

/**
 * Carousel: an image layer showing several pictures / videos one after the other in its box, each handing
 * over to the next with a transition. Everything follows the renderer clock (the editor, OBS, exports),
 * so it needs no state of its own; at rest it costs one picture draw, a transition a few more.
 */

export const CAROUSEL = { hold: { min: 0.5, max: 60 }, dur: { min: 0.2, max: 5 }, max: 30 }

export const DEFAULT_CAROUSEL: Omit<Carousel, 'items'> = { hold: 3, dur: 2, fx: 'glitter-fade', color: '#ffd76a', color2: '#ff7ad9', fit: 'cover', wind: 'right' }

export type FxGroup = 'Sparkle & light' | 'Fades & zoom' | 'Slides' | 'Wipes' | 'Shapes' | '3D & motion' | 'Surprise'
/** the transitions, as offered: `color` = uses the colour, `color2` = and the second one */
export const CAROUSEL_FX: { id: CarouselFx; label: string; group: FxGroup; color?: boolean; color2?: boolean; wind?: boolean }[] = [
  { id: 'glitter-fade', label: 'Glitter fade', group: 'Sparkle & light', color: true, color2: true, wind: true },
  { id: 'sparkle', label: 'Sparkle reveal', group: 'Sparkle & light', color: true, color2: true },
  { id: 'confetti', label: 'Confetti', group: 'Sparkle & light', color: true, color2: true },
  { id: 'flash', label: 'Flash', group: 'Sparkle & light', color: true },
  { id: 'light-leak', label: 'Light leak', group: 'Sparkle & light', color: true, color2: true },
  { id: 'dip', label: 'Dip to colour', group: 'Sparkle & light', color: true },
  { id: 'fade', label: 'Crossfade', group: 'Fades & zoom' },
  { id: 'zoom-in', label: 'Zoom in', group: 'Fades & zoom' },
  { id: 'zoom-out', label: 'Zoom out', group: 'Fades & zoom' },
  { id: 'pixelate', label: 'Pixelate', group: 'Fades & zoom' },
  { id: 'glitch', label: 'Glitch', group: 'Fades & zoom', color: true },
  { id: 'slide-left', label: 'Slide ←', group: 'Slides' },
  { id: 'slide-right', label: 'Slide →', group: 'Slides' },
  { id: 'slide-up', label: 'Slide ↑', group: 'Slides' },
  { id: 'slide-down', label: 'Slide ↓', group: 'Slides' },
  { id: 'push-left', label: 'Push ←', group: 'Slides' },
  { id: 'push-right', label: 'Push →', group: 'Slides' },
  { id: 'push-up', label: 'Push ↑', group: 'Slides' },
  { id: 'push-down', label: 'Push ↓', group: 'Slides' },
  { id: 'wipe-left', label: 'Wipe ←', group: 'Wipes', color: true },
  { id: 'wipe-right', label: 'Wipe →', group: 'Wipes', color: true },
  { id: 'wipe-up', label: 'Wipe ↑', group: 'Wipes', color: true },
  { id: 'wipe-down', label: 'Wipe ↓', group: 'Wipes', color: true },
  { id: 'wipe-diagonal', label: 'Diagonal wipe', group: 'Wipes', color: true },
  { id: 'clock', label: 'Clock wipe', group: 'Wipes', color: true },
  { id: 'blinds', label: 'Blinds', group: 'Wipes' },
  { id: 'blinds-v', label: 'Vertical blinds', group: 'Wipes' },
  { id: 'bars', label: 'Falling bars', group: 'Wipes' },
  { id: 'tiles', label: 'Tiles', group: 'Wipes' },
  { id: 'iris', label: 'Circle', group: 'Shapes', color: true },
  { id: 'diamond', label: 'Diamond', group: 'Shapes', color: true },
  { id: 'heart', label: 'Heart', group: 'Shapes', color: true },
  { id: 'star', label: 'Star', group: 'Shapes', color: true },
  { id: 'ripple', label: 'Raindrops', group: 'Shapes', color: true },
  { id: 'flip', label: 'Card flip', group: '3D & motion' },
  { id: 'flip-v', label: 'Vertical flip', group: '3D & motion' },
  { id: 'cube', label: 'Cube', group: '3D & motion' },
  { id: 'spin', label: 'Spin', group: '3D & motion' },
  { id: 'shatter', label: 'Shatter', group: '3D & motion' },
  { id: 'random', label: 'Random (a different one each time)', group: 'Surprise', color: true, color2: true, wind: true },
]
export const FX_GROUPS: FxGroup[] = ['Sparkle & light', 'Fades & zoom', 'Slides', 'Wipes', 'Shapes', '3D & motion', 'Surprise']
const FX_IDS = CAROUSEL_FX.map(f => f.id)
const PICKABLE = FX_IDS.filter(f => f !== 'random')
export const carouselFxInfo = (fx: CarouselFx) => CAROUSEL_FX.find(f => f.id === fx) ?? CAROUSEL_FX[0]

export const isCarousel = (l: Layer): l is ImageLayer & { carousel: Carousel } => l.kind === 'image' && !!l.carousel && l.carousel.items.length > 0

const num = (v: unknown, d: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d)
const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d)

/** a saved carousel made safe (null: not one) */
export function normalizeCarousel(raw: unknown): Carousel | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const items = Array.isArray(r.items) ? r.items.filter((x): x is string => typeof x === 'string' && !!x).slice(0, CAROUSEL.max) : []
  if (!items.length) return undefined
  const d = DEFAULT_CAROUSEL
  return {
    items,
    hold: num(r.hold, d.hold, CAROUSEL.hold.min, CAROUSEL.hold.max),
    dur: num(r.dur, d.dur, CAROUSEL.dur.min, CAROUSEL.dur.max),
    fx: FX_IDS.includes(r.fx as CarouselFx) ? r.fx as CarouselFx : d.fx,
    color: hex(r.color, d.color), color2: hex(r.color2, d.color2),
    fit: (['cover', 'contain', 'stretch'] as CarouselFit[]).includes(r.fit as CarouselFit) ? r.fit as CarouselFit : d.fit,
    wind: (['right', 'left', 'alt'] as CarouselWind[]).includes(r.wind as CarouselWind) ? r.wind as CarouselWind : d.wind,
  }
}

/* ---------- timeline ---------- */

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2)
const bell = (p: number) => Math.sin(Math.PI * clamp01(p))

/** which picture shows at `clock` (s), and the next one coming in: `p` 0..1 through the transition (0 = none) */
export function carouselAt(c: Carousel, clock: number) {
  const n = c.items.length, per = c.hold + c.dur
  if (n < 2) return { i: 0, j: 0, p: 0, k: 0 }
  const total = n * per
  const t = ((clock % total) + total) % total
  const i = Math.min(n - 1, Math.floor(t / per)), ph = t - i * per
  return { i, j: (i + 1) % n, p: ph < c.hold ? 0 : clamp01((ph - c.hold) / c.dur), k: Math.floor(clock / per) }
}

/** the transition handing over at cycle `k` (Random picks a different one each time, the same on every screen) */
export function fxAt(c: Carousel, k: number): CarouselFx {
  if (c.fx !== 'random') return c.fx
  return PICKABLE[Math.floor(hash(k + 0.5) * PICKABLE.length) % PICKABLE.length]
}

const visibleCarousels = (doc: Doc) => doc.layers.filter((l): l is ImageLayer & { carousel: Carousel } => l.visible && isCarousel(l) && l.carousel.items.length > 1)
export const hasCarousel = (doc: Doc) => doc.layers.some(l => l.visible && isCarousel(l) && l.carousel.items.length > 1)
/** a carousel is handing over now (or about to, within a frame): draw every frame then, not 30 fps */
export const carouselsMoving = (doc: Doc, clock: number) => visibleCarousels(doc).some(l => {
  const c = l.carousel, per = c.hold + c.dur, ph = ((clock % per) + per) % per
  return ph >= c.hold - 0.05
})
/** seconds an export needs to show every picture of every carousel once */
export const carouselLength = (doc: Doc) => Math.min(60, Math.max(0, ...visibleCarousels(doc).map(l => l.carousel.items.length * (l.carousel.hold + l.carousel.dur))))

/* ---------- drawing ---------- */

type Ctx = CanvasRenderingContext2D
export type Item = { src: CanvasImageSource; iw: number; ih: number }
type Box = { x: number; y: number; w: number; h: number }

/** a drawable's own pixel size (a keyed picture may come back smaller than the file) */
function srcSize(s: CanvasImageSource): [number, number] {
  if (s instanceof HTMLImageElement) return [s.naturalWidth, s.naturalHeight]
  if (s instanceof HTMLVideoElement) return [s.videoWidth, s.videoHeight]
  if ('width' in s && typeof s.width === 'number') return [s.width, (s as { height: number }).height]
  return [0, 0]
}

/** scratch canvases, reused (a transition draws into one or two of them) */
const pool: HTMLCanvasElement[] = []
function scratch(n: number, w: number, h: number): Ctx {
  const c = pool[n] ??= document.createElement('canvas')
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h } else c.getContext('2d')!.clearRect(0, 0, w, h)
  const x = c.getContext('2d')!
  x.setTransform(1, 0, 0, 1, 0, 0)
  x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'
  return x
}

/** a picture in box `b`, fitted (a cover is cropped to the box) */
function put(ctx: Ctx, it: Item | null, b: Box, fit: CarouselFit, alpha = 1) {
  if (!it || alpha <= 0) return
  const a = ctx.globalAlpha
  ctx.globalAlpha = a * alpha
  if (fit === 'stretch') ctx.drawImage(it.src, b.x, b.y, b.w, b.h)
  else {
    const k = fit === 'cover' ? Math.max(b.w / it.iw, b.h / it.ih) : Math.min(b.w / it.iw, b.h / it.ih)
    const dw = it.iw * k, dh = it.ih * k
    if (fit === 'cover' && (dw > b.w + 0.5 || dh > b.h + 0.5)) {
      // the part of the picture that covers the box, straight from the source (no clip needed)
      const sw = b.w / k, sh = b.h / k
      ctx.drawImage(it.src, (it.iw - sw) / 2, (it.ih - sh) / 2, sw, sh, b.x, b.y, b.w, b.h)
    } else ctx.drawImage(it.src, b.x + (b.w - dw) / 2, b.y + (b.h - dh) / 2, dw, dh)
  }
  ctx.globalAlpha = a
}

const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const rgba = (h: string, a: number) => { const [r, g, b] = rgb(h); return `rgba(${r},${g},${b},${a})` }

/** a 4-point glint (and its soft core) at (x, y), size s */
function glint(ctx: Ctx, x: number, y: number, s: number, color: string, a: number, turn: number) {
  if (a <= 0.01 || s <= 0.3) return
  ctx.save()
  ctx.translate(x, y); ctx.rotate(turn)
  ctx.fillStyle = rgba(color, a)
  ctx.beginPath()
  const t = s * 0.16
  ctx.moveTo(0, -s); ctx.quadraticCurveTo(t, -t, s, 0); ctx.quadraticCurveTo(t, t, 0, s); ctx.quadraticCurveTo(-t, t, -s, 0); ctx.quadraticCurveTo(-t, -t, 0, -s)
  ctx.fill()
  ctx.fillStyle = `rgba(255,255,255,${a})`
  ctx.beginPath(); ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
}

function heartPath(ctx: Ctx, cx: number, cy: number, s: number) {
  // a heart about `s` wide, its middle at (cx, cy)
  const x = cx, y = cy - s * 0.3
  ctx.moveTo(x, y + s * 0.25)
  ctx.bezierCurveTo(x, y, x - s * 0.5, y - s * 0.05, x - s * 0.5, y + s * 0.28)
  ctx.bezierCurveTo(x - s * 0.5, y + s * 0.55, x - s * 0.15, y + s * 0.72, x, y + s * 0.9)
  ctx.bezierCurveTo(x + s * 0.15, y + s * 0.72, x + s * 0.5, y + s * 0.55, x + s * 0.5, y + s * 0.28)
  ctx.bezierCurveTo(x + s * 0.5, y - s * 0.05, x, y, x, y + s * 0.25)
  ctx.closePath()
}

function starPath(ctx: Ctx, cx: number, cy: number, r: number) {
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.48 : r
    if (i) ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); else ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)
  }
  ctx.closePath()
}

/** a glowing band along the moving edge of a wipe (in the layer's box, lighter) */
function edgeGlow(ctx: Ctx, b: Box, axis: 'x' | 'y', at: number, color: string, a: number) {
  if (a <= 0.01) return
  const bw = Math.max(3, Math.min(b.w, b.h) * 0.05)
  const g = axis === 'x' ? ctx.createLinearGradient(at - bw, 0, at + bw, 0) : ctx.createLinearGradient(0, at - bw, 0, at + bw)
  g.addColorStop(0, rgba(color, 0)); g.addColorStop(0.5, rgba(color, a)); g.addColorStop(1, rgba(color, 0))
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.fillStyle = g
  if (axis === 'x') ctx.fillRect(at - bw, b.y, bw * 2, b.h); else ctx.fillRect(b.x, at - bw, b.w, bw * 2)
  ctx.restore()
}

/** which way the wind blows the glitter at hand-over `seed`: 1 = to the right, -1 = to the left */
const windOf = (c: Pick<Carousel, 'wind'>, seed: number) => (c.wind === 'left' ? -1 : c.wind === 'alt' ? (Math.abs(seed) % 2 ? -1 : 1) : 1)

/** a soft glowing dot in `color` (white-hot in the middle), drawn once per colour and reused */
const glowSprites = new Map<string, HTMLCanvasElement>()
function glowSprite(color: string) {
  let c = glowSprites.get(color)
  if (c) return c
  c = document.createElement('canvas')
  c.width = c.height = 64
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.1, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.2, rgba(color, 0.85))
  g.addColorStop(0.45, rgba(color, 0.28))
  g.addColorStop(0.75, rgba(color, 0.07))
  g.addColorStop(1, rgba(color, 0))
  x.fillStyle = g
  x.fillRect(0, 0, 64, 64)
  if (glowSprites.size > 16) glowSprites.clear()
  glowSprites.set(color, c)
  return c
}

/**
 * Glowing glitter dust carried by the wind across box `b` (a little past its edges): specks streaming in
 * from one side with a fluttering drift, each a white-hot core in a halo of its colour, flickering, with a
 * faint glowing trail; the odd one flares into a glint. Densest while the pictures swap. The halo is one
 * small sprite per colour, so hundreds of specks cost a few hundred tiny draws.
 */
function dust(ctx: Ctx, b: Box, c: Pick<Carousel, 'color' | 'color2'>, p: number, seed: number, dir: number) {
  const { x, y, w, h } = b
  const m = Math.min(w, h), pad = m * 0.1
  const n = Math.round(Math.min(380, Math.max(110, w * h / 550)))
  const cols = [c.color, c.color2, '#ffffff']
  const sprites = cols.map(glowSprite)
  const trails = cols.map(() => new Path2D())
  const specks: [number, number, number, number, number][] = []
  const glints: [number, number, number, string, number, number][] = []
  for (let i = 0; i < n; i++) {
    // every speck is out the other side by the end (the slow ones just in time)
    const d = hash(i * 1.37 + seed * 11) * 0.42, sp = 1 + hash(i * 2.11 + seed) * 0.6
    const u = (p - d) / (1 - d) * sp
    if (u <= 0 || u >= 1) continue
    const y0 = hash(i * 4.9 + seed * 3)
    // gusts: each speck rides a wave, drifting a little as it goes
    const fx = -0.12 + 1.24 * u
    const px = x + (dir > 0 ? fx : 1 - fx) * w
    const py = y + (y0 + Math.sin(u * 7 + i * 1.7) * 0.05 + (u - 0.5) * 0.08 * (hash(i + 3) - 0.3)) * h
    const r = m * (0.003 + hash(i * 7.3) ** 2 * 0.01)
    // fades in and out at the ends, and flickers on the way
    const flick = 0.6 + 0.4 * Math.sin(p * (26 + hash(i * 5.5) * 30) + i * 2.3)
    const a = Math.min(1, u * 6, (1 - u) * 5) * flick
    if (a <= 0.02) continue
    const k = i % 6 === 0 ? 2 : i % 2
    specks.push([px, py, r, a, k])
    // a faint streak of light behind it, against the wind
    const tl = r * (5 + hash(i) * 8)
    trails[k].moveTo(px, py - r * 0.45); trails[k].lineTo(px - dir * tl, py); trails[k].lineTo(px, py + r * 0.45); trails[k].closePath()
    if (i % 10 === 0) glints.push([px, py, r * (3.5 + 3 * Math.sin(p * 30 + i) ** 2), cols[k], a, p * 5 + i])
  }
  ctx.save()
  ctx.beginPath(); ctx.rect(x - pad, y - pad, w + pad * 2, h + pad * 2); ctx.clip()
  ctx.globalCompositeOperation = 'lighter'
  cols.forEach((col, k) => { ctx.fillStyle = rgba(col, 0.3); ctx.fill(trails[k]) })
  const a0 = ctx.globalAlpha
  for (const [px, py, r, a, k] of specks) {
    // the halo reaches about five times the speck's size
    const s = r * 10
    ctx.globalAlpha = a0 * a
    ctx.drawImage(sprites[k], px - s / 2, py - s / 2, s, s)
  }
  ctx.globalAlpha = a0
  for (const [gx, gy, gs, col, a, t] of glints) glint(ctx, gx, gy, gs, col, a, t)
  ctx.restore()
}

/** an asset as a carousel picture (its frame now, for a video / GIF) */
export function itemOf(a: Asset | undefined): Item | null {
  if (!a) return null
  const src = assetFrame(a), [iw, ih] = srcSize(src)
  return { src, iw: iw || a.img.naturalWidth || 1, ih: ih || a.img.naturalHeight || 1 }
}

/**
 * Draw the layer's carousel at `clock`: the picture on, or the hand-over to the next one. Colour washes
 * (glitter, flash, dip…) are drawn onto the pictures themselves, so a cut-out PNG keeps its outline.
 */
export function drawCarousel(ctx: Ctx, l: ImageLayer & { carousel: Carousel }, W: number, H: number, assets: Record<string, Asset>, clock: number, frames?: Record<string, CanvasImageSource>) {
  if (l.opacity <= 0) return
  const c = l.carousel
  const b: Box = { x: layerX(l, W), y: layerY(l, H), w: l.w, h: l.h }
  const item = (id: string): Item | null => {
    const a = assets[id]
    if (!a) return null
    const raw = frames?.[id] ?? assetFrame(a)
    const src = l.key ? applyKey(raw, l.key, l.w, l.h) : raw
    const [iw, ih] = srcSize(src)
    return { src, iw: iw || a.img.naturalWidth || l.w, ih: ih || a.img.naturalHeight || l.h }
  }
  const st = carouselAt(c, clock)
  ctx.save()
  ctx.globalAlpha *= l.opacity
  ctx.imageSmoothingQuality = 'high'
  if (st.p <= 0) put(ctx, item(c.items[st.i]), b, c.fit)
  else drawFx(ctx, fxAt(c, st.k), item(c.items[st.i]), item(c.items[st.j]), b, c, st.p, st.k)
  ctx.restore()
}

/** transition `fx` from picture A to B in box `b`, `p` 0..1 (`seed`: this hand-over, for its random bits) */
export function drawFx(ctx: Ctx, fx: CarouselFx, A: Item | null, B: Item | null, b: Box, c: Pick<Carousel, 'fit' | 'color' | 'color2' | 'wind'>, p: number, seed: number) {
  const e = smooth(p), fit = c.fit
  const { x, y, w, h } = b
  const cx = x + w / 2, cy = y + h / 2
  // the scratch canvases work at the screen's pixels for this box (never more than 2048 on a side)
  const m = ctx.getTransform(), sc = Math.min(4, Math.max(0.25, Math.hypot(m.a, m.b)))
  const pw = Math.max(1, Math.min(2048, Math.ceil(w * sc))), ph = Math.max(1, Math.min(2048, Math.ceil(h * sc)))
  const local: Box = { x: 0, y: 0, w: pw, h: ph }
  // scratch pixels per layer pixel
  const rx = pw / w, ry = ph / h
  /** picture(s) drawn into scratch `n` (box-sized), for washes on their own pixels */
  const into = (n: number, paint: (s: Ctx) => void) => { const s = scratch(n, pw, ph); paint(s); return s.canvas }
  const out = (cv: HTMLCanvasElement, alpha = 1) => { const a = ctx.globalAlpha; ctx.globalAlpha = a * alpha; ctx.drawImage(cv, x, y, w, h); ctx.globalAlpha = a }
  const wash = (s: Ctx, fill: string | CanvasGradient, a: number, op: GlobalCompositeOperation = 'source-atop') => {
    if (a <= 0.005) return
    s.save(); s.globalCompositeOperation = op; s.globalAlpha = a; s.fillStyle = fill; s.fillRect(0, 0, pw, ph); s.restore()
  }
  const clipped = (path: () => void, it: Item | null, alpha = 1) => { ctx.save(); ctx.beginPath(); path(); ctx.clip(); put(ctx, it, b, fit, alpha); ctx.restore() }
  const inBox = (f: () => void) => { ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); f(); ctx.restore() }
  const cross = (s: Ctx, q: number) => { put(s, A, local, fit, Math.min(1, 2 * (1 - q))); put(s, B, local, fit, Math.min(1, 2 * q)) }
  const diag = Math.hypot(w, h)

  switch (fx) {
    case 'fade': {
      put(ctx, A, b, fit, Math.min(1, 2 * (1 - e))); put(ctx, B, b, fit, Math.min(1, 2 * e))
      return
    }
    case 'dip': {
      const q = e < 0.5 ? e * 2 : (1 - e) * 2
      out(into(0, s => { put(s, e < 0.5 ? A : B, local, fit); wash(s, c.color, q) }))
      return
    }
    case 'flash': {
      const f = bell(p) ** 1.5
      out(into(0, s => { cross(s, clamp01((p - 0.35) / 0.3)); wash(s, c.color, f * 0.95) }))
      // the burst of light round it
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, diag * 0.6)
      g.addColorStop(0, rgba(c.color, 0.55 * f)); g.addColorStop(1, rgba(c.color, 0))
      inBox(() => { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(x, y, w, h) })
      return
    }
    case 'light-leak': {
      out(into(0, s => {
        cross(s, e)
        const f = bell(p)
        const lx = pw * (-0.3 + 1.6 * e), g = s.createRadialGradient(lx, ph * 0.3, 0, lx, ph * 0.3, Math.max(pw, ph) * 0.8)
        g.addColorStop(0, rgba(c.color, 0.9)); g.addColorStop(0.45, rgba(c.color2, 0.45)); g.addColorStop(1, rgba(c.color2, 0))
        wash(s, g, f)
      }))
      return
    }
    case 'glitter-fade': {
      // 1. glitter dust blown across by the wind · 2. the picture lights up and slowly turns into the next
      // one under the dust · 3. the light settles and the last of the dust blows away
      const dir = windOf(c, seed)
      const glow = bell(clamp01((p - 0.22) / 0.62)) ** 1.2
      const morph = smooth(clamp01((p - 0.38) / 0.34))
      const pic = into(0, s => {
        put(s, A, local, fit, 1 - morph); put(s, B, local, fit, morph)
        // lit from within, in the glitter's colour, brightest in the middle (on the picture's own pixels)
        wash(s, c.color, glow * 0.32)
        const g = s.createRadialGradient(pw / 2, ph / 2, 0, pw / 2, ph / 2, Math.hypot(pw, ph) / 2)
        g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(0.6, rgba(c.color, 0.25)); g.addColorStop(1, rgba(c.color, 0))
        wash(s, g, glow)
      })
      out(pic)
      if (glow > 0.01) {
        // the glow: the picture added onto itself
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; out(pic, glow * 0.5); ctx.restore()
      }
      dust(ctx, b, c, p, seed, dir)
      return
    }
    case 'sparkle': {
      // B shows through sparkling dots that grow until they join
      put(ctx, A, b, fit)
      const n = 46, R = Math.max(w, h) * 0.2
      const dots: [number, number, number, number][] = []
      for (let i = 0; i < n; i++) {
        const t0 = hash(i * 1.7 + seed) * 0.55, q = clamp01((p - t0) / 0.45)
        if (q > 0) dots.push([x + hash(i * 4.3 + seed) * w, y + hash(i * 9.1 + seed) * h, R * smooth(q), q])
      }
      clipped(() => { for (const [dx, dy, r] of dots) { ctx.moveTo(dx + r, dy); ctx.arc(dx, dy, r, 0, Math.PI * 2) } if (p > 0.97) ctx.rect(x, y, w, h) }, B)
      inBox(() => {
        ctx.globalCompositeOperation = 'lighter'
        const s = Math.max(3, Math.min(w, h) * 0.04)
        dots.forEach(([dx, dy, , q], i) => glint(ctx, dx, dy, s * bell(q) * 1.2, i % 2 ? c.color : c.color2, bell(q) * 0.85, q * 4 + i))
      })
      return
    }
    case 'confetti': {
      put(ctx, A, b, fit, Math.min(1, 2 * (1 - e))); put(ctx, B, b, fit, Math.min(1, 2 * e))
      const cols = [c.color, c.color2, '#ffffff', '#5ee0ff', '#8dff6a']
      inBox(() => {
        const n = Math.min(120, Math.max(30, Math.round(w * h / 3000))), s = Math.max(3, Math.min(w, h) * 0.035)
        for (let i = 0; i < n; i++) {
          const t0 = hash(i + seed * 3) * 0.35, q = (p - t0) / 0.65
          if (q <= 0 || q >= 1) continue
          const px = x + (hash(i * 2.3 + seed) + Math.sin(q * 6 + i) * 0.05) * w, py = y - s * 2 + (h + s * 4) * q * (0.8 + hash(i * 5.1) * 0.4)
          ctx.save()
          ctx.translate(px, py); ctx.rotate(q * 8 + i)
          ctx.scale(1, Math.cos(q * 12 + i * 2))
          ctx.globalAlpha *= Math.min(1, (1 - q) * 4)
          ctx.fillStyle = cols[i % cols.length]
          ctx.fillRect(-s / 2, -s * 0.3, s, s * 0.6)
          ctx.restore()
        }
      })
      return
    }
    case 'zoom-in': {
      put(ctx, A, b, fit, 1 - e)
      ctx.save(); ctx.translate(cx, cy); const k = 0.4 + 0.6 * e; ctx.scale(k, k); ctx.translate(-cx, -cy)
      put(ctx, B, b, fit, clamp01(e * 1.6)); ctx.restore()
      return
    }
    case 'zoom-out': {
      inBox(() => {
        ctx.save(); ctx.translate(cx, cy); let k = 0.85 + 0.15 * e; ctx.scale(k, k); ctx.translate(-cx, -cy); put(ctx, B, b, fit, clamp01(e * 1.4)); ctx.restore()
        ctx.save(); ctx.translate(cx, cy); k = 1 + 0.8 * e; ctx.scale(k, k); ctx.translate(-cx, -cy); put(ctx, A, b, fit, 1 - e); ctx.restore()
      })
      return
    }
    case 'pixelate': {
      // blocks grow to the middle (the picture swaps there) and shrink again
      const q = bell(p), bs = Math.max(1, Math.round(1 + q * Math.min(pw, ph) / 10))
      const sw = Math.max(1, Math.ceil(pw / bs)), sh = Math.max(1, Math.ceil(ph / bs))
      const s = scratch(1, sw, sh)
      put(s, A, { x: 0, y: 0, w: sw, h: sh }, fit, 1 - clamp01((p - 0.4) / 0.2))
      put(s, B, { x: 0, y: 0, w: sw, h: sh }, fit, clamp01((p - 0.4) / 0.2))
      ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(s.canvas, x, y, w, h); ctx.restore()
      return
    }
    case 'glitch': {
      const src = into(0, s => put(s, p < 0.5 ? A : B, local, fit))
      const q = bell(p), rows = 14, step = Math.floor(p * 24)
      inBox(() => {
        for (let r = 0; r < rows; r++) {
          const r0 = hash(r * 3.3 + step) ** 2, sh = ph / rows, off = (hash(r * 1.9 + step * 7) - 0.5) * pw * 0.25 * q * (r0 > 0.4 ? 1 : 0.15)
          ctx.drawImage(src, 0, r * sh, pw, sh, x + off / rx, y + r * sh / ry, w, sh / ry)
        }
        ctx.globalCompositeOperation = 'lighter'
        for (let r = 0; r < 5; r++) {
          if (hash(r + step * 3) > q) continue
          ctx.fillStyle = rgba(r % 2 ? c.color : '#00e5ff', 0.35 * q)
          ctx.fillRect(x, y + hash(r * 5 + step) * h, w, Math.max(2, h * 0.03 * hash(r + step)))
        }
      })
      return
    }
    case 'slide-left': case 'slide-right': case 'slide-up': case 'slide-down':
    case 'push-left': case 'push-right': case 'push-up': case 'push-down': {
      const d = fx.slice(fx.indexOf('-') + 1), push = fx.startsWith('push')
      const vx = d === 'left' ? -1 : d === 'right' ? 1 : 0, vy = d === 'up' ? -1 : d === 'down' ? 1 : 0
      inBox(() => {
        if (push) { ctx.save(); ctx.translate(vx * w * e, vy * h * e); put(ctx, A, b, fit); ctx.restore() }
        else put(ctx, A, b, fit)
        ctx.save(); ctx.translate(-vx * w * (1 - e), -vy * h * (1 - e)); put(ctx, B, b, fit); ctx.restore()
      })
      return
    }
    case 'wipe-left': case 'wipe-right': case 'wipe-up': case 'wipe-down': {
      put(ctx, A, b, fit)
      const horiz = fx === 'wipe-left' || fx === 'wipe-right'
      const at = fx === 'wipe-right' ? x + w * e : fx === 'wipe-left' ? x + w * (1 - e) : fx === 'wipe-down' ? y + h * e : y + h * (1 - e)
      clipped(() => {
        if (fx === 'wipe-right') ctx.rect(x, y, at - x, h)
        else if (fx === 'wipe-left') ctx.rect(at, y, x + w - at, h)
        else if (fx === 'wipe-down') ctx.rect(x, y, w, at - y)
        else ctx.rect(x, at, w, y + h - at)
      }, B)
      edgeGlow(ctx, b, horiz ? 'x' : 'y', at, c.color, bell(p) * 0.9)
      return
    }
    case 'wipe-diagonal': {
      put(ctx, A, b, fit)
      const t = (w + h) * (e * 1.0001)
      clipped(() => { ctx.moveTo(x, y); ctx.lineTo(x + Math.min(w, t), y); ctx.lineTo(x + Math.min(w, t), y + Math.max(0, t - w)); ctx.lineTo(x + Math.max(0, t - h), y + Math.min(h, t)); ctx.lineTo(x, y + Math.min(h, t)); ctx.closePath() }, B)
      inBox(() => {
        ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = rgba(c.color, bell(p) * 0.9); ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.03)
        ctx.beginPath(); ctx.moveTo(x + t, y); ctx.lineTo(x, y + t); ctx.stroke()
      })
      return
    }
    case 'clock': {
      put(ctx, A, b, fit)
      const a0 = -Math.PI / 2, a1 = a0 + Math.PI * 2 * e
      clipped(() => { ctx.moveTo(cx, cy); ctx.arc(cx, cy, diag, a0, a1); ctx.closePath() }, B)
      inBox(() => {
        ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = rgba(c.color, bell(p) * 0.9); ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.025)
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a1) * diag, cy + Math.sin(a1) * diag); ctx.stroke()
      })
      return
    }
    case 'blinds': case 'blinds-v': {
      put(ctx, A, b, fit)
      const n = 8, v = fx === 'blinds-v'
      clipped(() => {
        for (let i = 0; i < n; i++) {
          const q = clamp01(e * 1.3 - i * 0.3 / n)
          if (v) ctx.rect(x + i * w / n, y, w / n * q + 0.5, h); else ctx.rect(x, y + i * h / n, w, h / n * q + 0.5)
        }
      }, B)
      return
    }
    case 'bars': {
      put(ctx, A, b, fit)
      const n = 12
      clipped(() => {
        for (let i = 0; i < n; i++) {
          const q = smooth(clamp01((p - hash(i * 2.9 + seed) * 0.45) / 0.55))
          ctx.rect(x + i * w / n, y, w / n + 0.5, h * q)
        }
      }, B)
      return
    }
    case 'tiles': {
      put(ctx, A, b, fit)
      const cols = Math.max(3, Math.round(8 * Math.sqrt(w / Math.max(1, h)))), rows = Math.max(3, Math.round(cols * h / Math.max(1, w)))
      const tw = w / cols, th = h / rows
      clipped(() => {
        for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
          const t = clamp01((p - hash(r * 31 + q * 7 + seed) * 0.6) / 0.4)
          if (t <= 0) continue
          const k = smooth(t)
          ctx.rect(x + q * tw + tw * (1 - k) / 2, y + r * th + th * (1 - k) / 2, tw * k + 0.5, th * k + 0.5)
        }
      }, B)
      return
    }
    case 'iris': case 'diamond': case 'heart': case 'star': {
      put(ctx, A, b, fit)
      const trace = () => {
        if (fx === 'iris') ctx.arc(cx, cy, diag / 2 * e, 0, Math.PI * 2)
        else if (fx === 'diamond') { ctx.moveTo(cx, cy - h * e); ctx.lineTo(cx + w * e, cy); ctx.lineTo(cx, cy + h * e); ctx.lineTo(cx - w * e, cy); ctx.closePath() }
        else if (fx === 'heart') heartPath(ctx, cx, cy + diag * 0.08 * e, diag * 1.7 * e)
        else starPath(ctx, cx, cy, diag * 1.15 * e)
      }
      clipped(trace, B)
      inBox(() => {
        ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = rgba(c.color, bell(p) * 0.85); ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.025); ctx.lineJoin = 'round'
        ctx.beginPath(); trace(); ctx.stroke()
      })
      return
    }
    case 'ripple': {
      put(ctx, A, b, fit)
      const n = 7, drops: [number, number, number, number][] = []
      for (let i = 0; i < n; i++) {
        const t0 = i * 0.07, q = clamp01((p - t0) / (1 - t0))
        if (q > 0) drops.push([i ? x + hash(i * 3 + seed) * w : cx, i ? y + hash(i * 5 + seed) * h : cy, diag * smooth(q) * (i ? 0.8 : 1.05), q])
      }
      clipped(() => { for (const [dx, dy, r] of drops) { ctx.moveTo(dx + r, dy); ctx.arc(dx, dy, r, 0, Math.PI * 2) } }, B)
      inBox(() => {
        ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = Math.max(1.5, Math.min(w, h) * 0.015)
        for (const [dx, dy, r, q] of drops) { ctx.strokeStyle = rgba(c.color, bell(q) * 0.8); ctx.beginPath(); ctx.arc(dx, dy, r, 0, Math.PI * 2); ctx.stroke() }
      })
      return
    }
    case 'flip': case 'flip-v': {
      const k = Math.cos(Math.PI * e), it = e < 0.5 ? A : B, v = fx === 'flip-v'
      const shade = into(0, s => { put(s, it, local, fit); wash(s, '#000000', bell(p) * 0.45) })
      ctx.save(); ctx.translate(cx, cy); ctx.scale(v ? 1 : Math.max(0.001, Math.abs(k)), v ? Math.max(0.001, Math.abs(k)) : 1); ctx.translate(-cx, -cy)
      out(shade); ctx.restore()
      return
    }
    case 'cube': {
      // A turns away to the left while B turns in from the right, both hinged on the moving edge
      const edge = x + w * (1 - e)
      if (1 - e > 0.001) {
        const sa = into(0, s => { put(s, A, local, fit); wash(s, '#000000', e * 0.55) })
        ctx.drawImage(sa, x, y + h * 0.06 * e, edge - x, h * (1 - 0.12 * e))
      }
      if (e > 0.001) {
        const sb = into(1, s => { put(s, B, local, fit); wash(s, '#000000', (1 - e) * 0.55) })
        ctx.drawImage(sb, edge, y + h * 0.06 * (1 - e), x + w - edge, h * (1 - 0.12 * (1 - e)))
      }
      return
    }
    case 'spin': {
      const first = e < 0.5, q = first ? e * 2 : (e - 0.5) * 2, k = first ? 1 - q : q
      ctx.save(); ctx.translate(cx, cy); ctx.rotate((first ? q : q - 1) * Math.PI); ctx.scale(Math.max(0.001, k), Math.max(0.001, k)); ctx.translate(-cx, -cy)
      put(ctx, first ? A : B, b, fit, first ? 1 - q * 0.3 : 0.7 + q * 0.3); ctx.restore()
      return
    }
    case 'shatter': {
      put(ctx, B, b, fit, clamp01(p * 3))
      const src = into(0, s => put(s, A, local, fit))
      const cols = 6, rows = 5, tw = w / cols, th = h / rows
      // the pieces stay in the box (an ad's block, the slide's other things are left alone)
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
        const i = r * cols + q, t = clamp01((p - hash(i * 1.3 + seed) * 0.35 - (rows - r) * 0.03) / 0.6)
        if (t >= 1) continue
        const dx = (hash(i * 7.1 + seed) - 0.5) * w * 0.4 * t, dy = h * 1.2 * t * t, rot = (hash(i * 3.7) - 0.5) * 3 * t
        ctx.save()
        ctx.globalAlpha *= 1 - t * t
        ctx.translate(x + q * tw + tw / 2 + dx, y + r * th + th / 2 + dy); ctx.rotate(rot)
        const k = 1 - 0.3 * t
        ctx.drawImage(src, q * tw * rx, r * th * ry, tw * rx, th * ry, -tw / 2 * k, -th / 2 * k, tw * k, th * k)
        ctx.restore()
      }
      ctx.restore()
      return
    }
    default:
      put(ctx, B, b, fit)
  }
}
