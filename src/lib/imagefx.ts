import type { Doc, FrameLayer, ImageFx, ImageLayer, Layer } from '../types'
import { layerX, layerY } from './geometry'
import { drawGlint } from './textfx'

/**
 * Glow and outline around pictures and frames, plus looping effects on them (glow pulse, neon
 * flicker, diamond shine, rainbow glow, heartbeat). The glow / outline follow the picture's own
 * shape: a PNG logo glows around its letters, not around its box.
 *
 * Performance rules (same spirit as the text effects):
 *  - the outline (the shape stamped in a ring) and the glow (shadowBlur) are drawn ONCE into
 *    bitmaps ("halo") and only copied on later frames; moving the layer does not rebuild them
 *    (they are positioned, not keyed, by x / y), so dragging costs two extra drawImage calls
 *  - halos are built at a capped resolution (a glow is blurry anyway): big pictures stay cheap
 *  - the effects only change how the cached bitmaps are copied (alpha, scale, a tint or a glint
 *    sweep on a small canvas): no blur per frame
 *  - video / GIF: the shape changes every frame, so the halo is rebuilt per frame, at a lower cap
 *  - everything is a pure function of the clock, so exports and OBS match the editor
 */

export type LookLayer = ImageLayer | FrameLayer

export interface ImageFxInfo { fx: ImageFx; label: string; hint: string }

export const IMAGE_FX: ImageFxInfo[] = [
  { fx: 'none', label: 'None', hint: '' },
  { fx: 'pulse', label: 'Glow pulse', hint: 'The glow swells up, then fades out.' },
  { fx: 'flicker', label: 'Neon flicker', hint: 'Stutters off and on like a neon sign.' },
  { fx: 'shine', label: 'Diamond shine', hint: 'A glint sweeps across the picture and sparkles twinkle on it.' },
  { fx: 'rainbow', label: 'Rainbow glow', hint: 'The glow cycles through every colour.' },
  { fx: 'heartbeat', label: 'Heartbeat', hint: 'Beats twice, glow included, then rests.' },
]

export const IMAGE_FX_IDS = IMAGE_FX.map(x => x.fx)
export const imageFxInfo = (fx: ImageFx) => IMAGE_FX.find(x => x.fx === fx) ?? IMAGE_FX[0]

/** these animate the glow itself, so they need it on */
export const imageFxNeedsGlow = (fx: ImageFx) => fx === 'pulse' || fx === 'flicker' || fx === 'rainbow'

const glowOn = (l: LookLayer) => !!l.glow && l.glowB > 0
const strokeOn = (l: LookLayer) => !!l.stroke && l.strokeW > 0

export const hasImageFx = (l: Layer): l is LookLayer =>
  // `!!l.ifx`: layers from older saves / live scenes may not have the field
  l.kind !== 'text' && l.visible && !!l.ifx && l.ifx !== 'none' && (!imageFxNeedsGlow(l.ifx) || glowOn(l))

/** anything to draw besides the picture itself */
export const hasLook = (l: Layer): l is LookLayer => l.kind !== 'text' && (glowOn(l) || strokeOn(l) || hasImageFx(l))

export const docHasImageFx = (doc: Doc) => doc.layers.some(hasImageFx)

/** One full cycle of the slowest effect (0 if none). */
export const imageFxLength = (doc: Doc) => doc.layers.reduce((m, l) => (hasImageFx(l) ? Math.max(m, l.ifxSpeed) : m), 0)

/** how far the glow / outline (and a heartbeat) reach outside the layer's box */
export const lookPad = (l: LookLayer) =>
  Math.ceil((glowOn(l) ? l.glowB * 2 : 0) + (strokeOn(l) ? l.strokeW : 0)) + 2
  + (hasImageFx(l) && l.ifx === 'heartbeat' ? Math.ceil(Math.max(l.w, l.h) * 0.04) : 0)

/* ---------- the cached halo ---------- */

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const seedOf = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0) % 1000 }
const newCanvas = () => document.createElement('canvas')
const fit = (c: HTMLCanvasElement, w: number, h: number) => {
  if (c.width !== w) c.width = w
  if (c.height !== h) c.height = h
  return c
}

/** halos are built at most this many px on their longest side (pictures / moving media) */
const CAP_STILL = 1280
const CAP_MEDIA = 560

interface Halo {
  /** the look it was built for (`lookKey`) and the picture's version */
  part: string
  ver: string
  s: number
  pad: number
  cw: number
  ch: number
  /** the picture's shape at halo resolution (alpha mask) */
  sil: HTMLCanvasElement
  glow: HTMLCanvasElement | null
  line: HTMLCanvasElement | null
  /** scratch for tints / masked sweeps */
  tmp: HTMLCanvasElement
  /** spots on the picture for shine glints, in halo pixels */
  spots: { x: number; y: number }[]
}

const halos = new Map<string, Halo>()

/** everything that changes the halo, but not where it sits (kept per immutable layer object) */
const lookKeys = new WeakMap<LookLayer, string>()
function lookKey(l: LookLayer) {
  let k = lookKeys.get(l)
  if (k != null) return k
  const key = l.key ? `${l.key.color}/${l.key.similarity}/${l.key.smoothness}/${l.key.spill}` : ''
  const frame = l.kind === 'frame' ? `${l.shape}/${l.radius}/${l.zoom}/${l.panX}/${l.panY}/${l.border ? `${l.borderC}/${l.borderW}` : ''}` : ''
  k = `${l.assetId}|${l.w}|${l.h}|${frame}|${key}|${glowOn(l) ? `${l.glowC}/${l.glowB}` : ''}|${strokeOn(l) ? `${l.strokeC}/${l.strokeW}` : ''}|${hasImageFx(l) ? l.ifx : ''}`
  lookKeys.set(l, k)
  return k
}

let probe: HTMLCanvasElement | null = null
/** points inside the picture (for glints), from a tiny copy: read back once per halo build */
function spotsOf(sil: HTMLCanvasElement) {
  probe ??= Object.assign(newCanvas(), { width: 32, height: 32 })
  const x = probe.getContext('2d', { willReadFrequently: true })!
  x.clearRect(0, 0, 32, 32)
  x.drawImage(sil, 0, 0, 32, 32)
  const d = x.getImageData(0, 0, 32, 32).data
  const out: { x: number; y: number }[] = []
  for (let j = 1; j < 31; j++) for (let i = 1; i < 31; i++) {
    // on the picture, near its edge (glints look best on rims and corners)
    if (d[(j * 32 + i) * 4 + 3] > 200 && (d[(j * 32 + i - 1) * 4 + 3] < 200 || d[((j - 1) * 32 + i) * 4 + 3] < 200 || d[(j * 32 + i + 1) * 4 + 3] < 200)) {
      out.push({ x: (i + 0.5) / 32 * sil.width, y: (j + 0.5) / 32 * sil.height })
    }
  }
  return out
}

function haloOf(l: LookLayer, X: number, Y: number, ver: string, moving: boolean, paint: (c: CanvasRenderingContext2D) => void): Halo {
  const part = lookKey(l)
  let h = halos.get(l.id)
  // still pictures keep their halo while only the position changes (dragging)
  if (h && !moving && h.part === part && h.ver === ver) return h
  const pad = lookPad(l)
  const bw = l.w + pad * 2, bh = l.h + pad * 2
  const s = Math.min(1, (moving ? CAP_MEDIA : CAP_STILL) / Math.max(bw, bh))
  const cw = Math.max(1, Math.ceil(bw * s)), ch = Math.max(1, Math.ceil(bh * s))
  if (!h) {
    if (halos.size > 120) halos.clear()
    h = { part, ver, s, pad, cw, ch, sil: newCanvas(), glow: null, line: null, tmp: newCanvas(), spots: [] }
    halos.set(l.id, h)
  }
  Object.assign(h, { part, ver, s, pad, cw, ch })

  // the picture's shape (drawn as it is, opacity aside)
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
      for (let i = 0; i < n; i++) x.drawImage(h.tmp, Math.cos(i / n * Math.PI * 2) * rr, Math.sin(i / n * Math.PI * 2) * rr)
    }
    x.drawImage(h.tmp, 0, 0)
  } else h.line = null

  // glow: only the shadow of the shape (drawn off-canvas, its shadow shifted back in), so the
  // effects can fade it without touching the picture
  if (glowOn(l)) {
    h.glow ??= newCanvas()
    const x = fit(h.glow, cw, ch).getContext('2d')!
    x.clearRect(0, 0, cw, ch)
    x.save()
    const off = cw + ch + 64
    x.shadowColor = l.glowC
    x.shadowBlur = l.glowB * s
    x.shadowOffsetX = off
    x.drawImage(h.line ?? h.sil, -off, 0)
    x.drawImage(h.line ?? h.sil, -off, 0)
    x.restore()
  } else h.glow = null

  h.spots = !moving && hasImageFx(l) && l.ifx === 'shine' ? spotsOf(h.sil) : []
  return h
}

/* ---------- drawing ---------- */

/**
 * Draw a picture / frame with its glow, outline and effect. `paint` draws the picture itself at its
 * place (with its opacity); `ver` changes when the picture behind the layer changes; `moving` is
 * set for video / GIF (the halo follows every frame).
 */
export function drawWithLook(ctx: CanvasRenderingContext2D, l: LookLayer, W: number, H: number, clock: number,
  ver: string, moving: boolean, paint: (c: CanvasRenderingContext2D, solid: boolean) => void) {
  if (!hasLook(l) || l.opacity <= 0) { paint(ctx, false); return }
  const X = layerX(l, W), Y = layerY(l, H)
  const h = haloOf(l, X, Y, ver, moving, c => paint(c, true))
  const fx = hasImageFx(l) ? l.ifx : 'none'
  const seed = seedOf(l.id)
  const pos = clock / Math.max(0.1, l.ifxSpeed) + seed / 1000
  const cycle = Math.floor(pos), p = pos - cycle

  let glowA = 1, picA = 1, scale = 1, hue = -1
  if (fx === 'pulse') glowA = Math.sin(Math.PI * p) ** 2
  else if (fx === 'flicker') {
    const r = hash(Math.floor(p * 16) + cycle * 16 + seed)
    glowA = r < 0.18 ? 0.04 : r < 0.32 ? 0.45 : 1
    picA = 0.7 + 0.3 * glowA
  } else if (fx === 'rainbow') hue = Math.floor(p * 360)
  else if (fx === 'heartbeat') {
    const bump = (u: number) => (u < 0 || u > 1 ? 0 : Math.sin(Math.PI * u))
    const b = Math.max(bump(p / 0.14), 0.7 * bump((p - 0.2) / 0.14))
    scale = 1 + 0.06 * b
    glowA = 0.45 + 0.55 * b
  }

  const a0 = ctx.globalAlpha
  const dx = X - h.pad, dy = Y - h.pad, dw = h.cw / h.s, dh = h.ch / h.s
  ctx.save()
  if (scale !== 1) {
    ctx.translate(X + l.w / 2, Y + l.h / 2)
    ctx.scale(scale, scale)
    ctx.translate(-(X + l.w / 2), -(Y + l.h / 2))
  }
  ctx.imageSmoothingQuality = 'high'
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
    ctx.globalAlpha = a0 * l.opacity * glowA * picA
    ctx.drawImage(src, dx, dy, dw, dh)
  }
  if (h.line) {
    ctx.globalAlpha = a0 * l.opacity * picA
    ctx.drawImage(h.line, dx, dy, dw, dh)
  }
  ctx.globalAlpha = a0 * picA
  paint(ctx, false)

  if (fx === 'shine') {
    if (p < 0.5) {
      // a white band sweeping across, clipped to the picture's shape
      const t = fit(h.tmp, h.cw, h.ch).getContext('2d')!
      const band = Math.max(8, Math.min(h.cw, h.ch) * 0.3)
      const gx = -band * 2 + (h.cw + band * 4) * (p / 0.5), gy = h.ch / 2
      t.globalCompositeOperation = 'copy'
      t.drawImage(h.sil, 0, 0)
      t.globalCompositeOperation = 'source-in'
      const g = t.createLinearGradient(gx - band, gy + band * 0.45, gx + band, gy - band * 0.45)
      g.addColorStop(0, 'rgba(255,255,255,0)')
      g.addColorStop(0.45, 'rgba(255,255,255,.5)')
      g.addColorStop(0.5, 'rgba(255,255,255,.9)')
      g.addColorStop(0.55, 'rgba(255,255,255,.5)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      t.fillStyle = g
      t.fillRect(0, 0, h.cw, h.ch)
      t.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = a0 * l.opacity * 0.85
      ctx.drawImage(h.tmp, dx, dy, dw, dh)
    }
    if (h.spots.length) {
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = a0 * l.opacity
      const r = Math.min(l.w, l.h) * 0.12
      for (let i = 0; i < 4; i++) {
        const off = hash(i * 7.3 + seed)
        const local = (p + off) % 1
        if (local > 0.32) continue
        const cyc = cycle + (p + off >= 1 ? 1 : 0)
        const sp = h.spots[Math.floor(hash(i * 13.1 + cyc * 3.7 + seed) * h.spots.length)]
        drawGlint(ctx, glowOn(l) ? l.glowC : '#ffffff', dx + sp.x / h.s, dy + sp.y / h.s, r * Math.sin(Math.PI * local / 0.32))
      }
    }
  }
  ctx.restore()
}
