import type { Doc, FrameLayer, ImageFx, ImageLayer, Layer } from '../types'
import { layerX, layerY } from './geometry'
import { drawGlint, ember } from './textfx'
import { splat3d } from './blood3d'
import { drawGore, drawSplatArt, goreJolt } from './fxart'

/**
 * Glow and outline around pictures and frames, plus 25 looping effects on them (glow pulse, fire,
 * blood, frost, lightning, holy light, spin, glitch…). The glow / outline follow the picture's own
 * shape: a PNG logo glows around its letters, not around its box.
 *
 * Performance rules (same spirit as the text effects):
 *  - the outline (the shape stamped in a ring), the glow and the effect's aura (shadowBlur) and its
 *    static overlays (charred, frosted, blood-soaked look…) are drawn ONCE into bitmaps ("halo") and
 *    only copied on later frames; moving the layer does not rebuild them (they are positioned, not
 *    keyed, by x / y), so dragging costs a few extra drawImage calls
 *  - halos are built at a capped resolution (a glow is blurry anyway): big pictures stay cheap
 *  - per frame, effects only copy those bitmaps (alpha, transform, a sweep on the small halo canvas)
 *    and draw small pre-rendered particles, capped in number: no blur per frame
 *  - where the picture's edges are (for flames, drips, sparks) is read once per look, from a tiny
 *    copy painted straight into a CPU canvas (no GPU readback)
 *  - video / GIF: the shape changes every frame, so the halo is rebuilt per frame, at a lower cap
 *  - everything is a pure function of the clock, so exports and OBS match the editor
 */

export type LookLayer = ImageLayer | FrameLayer

export interface ImageFxInfo {
  fx: ImageFx
  label: string
  group: string
  hint: string
  /** default effect colour (effects without one ignore it) */
  color?: string
  /** a soft halo in the effect colour, behind the picture */
  aura?: boolean
  /** needs to know where the picture's edges are (particles) */
  spots?: boolean
  /** how far particles / motion reach outside the box, × the picture's smaller side */
  reach?: number
  /** no own opacity (pure motion: it moves the picture, draws nothing of its own) */
  noOp?: boolean
  /** no density (nothing to have more or less of) */
  noDen?: boolean
}

export const IMAGE_FX: ImageFxInfo[] = [
  { fx: 'none', label: 'None', group: '', hint: '' },
  { fx: 'pulse', label: 'Glow pulse', group: 'Glow', hint: 'The glow swells up, then fades out.', noDen: true },
  { fx: 'flicker', label: 'Neon flicker', group: 'Glow', hint: 'Stutters off and on like a neon sign.' },
  { fx: 'rainbow', label: 'Rainbow glow', group: 'Glow', hint: 'The glow cycles through every colour.', noDen: true },
  { fx: 'shine', label: 'Diamond shine', group: 'Shine', hint: 'A glint sweeps across the picture and sparkles twinkle on it.', spots: true },
  { fx: 'glitter', label: 'Glitter', group: 'Shine', hint: 'Dozens of tiny glints twinkling all over the picture.', color: '#ffd84a', spots: true },
  { fx: 'prism', label: 'Prism', group: 'Shine', hint: 'A rainbow of colour flows through the picture.', noDen: true },
  { fx: 'scan', label: 'Scanner', group: 'Shine', hint: 'A beam of light scans down the picture, sci-fi style.', color: '#5ef2ff', aura: true, noDen: true },
  { fx: 'burning', label: 'Burning', group: 'Elements', hint: 'Flames rise from the picture, which glows with heat.', color: '#ff6a00', aura: true, spots: true, reach: 0.6 },
  { fx: 'burned', label: 'Burned', group: 'Elements', hint: 'Charred and smouldering: embers crackle and smoke drifts up.', color: '#ff5a1f', aura: true, spots: true, reach: 0.8 },
  { fx: 'blood', label: 'Blood drip', group: 'Elements', hint: 'Soaked in blood that runs down and drips off.', color: '#b0001a', spots: true, reach: 0.9 },
  { fx: 'gore', label: 'Blood drip 2', group: 'Elements', hint: 'Blood splashes onto the picture with a jolt, then runs down and drips off.', color: '#a8000f', spots: true, reach: 1 },
  { fx: 'splatter', label: 'Blood splatter', group: 'Elements', hint: 'Blood splats hit the picture, then fade away.', color: '#a3000f', spots: true, reach: 0.25 },
  { fx: 'electric', label: 'Electric', group: 'Elements', hint: 'Lightning crackles around the picture.', color: '#5ad7ff', aura: true, spots: true, reach: 0.45 },
  { fx: 'frost', label: 'Frozen', group: 'Elements', hint: 'Iced over: frosty tint, a cold glow and twinkling ice.', color: '#9fe8ff', aura: true, spots: true, reach: 0.1 },
  { fx: 'toxic', label: 'Toxic', group: 'Elements', hint: 'Radioactive glow with bubbles rising.', color: '#7dff3a', aura: true, spots: true, reach: 0.6 },
  { fx: 'smoke', label: 'Smoke', group: 'Elements', hint: 'Smoke billows up from the picture.', color: '#a0a0a0', spots: true, reach: 1 },
  { fx: 'holy', label: 'Holy light', group: 'Magic', hint: 'Golden aura with rays of light turning behind it.', color: '#ffd76a', aura: true, spots: true, reach: 0.6 },
  { fx: 'shadow', label: 'Dark aura', group: 'Magic', hint: 'A cursed, dark aura with wisps of shadow.', color: '#7a2cff', aura: true, spots: true, reach: 0.8 },
  { fx: 'ripple', label: 'Shockwave', group: 'Magic', hint: 'Rings of light ripple out from the picture.', color: '#ff3df0', reach: 0.5 },
  { fx: 'heartbeat', label: 'Heartbeat', group: 'Motion', hint: 'Beats twice, glow included, then rests.', reach: 0.05 },
  { fx: 'float', label: 'Float', group: 'Motion', hint: 'Bobs gently up and down.', reach: 0.08, noOp: true },
  { fx: 'shake', label: 'Shake', group: 'Motion', hint: 'A nervous tremble (horror, hype, alerts).', reach: 0.05, noOp: true },
  { fx: 'swing', label: 'Swing', group: 'Motion', hint: 'Swings from its top like a hanging sign.', reach: 0.35, noOp: true },
  { fx: 'spin', label: 'Coin spin', group: 'Motion', hint: 'Turns around like a spinning coin.', noOp: true, noDen: true },
  { fx: 'bounce', label: 'Bounce', group: 'Motion', hint: 'Jumps and lands with a squash.', reach: 0.3, noOp: true },
  { fx: 'glitch', label: 'Glitch', group: 'Motion', hint: 'Digital glitches: colour split and sliced picture.', reach: 0.15 },
]

export const IMAGE_FX_IDS = IMAGE_FX.map(x => x.fx)
export const imageFxInfo = (fx: ImageFx) => IMAGE_FX.find(x => x.fx === fx) ?? IMAGE_FX[0]

/** these animate the glow itself, so they need it on */
export const imageFxNeedsGlow = (fx: ImageFx) => fx === 'pulse' || fx === 'flicker' || fx === 'rainbow'

const glowOn = (l: LookLayer) => !!l.glow && l.glowB > 0
const strokeOn = (l: LookLayer) => !!l.stroke && l.strokeW > 0

export const hasImageFx = (l: Layer): l is LookLayer =>
  // `!!l.ifx`: layers from older saves / live scenes may not have the field
  (l.kind === 'image' || l.kind === 'frame') && l.visible && !!l.ifx && l.ifx !== 'none' && (!imageFxNeedsGlow(l.ifx) || glowOn(l))

/** anything to draw besides the picture itself */
export const hasLook = (l: Layer): l is LookLayer => (l.kind === 'image' || l.kind === 'frame') && (glowOn(l) || strokeOn(l) || hasImageFx(l))

export const docHasImageFx = (doc: Doc) => doc.layers.some(hasImageFx)

/** One full cycle of the slowest effect (0 if none). */
export const imageFxLength = (doc: Doc) => doc.layers.reduce((m, l) => (hasImageFx(l) ? Math.max(m, l.ifxSpeed) : m), 0)

const activeFx = (l: LookLayer) => (hasImageFx(l) ? imageFxInfo(l.ifx) : null)

/**
 * A look on something that is not a picture filling its box (a bracket's lit winner's path: thin lines
 * across a big box). `unit`: the size the effect is scaled to (flames, drips, glints…), instead of the
 * box's smaller side; `cells` / `probe`: where its edges are is read finer, from a thicker copy of it
 * (`cell`: one probe cell, in canvas px), or thin lines would vanish in the tiny probe.
 */
export interface LookOpts {
  unit?: number
  cells?: number
  probe?: (c: CanvasRenderingContext2D, cell: number) => void
}
/** the size an effect is scaled to */
const unitOf = (l: LookLayer, o?: LookOpts) => o?.unit ?? Math.min(l.w, l.h)
/** the effect's aura blur, in px */
const auraBlur = (l: LookLayer, o?: LookOpts) => Math.max(6, Math.min(160, unitOf(l, o) * 0.14))
const fxColor = (l: LookLayer, info: ImageFxInfo) => l.ifxC || info.color || '#ffffff'

/** room around the box inside the halo bitmap (glow, outline, aura) */
const haloPad = (l: LookLayer, o?: LookOpts) => {
  const info = activeFx(l)
  return Math.ceil((glowOn(l) ? l.glowB * 2 : 0) + (strokeOn(l) ? l.strokeW : 0) + (info?.aura ? auraBlur(l, o) * 1.6 : 0)) + 2
}

/** how far everything drawn for the layer (halo, particles, motion) reaches outside its box */
export const lookPad = (l: LookLayer) => haloPad(l) + Math.ceil(Math.min(l.w, l.h) * (activeFx(l)?.reach ?? 0) * Math.max(1, l.ifxDen ?? 1))

/* ---------- helpers ---------- */

const TAU = Math.PI * 2
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const seedOf = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0) % 1000 }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const newCanvas = () => document.createElement('canvas')
const fit = (c: HTMLCanvasElement, w: number, h: number) => {
  if (c.width !== w) c.width = w
  if (c.height !== h) c.height = h
  return c
}
function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16) || 0
  return [n >> 16 & 255, n >> 8 & 255, n & 255]
}
function mix(a: string, b: string, k: number) {
  const x = rgb(a), y = rgb(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')
}
const rgba = (hex: string, a: number) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})` }

interface P { x: number; y: number }
interface Spots { top: P[]; bottom: P[]; edge: P[]; inside: P[] }
const NO_SPOTS: Spots = { top: [], bottom: [], edge: [], inside: [] }
const thin = <T,>(a: T[], max: number) => (a.length <= max ? a : a.filter((_, i) => i % Math.ceil(a.length / max) === 0))

/** jagged lightning path from a to b (midpoint displacement, seeded) */
function bolt(a: P, b: P, seed: number, levels = 4) {
  let pts = [a, b]
  let disp = Math.hypot(b.x - a.x, b.y - a.y) * 0.28
  for (let l = 0; l < levels; l++) {
    const next: P[] = [pts[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1]
      const nx = -(q.y - p.y), ny = q.x - p.x, len = Math.hypot(nx, ny) || 1
      const off = (hash(seed + l * 31 + i * 7.7) - 0.5) * 2 * disp
      next.push({ x: (p.x + q.x) / 2 + nx / len * off, y: (p.y + q.y) / 2 + ny / len * off }, q)
    }
    pts = next
    disp *= 0.55
  }
  return pts
}

/* ---------- the cached halo ---------- */

/** halos are built at most this many px on their longest side (pictures / moving media) */
const CAP_STILL = 1280
const CAP_MEDIA = 320
/** video / GIF halos follow the picture at this rate in the editor and OBS (exports: every frame) */
const MEDIA_FPS = 15

interface Halo {
  /** the look it was built for (`lookKey`) and the picture's version */
  part: string
  ver: string
  s: number
  pad: number
  cw: number
  ch: number
  /** the picture itself at halo resolution (also its alpha mask) */
  sil: HTMLCanvasElement
  glow: HTMLCanvasElement | null
  line: HTMLCanvasElement | null
  /** effect: soft halo in the effect colour */
  aura: HTMLCanvasElement | null
  /** effect: static look drawn over the picture (charred, frosted, soaked…) */
  over: HTMLCanvasElement | null
  /** scratch for tints / masked sweeps */
  tmp: HTMLCanvasElement
  /** where the picture's edges are, in halo pixels, and the look they were read for */
  spots: Spots
  spotsPart: string
  /** clock (s) of the last build, for moving media */
  at: number
}

const halos = new Map<string, Halo>()

/** everything that changes the halo, but not where it sits (kept per immutable layer object) */
const lookKeys = new WeakMap<LookLayer, string>()
function lookKey(l: LookLayer) {
  let k = lookKeys.get(l)
  if (k != null) return k
  const info = activeFx(l)
  const key = l.key ? `${l.key.color}/${l.key.similarity}/${l.key.smoothness}/${l.key.spill}` : ''
  const frame = l.kind === 'frame' ? `${l.shape}/${l.radius}/${l.zoom}/${l.panX}/${l.panY}/${l.border ? `${l.borderC}/${l.borderW}` : ''}` : ''
  k = `${l.assetId}|${l.w}|${l.h}|${frame}|${key}|${glowOn(l) ? `${l.glowC}/${l.glowB}` : ''}|${strokeOn(l) ? `${l.strokeC}/${l.strokeW}` : ''}|${info ? `${info.fx}/${info.color ? fxColor(l, info) : ''}` : ''}`
  lookKeys.set(l, k)
  return k
}

let probe: HTMLCanvasElement | null = null
/**
 * Where the picture's edges are: the picture is painted again, tiny (48 cells across), straight into
 * a CPU canvas and read there. Reading the halo bitmap instead would pull it back from the GPU.
 */
function spotsOf(paint: (c: CanvasRenderingContext2D) => void, X: number, Y: number, h: Halo, o?: LookOpts): Spots {
  const spots: Spots = { top: [], bottom: [], edge: [], inside: [] }
  try {
    const step = Math.max(h.cw, h.ch) / (o?.cells ?? 48)
    const w = Math.max(1, Math.ceil(h.cw / step)), hh = Math.max(1, Math.ceil(h.ch / step))
    probe ??= newCanvas()
    fit(probe, w, hh)
    const x = probe.getContext('2d', { willReadFrequently: true })!
    x.setTransform(1, 0, 0, 1, 0, 0)
    x.clearRect(0, 0, w, hh)
    const k = h.s / step
    x.setTransform(k, 0, 0, k, (h.pad - X) * k, (h.pad - Y) * k)
    if (o?.probe) o.probe(x, step / h.s)
    else paint(x)
    x.setTransform(1, 0, 0, 1, 0, 0)
    const d = x.getImageData(0, 0, w, hh).data
    const a = (i: number, j: number) => (i < 0 || j < 0 || i >= w || j >= hh ? 0 : d[(j * w + i) * 4 + 3])
    for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
      if (a(i, j) < 160) continue
      const p = { x: (i + 0.5) * step, y: (j + 0.5) * step }
      const up = a(i, j - 1) < 60, down = a(i, j + 1) < 60
      if (up) spots.top.push(p)
      if (down) spots.bottom.push({ x: p.x, y: (j + 1) * step })
      if (up || down || a(i - 1, j) < 60 || a(i + 1, j) < 60) spots.edge.push(p)
      else spots.inside.push(p)
    }
  } catch { return NO_SPOTS }
  spots.bottom.sort((p, q) => p.x - q.x)
  return { top: thin(spots.top, 200), bottom: thin(spots.bottom, 200), edge: thin(spots.edge, 300), inside: thin(spots.inside, 300) }
}

/** shadow of `src` only (drawn off-canvas, its shadow shifted back in) */
function shadowOf(target: HTMLCanvasElement, src: HTMLCanvasElement, color: string, blur: number, passes = 2) {
  const x = fit(target, src.width, src.height).getContext('2d')!
  x.clearRect(0, 0, src.width, src.height)
  x.save()
  const off = src.width + src.height + 64
  x.shadowColor = color
  x.shadowBlur = blur
  x.shadowOffsetX = off
  for (let i = 0; i < passes; i++) x.drawImage(src, -off, 0)
  x.restore()
}

/** the static look an effect lays over the picture, built once per look */
function buildOver(h: Halo, l: LookLayer, info: ImageFxInfo, seed: number, o?: LookOpts): HTMLCanvasElement | null {
  const { cw, ch } = h
  const color = fxColor(l, info)
  const begin = () => {
    h.over ??= newCanvas()
    const x = fit(h.over, cw, ch).getContext('2d')!
    x.globalCompositeOperation = 'copy'
    x.globalAlpha = 1
    x.drawImage(h.sil, 0, 0)
    return x
  }
  /** the picture's shape filled with a vertical gradient (soaked from the bottom), over its box */
  const soak = (c0: string, c1: string, from: number, to: number) => {
    const x = begin()
    x.globalCompositeOperation = 'source-in'
    const top = h.pad * h.s, tall = ch - top * 2
    const g = x.createLinearGradient(0, top + tall * from, 0, top + tall * to)
    g.addColorStop(0, c0)
    g.addColorStop(1, c1)
    x.fillStyle = g
    x.fillRect(0, 0, cw, ch)
    x.globalCompositeOperation = 'source-over'
    return h.over!
  }
  const flat = (c: string) => {
    const x = begin()
    x.globalCompositeOperation = 'source-in'
    x.fillStyle = c
    x.fillRect(0, 0, cw, ch)
    x.globalCompositeOperation = 'source-over'
    return h.over!
  }
  const u = unitOf(l, o) * h.s
  switch (info.fx) {
    case 'burning': return soak('rgba(0,0,0,0)', mix(color, '#ffd23f', 0.55), 0.25, 0.85)
    case 'blood': return soak('rgba(0,0,0,0)', color, 0.3, 0.85)
    case 'toxic': return soak('rgba(0,0,0,0)', color, 0.2, 1)
    case 'holy': return flat(color)
    case 'shadow': return flat('#000000')
    case 'electric': return flat(mix(color, '#ffffff', 0.5))
    case 'ripple': return flat(color)
    case 'burned': {
      // the picture itself, drained of colour, sunk to dark brown towards the bottom, with scorch blotches
      const x = begin()
      x.globalCompositeOperation = 'saturation'
      x.globalAlpha = 0.75
      x.fillStyle = '#000'
      x.fillRect(0, 0, cw, ch)
      x.globalAlpha = 1
      x.globalCompositeOperation = 'destination-in'
      x.drawImage(h.sil, 0, 0)
      x.globalCompositeOperation = 'source-atop'
      const g = x.createLinearGradient(0, 0, 0, ch)
      g.addColorStop(0, 'rgba(28,12,4,.45)')
      g.addColorStop(1, 'rgba(12,4,0,.85)')
      x.fillStyle = g
      x.fillRect(0, 0, cw, ch)
      for (let i = 0; i < 26; i++) {
        const r = u * (0.06 + 0.12 * hash(seed + i * 3.3))
        const bx = hash(seed + i * 1.7) * cw, by = hash(seed + i * 2.9) * ch
        const rg = x.createRadialGradient(bx, by, 0, bx, by, r)
        rg.addColorStop(0, 'rgba(0,0,0,.7)')
        rg.addColorStop(1, 'rgba(0,0,0,0)')
        x.fillStyle = rg
        x.fillRect(bx - r, by - r, r * 2, r * 2)
      }
      x.globalCompositeOperation = 'source-over'
      return h.over!
    }
    case 'frost': {
      // icy tint, a white frost creeping in from the top, and scratches of ice crystals
      const x = begin()
      x.globalCompositeOperation = 'source-atop'
      x.fillStyle = rgba(color, 0.42)
      x.fillRect(0, 0, cw, ch)
      const g = x.createLinearGradient(0, 0, 0, ch)
      g.addColorStop(0, 'rgba(255,255,255,.55)')
      g.addColorStop(0.45, 'rgba(255,255,255,.08)')
      g.addColorStop(1, 'rgba(255,255,255,.25)')
      x.fillStyle = g
      x.fillRect(0, 0, cw, ch)
      x.strokeStyle = 'rgba(255,255,255,.6)'
      x.lineCap = 'round'
      x.lineWidth = Math.max(1, u * 0.008)
      for (let i = 0; i < 22; i++) {
        const cx = hash(seed + i * 4.1) * cw, cy = hash(seed + i * 5.3) * ch
        const len = u * (0.05 + 0.1 * hash(seed + i * 6.7))
        const ang = hash(seed + i * 7.9) * TAU
        x.beginPath()
        for (let k = 0; k < 3; k++) {
          const a = ang + k * Math.PI / 3
          x.moveTo(cx - Math.cos(a) * len, cy - Math.sin(a) * len)
          x.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len)
        }
        x.stroke()
      }
      x.globalCompositeOperation = 'source-over'
      return h.over!
    }
    default: return null
  }
}

function haloOf(l: LookLayer, X: number, Y: number, ver: string, moving: boolean, exact: boolean, clock: number, paint: (c: CanvasRenderingContext2D) => void, o?: LookOpts): Halo {
  const part = lookKey(l)
  let h = halos.get(l.id)
  // still pictures keep their halo while only the position changes (dragging); a video's glow is
  // blurry enough to follow it at 15 fps, which halves the rebuilds (blurs) in the editor and OBS
  if (h && h.part === part && h.ver === ver && (!moving || (!exact && clock >= h.at && clock - h.at < 1 / MEDIA_FPS))) return h
  const pad = haloPad(l, o)
  const bw = l.w + pad * 2, bh = l.h + pad * 2
  const s = Math.min(1, (moving ? CAP_MEDIA : CAP_STILL) / Math.max(bw, bh))
  const cw = Math.max(1, Math.ceil(bw * s)), ch = Math.max(1, Math.ceil(bh * s))
  if (!h) {
    if (halos.size > 120) halos.clear()
    h = { part, ver, s, pad, cw, ch, sil: newCanvas(), glow: null, line: null, aura: null, over: null, tmp: newCanvas(), spots: NO_SPOTS, spotsPart: '', at: 0 }
    halos.set(l.id, h)
  }
  Object.assign(h, { part, ver, s, pad, cw, ch, at: clock })
  const info = activeFx(l)
  const seed = seedOf(l.id)

  // the picture (drawn as it is, opacity aside)
  const sil = fit(h.sil, cw, ch).getContext('2d')!
  sil.setTransform(1, 0, 0, 1, 0, 0)
  sil.clearRect(0, 0, cw, ch)
  sil.setTransform(s, 0, 0, s, (pad - X) * s, (pad - Y) * s)
  paint(sil)
  sil.setTransform(1, 0, 0, 1, 0, 0)

  // outline: the shape in the outline colour, stamped around a ring (one or two rings for thick ones)
  if (strokeOn(l)) {
    const tint = fit(h.tmp, cw, ch).getContext('2d')!
    tint.globalCompositeOperation = 'copy'
    tint.drawImage(h.sil, 0, 0)
    tint.globalCompositeOperation = 'source-in'
    tint.fillStyle = l.strokeC
    tint.fillRect(0, 0, cw, ch)
    tint.globalCompositeOperation = 'source-over'
    h.line ??= newCanvas()
    const x = fit(h.line, cw, ch).getContext('2d')!
    x.clearRect(0, 0, cw, ch)
    const r = l.strokeW * s
    for (const rr of r > 4 ? [r, r * 0.55] : [r]) {
      const n = Math.max(8, Math.min(36, Math.ceil(rr * 1.6)))
      for (let i = 0; i < n; i++) x.drawImage(h.tmp, Math.cos(i / n * TAU) * rr, Math.sin(i / n * TAU) * rr)
    }
    x.drawImage(h.tmp, 0, 0)
  } else h.line = null

  // glow: only the shadow of the shape, so the effects can fade it without touching the picture
  if (glowOn(l)) shadowOf(h.glow ??= newCanvas(), h.line ?? h.sil, l.glowC, l.glowB * s)
  else h.glow = null

  if (info?.aura) shadowOf(h.aura ??= newCanvas(), h.sil, fxColor(l, info), auraBlur(l, o) * s, moving ? 2 : 3)
  else h.aura = null
  h.over = info ? buildOver(h, l, info, seed, o) : null

  // moving media keep the edges read for this look (re-reading every frame is not worth it)
  if (info?.spots) {
    if (!moving || h.spotsPart !== part) { h.spots = spotsOf(paint, X, Y, h, o); h.spotsPart = part }
  } else { h.spots = NO_SPOTS; h.spotsPart = '' }
  return h
}

/* ---------- drawing ---------- */

/**
 * Draw a picture / frame with its glow, outline and effect. `paint` draws the picture itself at its
 * place (`solid`: at full opacity, for the cached copies); `ver` changes when the picture behind the
 * layer changes; `moving` is set for video / GIF (the halo follows the picture), `exact` for exports
 * (it follows every frame). `o`: for shapes that are not a picture (see LookOpts).
 */
export function drawWithLook(ctx: CanvasRenderingContext2D, l: LookLayer, W: number, H: number, clock: number,
  ver: string, moving: boolean, exact: boolean, paint: (c: CanvasRenderingContext2D, solid: boolean) => void, o?: LookOpts) {
  if (!hasLook(l) || l.opacity <= 0) { paint(ctx, false); return }
  const X = layerX(l, W), Y = layerY(l, H)
  const h = haloOf(l, X, Y, ver, moving, exact, clock, c => paint(c, true), o)
  const info = activeFx(l)
  const fx: ImageFx = info?.fx ?? 'none'
  const color = info ? fxColor(l, info) : '#ffffff'
  const seed = seedOf(l.id)
  const speed = Math.max(0.1, l.ifxSpeed)
  const pos = clock / speed + seed / 1000 // pictures with the same effect do not beat in lockstep
  const cycle = Math.floor(pos), p = pos - cycle
  const u = unitOf(l, o)
  const op = l.opacity
  // the effect's own opacity and density (older saves / live scenes may not have them)
  const eo = op * clamp(l.ifxOp ?? 1, 0, 1)
  const den = clamp(l.ifxDen ?? 1, 0.25, 2)
  /** a count scaled by the density (at least one) */
  const dn = (n: number) => Math.max(1, Math.round(n * den))
  const a0 = ctx.globalAlpha
  const dx = X - h.pad, dy = Y - h.pad, dw = h.cw / h.s, dh = h.ch / h.s
  const cx = X + l.w / 2, cy = Y + l.h / 2
  /** halo pixels → overlay coordinates */
  const hx = (x: number) => dx + x / h.s, hy = (y: number) => dy + y / h.s
  const sp = h.spots

  /* how the glow and the picture are shown, and how the whole thing moves */
  let glowA = 1, picA = 1, hue = -1
  let tx = 0, ty = 0, rot = 0, sx = 1, sy = 1, px = cx, py = cy
  const bump = (v: number) => (v < 0 || v > 1 ? 0 : Math.sin(Math.PI * v))
  switch (fx) {
    case 'pulse': glowA = Math.sin(Math.PI * p) ** 2; break
    case 'flicker': {
      const r = hash(Math.floor(p * 16) + cycle * 16 + seed)
      glowA = r < 0.18 * den ? 0.04 : r < 0.32 * den ? 0.45 : 1
      picA = 0.7 + 0.3 * glowA
      break
    }
    case 'rainbow': hue = Math.floor(p * 360); break
    case 'heartbeat': {
      const b = Math.max(bump(p / 0.14), 0.7 * bump((p - 0.2) / 0.14))
      sx = sy = 1 + 0.06 * den * b
      glowA = 0.45 + 0.55 * b
      break
    }
    case 'float': ty = -Math.sin(p * TAU) * u * 0.06 * den; break
    case 'shake': {
      const tick = Math.floor(clock * 30)
      const amp = u * 0.03 * den * (0.55 + 0.45 * Math.sin(p * TAU) ** 2)
      // whole-pixel moves: sub-pixel offsets would resample the picture every frame
      tx = Math.round((hash(tick * 1.1 + seed) - 0.5) * 2 * amp)
      ty = Math.round((hash(tick * 2.3 + seed) - 0.5) * 2 * amp)
      break
    }
    case 'gore': {
      // blood drip 2: the picture jolts as a splash hits it (whole pixels, so it is never resampled)
      const j = goreJolt(clock, speed, seed, u)
      tx = Math.round(j.dx * den)
      ty = Math.round(j.dy * den)
      break
    }
    case 'swing': rot = Math.sin(p * TAU) * 0.2 * Math.min(den, 1.5); py = Y; break
    case 'spin': {
      // never exactly edge-on (a zero scale would make the picture vanish for a frame)
      const c = Math.cos(p * TAU)
      sx = Math.sign(c || 1) * Math.max(0.02, Math.abs(c))
      break
    }
    case 'bounce': {
      py = Y + l.h
      ty = -(bump(p / 0.8) ** 0.8) * u * 0.28 * den
      // squash on landing
      const land = p > 0.8 ? bump((p - 0.8) / 0.2) : 0
      sx = 1 + 0.12 * Math.min(den, 1.5) * land
      sy = 1 - 0.12 * Math.min(den, 1.5) * land
      break
    }
  }

  /** soft particles (ember sprites): about `life` seconds each, born at `pts`, rising by `vy` × the picture size */
  const particles = (pts: P[], n: number, life: number, vy: number, wob: number, r0: number, r1: number, alpha: number, col: (age: number) => string, stretch = 1, add = true) => {
    n = dn(n)
    if (!pts.length || n <= 0) return
    ctx.save()
    if (add) ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < n; i++) {
      const hi = hash(i * 3.17 + seed)
      const lf = life * (0.7 + 0.6 * hi)
      const tt = clock + hi * 37
      const gen = Math.floor(tt / lf), age = tt / lf - gen
      const s = pts[Math.floor(hash(i * 7.7 + gen * 1.31 + seed) * pts.length)]
      const x = hx(s.x) + Math.sin(age * 6 + hi * 20) * u * wob * age
      const y = hy(s.y) - age * u * vy * (0.6 + 0.6 * hash(i * 2.1 + gen * 0.7))
      const r = u * (r0 + (r1 - r0) * age) * (0.7 + 0.6 * hi)
      ctx.globalAlpha = a0 * eo * alpha * (age < 0.06 ? age / 0.06 : (1 - age) ** 1.2)
      ctx.drawImage(ember(col(age)), x - r, y - r * stretch, r * 2, r * 2 * stretch)
    }
    ctx.restore()
  }
  const glints = (pts: P[], n: number, rate: number, r: number, col: string) => {
    if (!pts.length) return
    n = dn(n)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = a0 * eo
    for (let i = 0; i < n; i++) {
      const off = hash(i * 3.9 + seed)
      const v = p * rate + off
      const local = v - Math.floor(v)
      if (local > 0.3) continue
      const s = pts[Math.floor(hash(i * 13.1 + (Math.floor(v) + cycle * rate) * 3.7 + seed) * pts.length)]
      drawGlint(ctx, col, hx(s.x), hy(s.y), r * (0.6 + 0.7 * hash(i * 2.2 + seed)) * Math.sin(Math.PI * local / 0.3))
    }
    ctx.restore()
  }
  /** a cached halo bitmap over the whole halo area */
  const layer = (c: HTMLCanvasElement | null, alpha: number, mode: GlobalCompositeOperation = 'source-over', own = true) => {
    if (!c || alpha <= 0.005) return
    ctx.save()
    ctx.globalCompositeOperation = mode
    ctx.globalAlpha = a0 * (own ? eo : op) * Math.min(1, alpha)
    ctx.drawImage(c, dx, dy, dw, dh)
    ctx.restore()
  }
  /** paint something clipped to the picture on the scratch canvas, then draw it */
  const maskedPaint = (paintIt: (m: CanvasRenderingContext2D, w: number, hh: number) => void, alpha: number, mode: GlobalCompositeOperation = 'source-over') => {
    const t = fit(h.tmp, h.cw, h.ch).getContext('2d')!
    t.globalAlpha = 1
    t.globalCompositeOperation = 'copy'
    t.drawImage(h.sil, 0, 0)
    t.globalCompositeOperation = 'source-in'
    paintIt(t, h.cw, h.ch)
    t.globalCompositeOperation = 'source-over'
    layer(h.tmp, alpha, mode)
  }
  const tick14 = Math.floor(clock * 14)

  ctx.save()
  if (tx || ty) ctx.translate(tx, ty)
  if (rot || sx !== 1 || sy !== 1) {
    ctx.translate(px, py)
    if (rot) ctx.rotate(rot)
    ctx.scale(sx, sy)
    ctx.translate(-px, -py)
  }
  // the halo bitmaps are blurry and drawn scaled up: 'high' (bicubic) quality here made Chrome take a
  // slow path once a video was drawn in between (measured: a 720p video with an aura 0.7 → 41 ms per
  // frame); the picture itself still draws at high quality (drawImageLayer / drawFrameLayer set it)
  ctx.imageSmoothingQuality = 'medium'

  /* ---- behind the picture ---- */
  const fireCol = (age: number) => {
    const pal = [mix(color, '#fffbe6', 0.85), mix(color, '#ffd23f', 0.55), color, mix(color, '#8a0a00', 0.55)]
    return pal[age < 0.2 ? 0 : age < 0.45 ? 1 : age < 0.72 ? 2 : 3]
  }
  // particle budget from the picture's size on the overlay: a small icon does not need 90 flames
  // (every particle is a draw call; measured: 14 burning / smoking pictures went 3.7 → 1.9 ms per frame at 4× CPU slowdown)
  const nTop = sp.top.length ? clamp(Math.round(Math.sqrt(l.w * l.h) / 6), 12, 60) : 0
  switch (fx) {
    case 'burning': {
      layer(h.aura, 0.6 + 0.25 * Math.sin(clock * 23 + seed) * Math.sin(clock * 7.3))
      particles(sp.top, nTop, speed * 0.35, 0.55, 0.08, 0.12, 0.05, 0.8, fireCol, 1.5)
      break
    }
    case 'burned': {
      layer(h.aura, 0.25 + 0.2 * (0.5 + 0.5 * Math.sin(clock * 2.1 + seed)) * (0.8 + 0.2 * Math.sin(clock * 17)))
      particles(sp.top, 14, speed * 1.2, 0.6, 0.12, 0.07, 0.22, 0.45, () => '#5a5550', 1, false)
      break
    }
    case 'electric': layer(h.aura, hash(tick14 * 1.7 + seed) > 0.3 ? 0.75 : 0.35); break
    case 'frost': layer(h.aura, 0.55 + 0.2 * Math.sin(p * TAU)); break
    case 'toxic': layer(h.aura, 0.5 + 0.3 * Math.sin(p * TAU) ** 2); break
    case 'scan': layer(h.aura, 0.35); break
    case 'smoke': particles(sp.top, Math.round(nTop / 2), speed * 1.1, 0.65, 0.15, 0.1, 0.3, 0.55, () => color, 1, false); break
    case 'holy': {
      // rays fanning out from the centre, slowly turning
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = a0 * eo * (0.35 + 0.15 * Math.sin(p * TAU))
      const R = u * 1.05
      const g = ctx.createRadialGradient(cx, cy, u * 0.2, cx, cy, R)
      g.addColorStop(0, rgba(color, 0.9))
      g.addColorStop(1, rgba(color, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      const turn = p * TAU / 6
      for (let i = 0, n = Math.min(24, dn(12)); i < n; i++) {
        const a = turn + i / n * TAU, wd = (0.09 + 0.05 * hash(seed + i)) * Math.min(1, 12 / n)
        ctx.moveTo(cx, cy)
        ctx.lineTo(cx + Math.cos(a - wd) * R, cy + Math.sin(a - wd) * R)
        ctx.lineTo(cx + Math.cos(a + wd) * R, cy + Math.sin(a + wd) * R)
        ctx.closePath()
      }
      ctx.fill()
      ctx.restore()
      layer(h.aura, 0.75 + 0.25 * Math.sin(p * TAU))
      break
    }
    case 'shadow': {
      layer(h.aura, 0.8 + 0.2 * (hash(Math.floor(clock * 8) + seed) - 0.5))
      particles(sp.top.length ? sp.top : sp.edge, Math.round(nTop / 2), speed * 0.8, 0.55, 0.1, 0.12, 0.04, 0.85, () => mix(color, '#000000', 0.55), 1.6, false)
      break
    }
    case 'ripple': {
      for (let k = 0, n = Math.min(6, dn(3)); k < n; k++) {
        const q = (p + k / n) % 1
        const sc = 1 + 0.55 * q
        ctx.save()
        ctx.translate(cx, cy)
        ctx.scale(sc, sc)
        ctx.translate(-cx, -cy)
        layer(h.over, (1 - q) ** 1.5 * 0.55, 'lighter')
        ctx.restore()
      }
      break
    }
  }

  /* ---- glow, outline ---- */
  if (h.glow && glowA > 0.01) {
    let src = h.glow
    if (hue >= 0) {
      // rainbow: the cached glow recoloured (alpha kept), one fill on the small halo canvas
      const t = fit(h.tmp, h.cw, h.ch).getContext('2d')!
      t.globalCompositeOperation = 'copy'
      t.drawImage(h.glow, 0, 0)
      t.globalCompositeOperation = 'source-in'
      t.fillStyle = `hsl(${hue},100%,58%)`
      t.fillRect(0, 0, h.cw, h.ch)
      t.globalCompositeOperation = 'source-over'
      src = h.tmp
    }
    // glow effects (pulse, flicker, rainbow, heartbeat) are the glow: their opacity is its opacity
    layer(src, glowA * picA, 'source-over', imageFxNeedsGlow(fx) || fx === 'heartbeat')
  }
  layer(h.line, picA, 'source-over', false)

  /* ---- the picture ---- */
  const glitchBurst = fx === 'glitch' && (hash(Math.floor(clock * 12) * 1.3 + seed) < 0.28 * den || p < 0.06)
  if (glitchBurst) {
    const tick = Math.floor(clock * 12)
    const amp = u * 0.05 * Math.min(den, 1.5) * (0.5 + hash(tick * 2.7 + seed))
    for (const [c, off] of [['#ff0040', -amp], ['#00e5ff', amp]] as const) {
      ctx.save()
      ctx.translate(off, 0)
      maskedPaint((m, w, hh) => { m.fillStyle = c; m.fillRect(0, 0, w, hh) }, 0.7, 'lighter')
      ctx.restore()
    }
    // the picture cut into bands, a few shifted sideways
    const bands = 7
    ctx.save()
    ctx.globalAlpha = a0 * op
    for (let i = 0; i < bands; i++) {
      const y0 = Math.floor(i * h.ch / bands), bh = Math.ceil(h.ch / bands) + 1
      const shift = hash(i * 5.1 + tick * 0.77 + seed) < 0.3 ? (hash(i * 8.3 + tick + seed) - 0.5) * u * 0.3 : 0
      ctx.drawImage(h.sil, 0, y0, h.cw, bh, dx + shift, hy(y0), dw, bh / h.s)
    }
    ctx.restore()
  } else {
    ctx.globalAlpha = a0 * picA
    paint(ctx, false)
    ctx.globalAlpha = a0
  }

  /* ---- over the picture ---- */
  switch (fx) {
    case 'shine': {
      if (p < 0.5) maskedPaint((m, w, hh) => {
        const band = Math.max(8, Math.min(w, hh) * 0.3)
        const gx = -band * 2 + (w + band * 4) * (p / 0.5), gy = hh / 2
        const g = m.createLinearGradient(gx - band, gy + band * 0.45, gx + band, gy - band * 0.45)
        g.addColorStop(0, 'rgba(255,255,255,0)')
        g.addColorStop(0.45, 'rgba(255,255,255,.5)')
        g.addColorStop(0.5, 'rgba(255,255,255,.9)')
        g.addColorStop(0.55, 'rgba(255,255,255,.5)')
        g.addColorStop(1, 'rgba(255,255,255,0)')
        m.fillStyle = g
        m.fillRect(0, 0, w, hh)
      }, 0.85)
      glints(sp.edge, 4, 1, u * 0.12, glowOn(l) ? l.glowC : '#ffffff')
      break
    }
    case 'glitter': {
      const pts = sp.inside.length > 8 ? sp.inside : sp.edge
      glints(pts, clamp(Math.round(pts.length / 8), 8, 36), 2, u * 0.05, color)
      break
    }
    case 'prism': maskedPaint((m, w, hh) => {
      const period = Math.max(w, hh)
      const x0 = -p * period
      const g = m.createLinearGradient(x0, 0, x0 + period * 2, hh * 0.5)
      for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, `hsl(${i * 60},100%,60%)`)
      m.fillStyle = g
      m.fillRect(0, 0, w, hh)
    }, 0.85, 'color'); break
    case 'scan': maskedPaint((m, w, hh) => {
      const y = (p * 1.4 - 0.2) * hh, band = Math.max(6, hh * 0.08)
      const g = m.createLinearGradient(0, y - band, 0, y + band)
      g.addColorStop(0, rgba(color, 0))
      g.addColorStop(0.5, rgba(mix(color, '#ffffff', 0.5), 0.95))
      g.addColorStop(1, rgba(color, 0))
      m.fillStyle = g
      m.fillRect(0, 0, w, hh)
    }, 1, 'lighter'); break
    case 'burning': {
      layer(h.over, 0.45, 'lighter')
      particles(sp.top, Math.round(nTop / 4), speed * 0.35, 0.3, 0.08, 0.08, 0.03, 0.35, fireCol, 1.5)
      break
    }
    case 'burned': {
      layer(h.over, 1)
      // embers crackling along the edges, a few sparks flying up
      const pts = sp.edge
      if (pts.length) {
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        const n = dn(clamp(Math.round(nTop / 2), 8, 24))
        for (let i = 0; i < n; i++) {
          const s = pts[Math.floor(hash(i * 5.7 + seed) * pts.length)]
          const heat = 0.35 + 0.65 * Math.max(0, Math.sin(clock * (2 + 3 * hash(i + seed)) + i * 1.7)) * (hash(tick14 * 0.3 + i + seed) > 0.15 ? 1 : 0.4)
          const r = u * (0.025 + 0.03 * hash(i * 2.3 + seed))
          ctx.globalAlpha = a0 * eo * heat
          ctx.drawImage(ember(heat > 0.7 ? mix(color, '#ffd23f', 0.3) : color), hx(s.x) - r, hy(s.y) - r, r * 2, r * 2)
        }
        ctx.restore()
      }
      particles(sp.top, 10, speed * 0.6, 0.7, 0.2, 0.018, 0.008, 0.9, () => mix(color, '#ffd23f', 0.5))
      break
    }
    case 'blood': {
      layer(h.over, 0.75)
      const pts = sp.bottom
      if (!pts.length) break
      const k = dn(clamp(Math.round(l.w / (u * 0.22)), 3, 12))
      const dark = mix(color, '#000000', 0.35), shine = mix(color, '#ffffff', 0.45)
      const size = u * 0.35
      ctx.save()
      for (let i = 0; i < k; i++) {
        const at = clamp((i + 0.5 + (hash(i * 4.3 + seed) - 0.5) * 0.7) / k, 0, 0.999)
        const s = pts[Math.floor(at * pts.length)]
        const hi = hash(i * 5.3 + seed)
        const q = (p + hi) % 1
        const maxLen = size * (0.25 + 0.75 * hash(i * 9.1 + seed))
        const wd = size * (0.06 + 0.04 * hi)
        const grow = q < 0.72 ? 1 - (1 - q / 0.72) ** 2 : 1
        const fall = q < 0.72 ? 0 : (q - 0.72) / 0.28
        const len = maxLen * grow
        const x = hx(s.x), y0 = hy(s.y) - wd * 0.6
        ctx.globalAlpha = a0 * eo * (1 - fall * 0.5)
        ctx.fillStyle = dark
        ctx.beginPath()
        ctx.moveTo(x - wd * 0.6, y0)
        ctx.quadraticCurveTo(x - wd * 0.25, y0 + len * 0.5, x - wd * 0.28, y0 + len)
        ctx.lineTo(x + wd * 0.28, y0 + len)
        ctx.quadraticCurveTo(x + wd * 0.25, y0 + len * 0.5, x + wd * 0.6, y0)
        ctx.fill()
        const r = wd * (0.45 + 0.35 * grow) * (1 - fall * 0.3)
        const ddy = y0 + len + fall * fall * size * 1.6
        ctx.globalAlpha = a0 * eo * (1 - fall)
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(x, ddy, r, 0, TAU)
        ctx.fill()
        ctx.fillStyle = shine
        ctx.globalAlpha = a0 * eo * (1 - fall) * 0.5
        ctx.beginPath()
        ctx.arc(x - r * 0.35, ddy - r * 0.35, r * 0.25, 0, TAU)
        ctx.fill()
      }
      ctx.restore()
      break
    }
    case 'gore': {
      ctx.save()
      ctx.globalAlpha = a0 * eo
      drawGore(ctx, { mask: h.sil, sw: h.cw, sh: h.ch, mx: dx, my: dy, mw: dw, mh: dh, edge: sp.edge, bottom: sp.bottom, key: `i${l.id}|${h.part}|${h.ver}|${h.cw}x${h.ch}`, unit: u * 0.5, color, clock, speed, seed })
      ctx.restore()
      break
    }
    case 'splatter': {
      const pts = sp.inside.length > 4 ? sp.inside : sp.edge
      if (!pts.length) break
      ctx.save()
      for (let i = 0, n = dn(6); i < n; i++) {
        // each splat hits at its own moment of the cycle, stays, and fades out at the cycle's end
        const at = 0.05 + 0.6 * hash(i * 2.7 + cycle * 1.3 + seed)
        if (p < at) continue
        const k = Math.min(1, (p - at) / 0.06)
        const pop = 1 + 0.25 * Math.sin(Math.PI * k) * (1 - k)
        const fade = p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1
        const s = pts[Math.floor(hash(i * 9.3 + cycle * 3.1 + seed) * pts.length)]
        const r = u * (0.05 + 0.06 * hash(i * 4.4 + cycle + seed)) * k * pop
        const sd = seed + i * 31 + cycle * 7
        ctx.globalAlpha = a0 * eo * fade * 0.95
        // the 3D splatter art, turned / mirrored per splat; the 2D splat until it has loaded
        const rest = u * (0.05 + 0.06 * hash(i * 4.4 + cycle + seed)) * 6
        if (!drawSplatArt(ctx, hx(s.x), hy(s.y), rest, k * pop, color, Math.floor(hash(sd + 99) * 16))) splat3d(ctx, hx(s.x), hy(s.y), r, color, j => hash(sd + j))
      }
      ctx.restore()
      break
    }
    case 'electric': {
      if (hash(tick14 * 0.9 + seed) > 0.55) layer(h.over, 0.18, 'lighter')
      const pts = sp.edge
      if (!pts.length) break
      const size = u * 0.4
      const nb = dn(clamp(Math.round(Math.max(l.w, l.h) / (u * 0.6)), 2, 6))
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      for (let b = 0; b < nb; b++) {
        if (hash(b * 3.3 + tick14 * 0.71 + seed) < 0.3) continue
        const s = pts[Math.floor(hash(b * 1.9 + tick14 * 0.37 + seed) * pts.length)]
        const a = { x: hx(s.x), y: hy(s.y) }
        // outwards, away from the centre
        const ang = Math.atan2(a.y - cy, a.x - cx) + (hash(b * 4.1 + tick14 * 1.13 + seed) - 0.5) * 1.6
        const len = size * (0.45 + 0.8 * hash(b * 6.7 + tick14 * 0.9 + seed))
        const path = bolt(a, { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len }, tick14 * 13 + b * 101 + seed)
        ctx.beginPath()
        path.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)))
        ctx.globalAlpha = a0 * eo * 0.35
        ctx.strokeStyle = color
        ctx.lineWidth = Math.max(2, size * 0.07)
        ctx.stroke()
        ctx.globalAlpha = a0 * eo * 0.95
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = Math.max(1, size * 0.022)
        ctx.stroke()
      }
      ctx.restore()
      break
    }
    case 'frost': {
      layer(h.over, 0.9)
      glints(sp.edge, 6, 1.5, u * 0.08, color)
      break
    }
    case 'toxic': {
      layer(h.over, 0.5)
      const pts = sp.top
      if (!pts.length) break
      ctx.save()
      ctx.strokeStyle = mix(color, '#ffffff', 0.3)
      ctx.fillStyle = rgba(color, 0.25)
      ctx.lineWidth = Math.max(1, u * 0.008)
      for (let i = 0, n = dn(16); i < n; i++) {
        const hi = hash(i * 3.17 + seed)
        const lf = speed * (0.6 + 0.6 * hi)
        const tt = clock + hi * 23
        const gen = Math.floor(tt / lf), age = tt / lf - gen
        const s = pts[Math.floor(hash(i * 7.7 + gen * 1.31 + seed) * pts.length)]
        const x = hx(s.x) + Math.sin(age * 9 + hi * 20) * u * 0.03
        const y = hy(s.y) - age * u * 0.55
        const r = u * (0.015 + 0.03 * hi) * (0.6 + 0.6 * age)
        ctx.globalAlpha = a0 * eo * (age < 0.1 ? age / 0.1 : age > 0.9 ? (1 - age) / 0.1 : 1)
        ctx.beginPath()
        ctx.arc(x, y, r, 0, TAU)
        ctx.fill()
        ctx.stroke()
      }
      ctx.restore()
      break
    }
    // in front too, so the smoke visibly starts on the picture, not above it
    case 'smoke': particles(sp.top, Math.round(nTop / 3), speed * 1.1, 0.6, 0.15, 0.07, 0.22, 0.4, () => color, 1, false); break
    case 'holy': {
      layer(h.over, 0.12 + 0.06 * Math.sin(p * TAU), 'lighter')
      glints(sp.top.length ? sp.top : sp.edge, 3, 1, u * 0.1, color)
      break
    }
    case 'shadow': layer(h.over, 0.25 + 0.12 * Math.sin(p * TAU)); break
  }
  ctx.restore()
}
