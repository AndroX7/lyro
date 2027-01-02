import type { Asset, Carousel, CarouselBox, CarouselFit, CarouselFx, CarouselWind, Doc, ImageLayer, Layer, TextLayer } from '../types'
import { assetFrame } from './media'
import { applyKey } from './chroma'
import { layerHeight, layerX, layerY } from './geometry'

/**
 * Carousel: an image layer showing several pictures / videos one after the other in its box, each handing
 * over to the next with a transition. Everything follows the renderer clock (the editor, OBS, exports),
 * so it needs no state of its own; at rest it costs one picture draw, a transition a few more.
 */

export const CAROUSEL = { hold: { min: 0.5, max: 60 }, dur: { min: 0.2, max: 5 }, dust: { min: 0.25, max: 3 }, max: 30 }

export const DEFAULT_CAROUSEL: Omit<Carousel, 'items'> = { hold: 3, dur: 2, fx: 'glitter-fade', color: '#ffd76a', color2: '#ff7ad9', fit: 'stretch', wind: 'right', dust: 1 }

export type FxGroup = 'Sparkle & light' | 'Fades & zoom' | 'Slides' | 'Wipes' | 'Shapes' | '3D & motion' | 'Surprise'
/** the transitions, as offered: `color` = uses the colour, `color2` = and the second one */
export const CAROUSEL_FX: { id: CarouselFx; label: string; group: FxGroup; color?: boolean; color2?: boolean; wind?: boolean }[] = [
  { id: 'glitter-fade', label: 'Glitter fade', group: 'Sparkle & light', color: true, color2: true, wind: true },
  { id: 'glow-dust', label: 'Glowing dust', group: 'Sparkle & light', color: true, wind: true },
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

/** a carousel slide with no picture: only its texts (a title, a caption…) */
export const TEXT_SLIDE = '@text'
export const isTextSlide = (id: string) => id === TEXT_SLIDE
/** the carousel's first real picture (none: only text slides) */
export const firstPicture = (items: readonly string[]) => items.find(id => !isTextSlide(id)) ?? ''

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
    dust: num(r.dust, d.dust, CAROUSEL.dust.min, CAROUSEL.dust.max),
    ...(() => {
      const bx = Array.isArray(r.boxes) ? items.map((_, i) => boxOk((r.boxes as unknown[])[i])) : null
      const edit = typeof r.edit === 'number' && Number.isInteger(r.edit) && r.edit > 0 && r.edit < items.length ? r.edit : 0
      // keys: one per picture, all different (a missing / repeated one is made from its place)
      const seen = new Set<string>()
      const keys = Array.isArray(r.keys) ? items.map((_, i) => {
        const k = (r.keys as unknown[])[i]
        const v = typeof k === 'string' && k && !seen.has(k) ? k : `p${i}`
        seen.add(v)
        return v
      }) : null
      const fxs = Array.isArray(r.fxs) ? items.map((_, i) => { const f = (r.fxs as unknown[])[i]; return FX_IDS.includes(f as CarouselFx) ? f as CarouselFx : null }) : null
      return {
        ...(bx && bx.some(Boolean) ? { boxes: bx } : {}), ...(edit ? { edit } : {}),
        ...(keys && new Set(keys).size === keys.length ? { keys } : {}), ...(fxs && fxs.some(Boolean) ? { fxs } : {}),
      }
    })(),
  }
}

const boxOk = (v: unknown): CarouselBox | null => {
  if (!v || typeof v !== 'object') return null
  const b = v as Record<string, unknown>
  const f = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  return f(b.x) && f(b.y) && f(b.w) && f(b.h) && (b.w as number) >= 1 && (b.h as number) >= 1 ? { x: b.x as number, y: b.y as number, w: b.w as number, h: b.h as number } : null
}

/* ---------- each picture's box ---------- */

/** the picture being edited (in the layer's box) */
export const editIndex = (c: Carousel) => Math.min(c.items.length - 1, Math.max(0, c.edit ?? 0))

/** where each picture sits: the edited one in the layer's box, the others in their own (or the layer's) */
export function itemBoxes(l: ImageLayer & { carousel: Carousel }, W: number, H: number): CarouselBox[] {
  const own = { x: layerX(l, W), y: layerY(l, H), w: l.w, h: l.h }, e = editIndex(l.carousel)
  return l.carousel.items.map((_, i) => (i === e ? own : l.carousel.boxes?.[i] ?? own))
}

export const unionBox = (bs: CarouselBox[]): CarouselBox => {
  const x0 = Math.min(...bs.map(b => b.x)), y0 = Math.min(...bs.map(b => b.y))
  const x1 = Math.max(...bs.map(b => b.x + b.w)), y1 = Math.max(...bs.map(b => b.y + b.h))
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }
}

/** a new picture's box: as tall as `base`, as wide as its own proportions, on the same middle */
export function boxFor(base: CarouselBox, a: Asset | undefined, W = Infinity): CarouselBox {
  const iw = a?.img.naturalWidth || base.w, ih = a?.img.naturalHeight || base.h
  let h = base.h, w = Math.max(1, Math.round(h * iw / ih))
  // never wider than the slide; kept on it
  if (w > W) { h = Math.max(1, Math.round(h * W / w)); w = W }
  const x = Math.round(base.x + base.w / 2 - w / 2)
  return { x: Math.max(0, Math.min(W - w, x)), y: base.y + Math.round((base.h - h) / 2), w, h }
}

/** the layer as covering every picture (for the glow / outline around whichever is on) */
export function coverLayer(l: ImageLayer & { carousel: Carousel }, W: number, H: number): ImageLayer & { carousel: Carousel } {
  const u = unionBox(itemBoxes(l, W, H))
  return { ...l, x: u.x, y: u.y, w: u.w, h: u.h }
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

/** each picture's lasting key (what its texts point to) */
export const keysOf = (c: Carousel) => c.items.map((_, i) => c.keys?.[i] ?? `p${i}`)

/** picture `i`'s transition to the next one (its own, or the carousel's) */
export const itemFx = (c: Carousel, i: number): CarouselFx => c.fxs?.[i] ?? c.fx

/**
 * the transition handing over at cycle `k`, from picture `i` (its own one, or the carousel's; Random picks
 * a different one each time, the same on every screen)
 */
export function fxAt(c: Carousel, k: number, i?: number): CarouselFx {
  const fx = i == null ? c.fx : itemFx(c, i)
  if (fx !== 'random') return fx
  return PICKABLE[Math.floor(hash(k + 0.5) * PICKABLE.length) % PICKABLE.length]
}

/* ---------- its texts ---------- */

/** the texts going with carousel `l`'s pictures, bottom-most first (as drawn) */
export const carTexts = (doc: Pick<Doc, 'layers'>, l: Layer) => doc.layers.filter((t): t is TextLayer & { car: NonNullable<TextLayer['car']> } => t.kind === 'text' && t.car?.id === l.id).reverse()

/** which picture carousel `l` is held on by the selection `pin`: itself (the one being placed) or one of its texts (that one's picture) */
export function pinnedItem(l: ImageLayer & { carousel: Carousel }, pin: readonly string[] | undefined, texts: readonly TextLayer[]): number | null {
  if (!pin?.length) return null
  if (pin.includes(l.id)) return editIndex(l.carousel)
  const t = texts.find(x => pin.includes(x.id))
  const i = t?.car ? keysOf(l.carousel).indexOf(t.car.item) : -1
  return i >= 0 ? i : null
}

/** the carousel a text goes with, and the index of its picture (null: a text of its own, or its carousel / picture is gone) */
export function textHome(doc: Doc, t: Layer): { l: ImageLayer & { carousel: Carousel }; i: number } | null {
  if (t.kind !== 'text' || !t.car) return null
  const l = doc.layers.find(x => x.id === t.car!.id)
  if (!l || !isCarousel(l)) return null
  const i = keysOf(l.carousel).indexOf(t.car.item)
  return i < 0 ? null : { l, i }
}

/**
 * Whether a carousel's text is off on the editor's canvas (so it cannot be clicked there): its picture is
 * not the one held on (by `sel`), or, when nothing of it is picked, not the one being placed.
 */
export function carTextOff(doc: Doc, t: Layer, sel: readonly string[], rolling?: ReadonlyMap<string, number>): boolean {
  const home = textHome(doc, t)
  if (!home) return false
  if (!home.l.visible) return true
  const on = pinnedItem(home.l, sel, carTexts(doc, home.l)) ?? rolling?.get(home.l.id) ?? editIndex(home.l.carousel)
  return on !== home.i
}

/** the texts on the picture carousel `l` has on (held by `sel`, else the one being placed), to move / size with it */
export function carRiders(doc: Doc, l: ImageLayer & { carousel: Carousel }, sel: readonly string[]) {
  const texts = carTexts(doc, l), key = keysOf(l.carousel)[pinnedItem(l, sel, texts) ?? editIndex(l.carousel)]
  return texts.filter(t => t.car.item === key && !t.locked)
}

/**
 * Texts following their picture from box `from` to box `to`: each keeps its place on the picture, its
 * width stretches with the picture's, its letters grow / shrink with the smaller of the two changes (a
 * picture stretched one way only keeps the letters' size).
 */
export function fitRiders(texts: readonly TextLayer[], from: CarouselBox, to: CarouselBox, W: number, H: number): TextLayer[] {
  const kx = to.w / Math.max(1, from.w), ky = to.h / Math.max(1, from.h), k = Math.min(kx, ky)
  return texts.map(t => {
    const cx = layerX(t, W) + t.w / 2, cy = layerY(t, H) + layerHeight(t) / 2
    const r = Math.round
    const n: TextLayer = {
      ...t, w: Math.max(10, r(t.w * kx)), size: Math.max(4, r(t.size * k)),
      track: r(t.track * k * 10) / 10, strokeW: r(t.strokeW * k * 10) / 10, glowB: r(t.glowB * k),
    }
    const ncx = to.x + (cx - from.x) * kx, ncy = to.y + (cy - from.y) * ky
    return { ...n, x: r(ncx - n.w / 2), y: r(ncy - layerHeight(n) / 2) }
  })
}

/**
 * The editor, a carousel running (not held on a picture): which picture each one shows now, by layer id.
 * Pictures handing over count as the one going (until the next one is fully on).
 */
export function rollingNow(doc: Doc, sel: readonly string[], clock: number): Map<string, number> {
  const out = new Map<string, number>()
  for (const l of visibleCarousels(doc)) if (pinnedItem(l, sel, carTexts(doc, l)) == null) out.set(l.id, carouselAt(l.carousel, clock).i)
  return out
}

/** seconds until a running carousel puts its next picture on (Infinity: none runs) */
export function nextRoll(doc: Doc, sel: readonly string[], clock: number): number {
  let best = Infinity
  for (const l of visibleCarousels(doc)) {
    if (pinnedItem(l, sel, carTexts(doc, l)) != null) continue
    const per = l.carousel.hold + l.carousel.dur
    best = Math.min(best, (Math.floor(clock / per) + 1) * per - clock)
  }
  return best
}

/** what carousel `l` shows now: held on picture `pin`, or at `clock` */
export const shownAt = (c: Carousel, clock: number, pin: number | null) => (pin != null ? { i: pin, j: 0, p: 0, k: 0 } : carouselAt(c, clock))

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
/**
 * a picture to draw; `rel`: its own box as a share of the box the transition fills (absent = all of it);
 * `fit`: how it goes in its box, when not the carousel's (a picture made up with its texts is stretched);
 * `pic`: the picture's own part of the box, when `rel` is more (its texts round it)
 */
export type Item = { src: CanvasImageSource; iw: number; ih: number; rel?: CarouselBox; fit?: CarouselFit; pic?: CarouselBox }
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
function put(ctx: Ctx, it: Item | null, bb: Box, fit: CarouselFit, alpha = 1) {
  if (!it || alpha <= 0) return
  // its own part of the box (each picture has its own place and size)
  const r = it.rel, b = r ? { x: bb.x + r.x * bb.w, y: bb.y + r.y * bb.h, w: r.w * bb.w, h: r.h * bb.h } : bb
  const a = ctx.globalAlpha
  ctx.globalAlpha = a * alpha
  fit = it.fit ?? fit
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

/** how much of the dust still shows at `fx` (a share of the box's width): all of it over the box, fading out past its sides */
const reach = (fx: number, far: number) => { const o = fx < 0 ? -fx : fx > 1 ? fx - 1 : 0; return o <= 0 ? 1 : 1 - smooth(clamp01(o / far)) }

/**
 * Glowing glitter dust carried by the wind across box `b` and on past it (the wind does not stop at the
 * picture's edge: it blows in from beside it and fades out beyond): specks streaming in
 * from one side with a fluttering drift, each a white-hot core in a halo of its colour, flickering, with a
 * faint glowing trail; the odd one flares into a glint. Densest while the pictures swap. The halo is one
 * small sprite per colour, so hundreds of specks cost a few hundred tiny draws.
 */
function dust(ctx: Ctx, b: Box, c: Pick<Carousel, 'color' | 'color2'>, p: number, seed: number, dir: number, amount: number) {
  const { x, y, w, h } = b
  const m = Math.min(w, h)
  const n = Math.round(Math.min(900, Math.min(380, Math.max(110, w * h / 550)) * amount))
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
    const y0 = -0.06 + hash(i * 4.9 + seed * 3) * 1.12
    // gusts: each speck rides a wave, drifting a little as it goes (from beside the box to past its other side)
    const fx = -0.32 + 1.64 * u
    const px = x + (dir > 0 ? fx : 1 - fx) * w
    const py = y + (y0 + Math.sin(u * 7 + i * 1.7) * 0.05 + (u - 0.5) * 0.08 * (hash(i + 3) - 0.3)) * h
    const r = m * (0.003 + hash(i * 7.3) ** 2 * 0.01)
    // fades in and out at the ends, and flickers on the way
    const flick = 0.6 + 0.4 * Math.sin(p * (26 + hash(i * 5.5) * 30) + i * 2.3)
    const a = Math.min(1, u * 8, (1 - u) * 6) * flick * reach(fx, 0.3)
    if (a <= 0.02) continue
    const k = i % 6 === 0 ? 2 : i % 2
    specks.push([px, py, r, a, k])
    // a faint streak of light behind it, against the wind
    const tl = r * (5 + hash(i) * 8)
    trails[k].moveTo(px, py - r * 0.45); trails[k].lineTo(px - dir * tl, py); trails[k].lineTo(px, py + r * 0.45); trails[k].closePath()
    if (i % 10 === 0) glints.push([px, py, r * (3.5 + 3 * Math.sin(p * 30 + i) ** 2), cols[k], a, p * 5 + i])
  }
  ctx.save()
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

const mix = (a: string, b: string, t: number) => {
  const x = rgb(a), y = rgb(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')
}

/**
 * Glowing sand: a wavy ribbon of fine glittering grains flowing across box `b` with the wind, like gold
 * dust in the air. Thousands of grains crowd its middle line (brighter there, thinning out and fanning
 * wider towards the tail), silky threads of light run along it, and soft out-of-focus specks float round
 * it. No stars: just grains that twinkle. Grains are tiny squares batched into a few paths by brightness,
 * so the lot costs a handful of fills.
 */
function sand(ctx: Ctx, b: Box, color: string, p: number, seed: number, dir: number, amount: number) {
  const { x, y, w, h } = b
  const m = Math.min(w, h)
  // the ribbon's head comes in from beside the box and goes on past its other side (fading out there: the
  // wind does not stop at the picture's edge); it is `L` (share of the width) long
  const L = 0.95, far = 0.38, head = -0.3 + p * (1.6 + L)
  const amp = 0.2 * h, ph0 = seed * 1.7
  const centre = (fx: number, s: number) => y + h * 0.5 + amp * Math.sin(fx * 5.2 + ph0 + p * 2.2) * (0.6 + 0.4 * s) + amp * 0.35 * Math.sin(fx * 11 + ph0 * 2)
  const X = (fx: number) => x + (dir > 0 ? fx : 1 - fx) * w
  // brightest just behind the head, dying out towards the tail
  const ends = (s: number) => Math.min(1, (1 - s) * 3.5, s * 25 + 0.15)
  // more dust: more grains, and a wider, brighter stream
  const wide = Math.sqrt(amount)
  const spreadAt = (s: number) => m * (0.05 + 0.3 * s) * (0.75 + 0.25 * wide)
  const n = Math.round(Math.min(9000, Math.min(4200, Math.max(1200, w * h / 100)) * amount))
  const levels = [0.14, 0.32, 0.55, 0.85]
  const grains = levels.map(() => new Path2D())
  const hot = new Path2D()
  const unit = Math.max(0.6, m / 380)
  for (let i = 0; i < n; i++) {
    const s = hash(i * 0.731 + seed * 3.3) ** 0.85
    const fx = head - s * L + Math.sin(p * 9 + i) * 0.004
    if (fx < -far || fx > 1 + far) continue
    // across the ribbon: bunched in the middle, fanning out towards the tail
    const g = i % 3 ? (hash(i * 1.91 + seed) + hash(i * 2.73) - 1) : (hash(i * 1.91 + seed) + hash(i * 2.73) + hash(i * 3.37 + seed * 2) - 1.5) / 1.5
    const gy = centre(fx, s) + g * spreadAt(s) + Math.sin(p * 6 + i * 0.37) * m * 0.005
    const gx = X(fx)
    const core = 1 - Math.min(1, Math.abs(g)) * 0.75
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(p * (20 + hash(i * 4.1) * 40) + i))
    const a = core ** 1.2 * ends(s) * tw * reach(fx, far)
    if (a < 0.08) continue
    const r = unit * (0.55 + hash(i * 6.7) ** 3 * 1.7)
    if (a > 0.72 && i % 3 === 0) { hot.rect(gx - r * 0.7, gy - r * 0.7, r * 1.4, r * 1.4); continue }
    const k = a > 0.6 ? 3 : a > 0.38 ? 2 : a > 0.2 ? 1 : 0
    grains[k].rect(gx - r / 2, gy - r / 2, r, r)
  }
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const a0 = ctx.globalAlpha
  // a luminous haze along the ribbon (the light the dust gives off), dimmer away from the picture
  const haze = hazeSprite(color)
  for (let j = 0; j < 14; j++) {
    const s = (j + 0.5) / 14, fx = head - s * L
    if (fx < -far || fx > 1 + far) continue
    const sz = spreadAt(s) * 3.2 + m * 0.12
    ctx.globalAlpha = a0 * 0.12 * ends(s) * Math.min(1.8, 0.6 + 0.4 * amount) * reach(fx, far) ** 2
    ctx.drawImage(haze, X(fx) - sz / 2, centre(fx, s) - sz / 2, sz, sz)
  }
  ctx.globalAlpha = a0
  // silky threads of light through it, fading at both ends
  ctx.lineCap = 'round'
  const thread = mix(color, '#ffffff', 0.5)
  for (let t = 0; t < 2; t++) {
    const off = (t ? 1 : -0.4) * m * 0.02
    for (let seg = 0; seg < 8; seg++) {
      const s0 = seg / 8, s1 = (seg + 1) / 8
      const path = new Path2D()
      let started = false
      for (let j = 0; j <= 6; j++) {
        const s = s0 + (s1 - s0) * j / 6, fx = head - s * L
        if (fx < -far || fx > 1 + far) continue
        const py = centre(fx, s) + off * (1 + s * 4)
        if (started) path.lineTo(X(fx), py); else { path.moveTo(X(fx), py); started = true }
      }
      if (!started) continue
      const fa = ends((s0 + s1) / 2) * (t ? 0.6 : 1) * reach(head - (s0 + s1) / 2 * L, far)
      ctx.strokeStyle = rgba(color, 0.1 * fa); ctx.lineWidth = m * 0.012; ctx.stroke(path)
      ctx.strokeStyle = rgba(thread, 0.32 * fa); ctx.lineWidth = Math.max(0.7, m * 0.0022); ctx.stroke(path)
    }
  }
  // the sand
  levels.forEach((lv, k) => { ctx.fillStyle = rgba(color, lv); ctx.fill(grains[k]) })
  ctx.fillStyle = rgba(mix(color, '#ffffff', 0.6), 1); ctx.fill(hot)
  // soft out-of-focus specks floating round the ribbon
  for (let i = 0, nb = Math.round(46 * amount); i < nb; i++) {
    const s = hash(i * 5.13 + seed), fx = head - s * L * 1.1 + Math.sin(p * 3 + i) * 0.01
    if (fx < -far || fx > 1 + far) continue
    const g = (hash(i * 8.1 + seed) - 0.5) * 2
    const py = centre(fx, s) + g * m * (0.12 + 0.38 * s)
    const sz = m * (0.012 + hash(i * 2.9) * 0.035)
    ctx.globalAlpha = a0 * 0.55 * Math.min(1, (1 - s) * 4) * (0.5 + 0.5 * Math.sin(p * 7 + i)) * reach(fx, far)
    ctx.drawImage(haze, X(fx) - sz / 2, py - sz / 2, sz, sz)
  }
  ctx.restore()
}

/** a soft round glow in `color`, no hot core (the haze and the out-of-focus specks), drawn once per colour */
const hazeSprites = new Map<string, HTMLCanvasElement>()
function hazeSprite(color: string) {
  let c = hazeSprites.get(color)
  if (c) return c
  c = document.createElement('canvas')
  c.width = c.height = 64
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, rgba(mix(color, '#ffffff', 0.25), 1)); g.addColorStop(0.35, rgba(color, 0.55)); g.addColorStop(1, rgba(color, 0))
  x.fillStyle = g
  x.fillRect(0, 0, 64, 64)
  if (hazeSprites.size > 16) hazeSprites.clear()
  hazeSprites.set(color, c)
  return c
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
 * `pin`: held on that picture (the editor). `texts`: the texts going with its pictures; at rest they are
 * drawn as layers of their own, but during a hand-over each picture goes over together with its texts
 * (`paintText` draws one), as one.
 */
export function drawCarousel(ctx: Ctx, l: ImageLayer & { carousel: Carousel }, W: number, H: number, assets: Record<string, Asset>, clock: number,
  frames?: Record<string, CanvasImageSource>, pin: number | null = null, texts: readonly TextLayer[] = [], paintText?: (c: Ctx, t: TextLayer) => void) {
  if (l.opacity <= 0) return
  const c = l.carousel
  const boxes = itemBoxes(l, W, H)
  const item = (i: number, rel?: CarouselBox): Item | null => {
    const a = assets[c.items[i]]
    if (!a) return null
    const raw = frames?.[a.id] ?? assetFrame(a)
    const src = l.key ? applyKey(raw, l.key, boxes[i].w, boxes[i].h) : raw
    const [iw, ih] = srcSize(src)
    return { src, iw: iw || a.img.naturalWidth || 1, ih: ih || a.img.naturalHeight || 1, rel }
  }
  ctx.save()
  ctx.globalAlpha *= l.opacity
  ctx.imageSmoothingQuality = 'high'
  const st = shownAt(c, clock, pin)
  if (st.p <= 0) put(ctx, item(st.i), boxes[st.i], c.fit)
  else {
    const keys = keysOf(c)
    const own = (i: number) => (paintText ? texts.filter(t => t.car?.item === keys[i]) : [])
    const ti = own(st.i), tj = own(st.j)
    // each picture with its texts round it: the room they take together
    const room = (i: number, ts: TextLayer[]) => unionBox([boxes[i], ...ts.map(t => {
      // (room for letters running past the box, the glow and the outline)
      const pad = t.size * 0.8 + (t.glow ? t.glowB * 2 : 0) + (t.stroke ? t.strokeW * 2 : 0)
      return { x: layerX(t, W) - pad, y: layerY(t, H) - pad, w: t.w + pad * 2, h: layerHeight(t) + pad * 2 }
    })])
    const gi = room(st.i, ti), gj = room(st.j, tj)
    // the hand-over fills both pictures' room; each draws into its own part of it
    const u = unionBox([gi, gj])
    const rel = (b: CarouselBox) => ({ x: (b.x - u.x) / u.w, y: (b.y - u.y) / u.h, w: b.w / u.w, h: b.h / u.h })
    // a picture with texts: made up with them (at the screen's pixels), then handed over as one
    const m = ctx.getTransform(), sc = Math.min(4, Math.max(0.25, Math.hypot(m.a, m.b)))
    const made = (n: number, i: number, ts: TextLayer[], g: CarouselBox): Item | null => {
      const pic = item(i)
      if (!ts.length) return pic && { ...pic, rel: rel(boxes[i]) }
      const pw = Math.max(1, Math.min(2048, Math.ceil(g.w * sc))), ph = Math.max(1, Math.min(2048, Math.ceil(g.h * sc)))
      const s = scratch(n, pw, ph)
      s.setTransform(pw / g.w, 0, 0, ph / g.h, -g.x * pw / g.w, -g.y * ph / g.h)
      put(s, pic, boxes[i], c.fit)
      for (const t of ts) { s.save(); paintText!(s, t); s.restore() }
      return { src: s.canvas, iw: pw, ih: ph, rel: rel(g), fit: 'stretch', pic: rel(boxes[i]) }
    }
    drawFx(ctx, fxAt(c, st.k, st.i), made(2, st.i, ti, gi), made(3, st.j, tj, gj), u, c, st.p, st.k)
  }
  ctx.restore()
}

/** transition `fx` from picture A to B in box `b`, `p` 0..1 (`seed`: this hand-over, for its random bits) */
export function drawFx(ctx: Ctx, fx: CarouselFx, A: Item | null, B: Item | null, b: Box, c: Pick<Carousel, 'fit' | 'color' | 'color2' | 'wind'> & { dust?: number }, p: number, seed: number) {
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
  /** an edge / outline over the pictures: kept on the two pictures themselves (never cut in mid-air at the box's edge) */
  const onPics = (f: () => void) => {
    ctx.save(); ctx.beginPath()
    for (const it of [A, B]) { const r = it?.pic ?? it?.rel; if (r) ctx.rect(x + r.x * w, y + r.y * h, r.w * w, r.h * h); else ctx.rect(x, y, w, h) }
    ctx.clip(); f(); ctx.restore()
  }
  /** light / particles over the pictures: not cut at the box's edge */
  const free = (f: () => void) => { ctx.save(); f(); ctx.restore() }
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
      // the burst of light round it (spilling past the box, fading out)
      const R = diag * 0.6, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R)
      g.addColorStop(0, rgba(c.color, 0.55 * f)); g.addColorStop(1, rgba(c.color, 0))
      free(() => { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(cx - R, cy - R, R * 2, R * 2) })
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
      dust(ctx, b, c, p, seed, dir, c.dust ?? 1)
      return
    }
    case 'glow-dust': {
      // a ribbon of glowing sand flows across; the picture lights up under it and turns into the next
      const dir = windOf(c, seed)
      const glow = bell(clamp01((p - 0.25) / 0.6)) ** 1.3
      const morph = smooth(clamp01((p - 0.4) / 0.3))
      const pic = into(0, s => {
        put(s, A, local, fit, 1 - morph); put(s, B, local, fit, morph)
        wash(s, c.color, glow * 0.14)
        const g = s.createRadialGradient(pw / 2, ph / 2, 0, pw / 2, ph / 2, Math.hypot(pw, ph) / 2)
        g.addColorStop(0, rgba(mix(c.color, '#ffffff', 0.5), 0.45)); g.addColorStop(1, rgba(c.color, 0))
        wash(s, g, glow)
      })
      out(pic)
      if (glow > 0.01) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; out(pic, glow * 0.3); ctx.restore() }
      sand(ctx, b, c.color, p, seed, dir, c.dust ?? 1)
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
      free(() => {
        ctx.globalCompositeOperation = 'lighter'
        const s = Math.max(3, Math.min(w, h) * 0.04)
        dots.forEach(([dx, dy, , q], i) => glint(ctx, dx, dy, s * bell(q) * 1.2, i % 2 ? c.color : c.color2, bell(q) * 0.85, q * 4 + i))
      })
      return
    }
    case 'confetti': {
      put(ctx, A, b, fit, Math.min(1, 2 * (1 - e))); put(ctx, B, b, fit, Math.min(1, 2 * e))
      const cols = [c.color, c.color2, '#ffffff', '#5ee0ff', '#8dff6a']
      // (falling from above the box to below it, a little wider than it)
      free(() => {
        const n = Math.min(120, Math.max(30, Math.round(w * h / 3000))), s = Math.max(3, Math.min(w, h) * 0.035)
        for (let i = 0; i < n; i++) {
          const t0 = hash(i + seed * 3) * 0.35, q = (p - t0) / 0.65
          if (q <= 0 || q >= 1) continue
          const px = x + (-0.08 + hash(i * 2.3 + seed) * 1.16 + Math.sin(q * 6 + i) * 0.05) * w, py = y - h * 0.2 + h * 1.4 * q * (0.8 + hash(i * 5.1) * 0.4)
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
      onPics(() => edgeGlow(ctx, b, horiz ? 'x' : 'y', at, c.color, bell(p) * 0.9))
      return
    }
    case 'wipe-diagonal': {
      put(ctx, A, b, fit)
      const t = (w + h) * (e * 1.0001)
      clipped(() => { ctx.moveTo(x, y); ctx.lineTo(x + Math.min(w, t), y); ctx.lineTo(x + Math.min(w, t), y + Math.max(0, t - w)); ctx.lineTo(x + Math.max(0, t - h), y + Math.min(h, t)); ctx.lineTo(x, y + Math.min(h, t)); ctx.closePath() }, B)
      onPics(() => {
        ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = rgba(c.color, bell(p) * 0.9); ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.03)
        ctx.beginPath(); ctx.moveTo(x + t, y); ctx.lineTo(x, y + t); ctx.stroke()
      })
      return
    }
    case 'clock': {
      put(ctx, A, b, fit)
      const a0 = -Math.PI / 2, a1 = a0 + Math.PI * 2 * e
      clipped(() => { ctx.moveTo(cx, cy); ctx.arc(cx, cy, diag, a0, a1); ctx.closePath() }, B)
      onPics(() => {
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
      onPics(() => {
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
      onPics(() => {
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
