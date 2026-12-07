import type { Asset, Doc, FrameLayer, FrameShape, ImageLayer, TextLayer } from '../types'
import { layerHeight, layerLines, layerX, layerY } from './geometry'
import { applyKey } from './chroma'
import { animState } from './anim'

/**
 * The single renderer used by BOTH the editor canvas and the exported image,
 * so what you see while editing is exactly what you get.
 */

type Ctx = CanvasRenderingContext2D & { letterSpacing?: string }

const nativeLetterSpacing =
  typeof CanvasRenderingContext2D !== 'undefined' && 'letterSpacing' in CanvasRenderingContext2D.prototype

export const fontSpec = (l: Pick<TextLayer, 'weight' | 'size' | 'font'>) => `${l.weight} ${l.size}px "${l.font}"`

function paintLine(ctx: Ctx, mode: 'fill' | 'stroke', text: string, x: number, y: number, l: TextLayer) {
  if (nativeLetterSpacing || !l.track) {
    if (mode === 'fill') ctx.fillText(text, x, y)
    else ctx.strokeText(text, x, y)
    return
  }
  // Fallback for engines without ctx.letterSpacing: place glyphs manually.
  const chars = [...text]
  const widths = chars.map(c => ctx.measureText(c).width)
  const total = widths.reduce((a, b) => a + b, 0) + l.track * chars.length
  let cx = l.align === 'left' ? x : l.align === 'right' ? x - total : x - total / 2
  const prev = ctx.textAlign
  ctx.textAlign = 'left'
  chars.forEach((c, i) => {
    if (mode === 'fill') ctx.fillText(c, cx, y)
    else ctx.strokeText(c, cx, y)
    cx += widths[i] + l.track
  })
  ctx.textAlign = prev
}

/** `chars`: 0..1 share of the characters to show (typewriter); the layout stays that of the full text. */
export function drawTextLayer(ctx: Ctx, l: TextLayer, W: number, H: number, chars = 1) {
  const X = layerX(l, W), Y = layerY(l, H), h = layerHeight(l), lineH = l.size * l.lh
  ctx.save()
  ctx.font = fontSpec(l)
  if (nativeLetterSpacing) ctx.letterSpacing = `${l.track}px`
  ctx.textAlign = l.align
  ctx.textBaseline = 'middle'
  const ax = l.align === 'left' ? X : l.align === 'right' ? X + l.w : X + l.w / 2

  let fill: string | CanvasGradient = l.c1
  if (l.fill === 'gradient') {
    const g = ctx.createLinearGradient(0, Y, 0, Y + Math.max(1, h))
    g.addColorStop(0, l.c1)
    g.addColorStop(1, l.c2)
    fill = g
  }

  let budget = chars >= 1 ? Infinity : Math.round(l.text.replace(/\n/g, '').length * chars)
  layerLines(l).forEach((full, i) => {
    const t = budget >= full.length ? full : full.slice(0, Math.max(0, budget))
    budget -= full.length
    if (!t) return
    const ty = Y + lineH * (i + 0.5)
    if (l.glow && l.glowB > 0) {
      ctx.save()
      ctx.shadowColor = l.glowC
      ctx.shadowBlur = l.glowB
      ctx.fillStyle = fill
      paintLine(ctx, 'fill', t, ax, ty, l)
      paintLine(ctx, 'fill', t, ax, ty, l)
      ctx.restore()
    }
    if (l.stroke && l.strokeW > 0) {
      ctx.lineJoin = 'round'
      ctx.miterLimit = 2
      ctx.lineWidth = l.strokeW * 2
      ctx.strokeStyle = l.strokeC
      paintLine(ctx, 'stroke', t, ax, ty, l)
    }
    ctx.fillStyle = fill
    paintLine(ctx, 'fill', t, ax, ty, l)
  })
  ctx.restore()
}

export function drawImageLayer(ctx: CanvasRenderingContext2D, l: ImageLayer, W: number, H: number, asset: Asset | undefined) {
  if (!asset || l.opacity <= 0) return
  ctx.save()
  ctx.globalAlpha *= l.opacity
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(l.key ? applyKey(asset.img, l.key) : asset.img, layerX(l, W), layerY(l, H), l.w, l.h)
  ctx.restore()
}

/** Trace a frame shape filling the box (x, y, w, h). */
export function traceShape(ctx: CanvasRenderingContext2D, shape: FrameShape, x: number, y: number, w: number, h: number, radius: number) {
  ctx.beginPath()
  if (shape === 'circle') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
  else if (shape === 'rounded') ctx.roundRect(x, y, w, h, Math.max(0, Math.min(radius, w / 2, h / 2)))
  else if (shape === 'rect') ctx.rect(x, y, w, h)
  else {
    const pts = shape === 'hexagon'
      ? [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]
      : [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * w, y + py * h) : ctx.moveTo(x + px * w, y + py * h)))
    ctx.closePath()
  }
}

/** Where the frame's image lands: scaled to cover the frame × zoom, shifted by pan. */
export function frameImageRect(l: FrameLayer, x: number, y: number, iw: number, ih: number) {
  const k = Math.max(l.w / iw, l.h / ih) * l.zoom
  const dw = iw * k, dh = ih * k
  return { x: x + (l.w - dw) * (1 - l.panX) / 2, y: y + (l.h - dh) * (1 - l.panY) / 2, w: dw, h: dh }
}

export function drawFrameLayer(ctx: CanvasRenderingContext2D, l: FrameLayer, W: number, H: number, asset: Asset | undefined, placeholder: boolean) {
  if (l.opacity <= 0) return
  const X = layerX(l, W), Y = layerY(l, H)
  ctx.save()
  ctx.globalAlpha *= l.opacity
  traceShape(ctx, l.shape, X, Y, l.w, l.h, l.radius)
  ctx.clip()
  if (asset) {
    const r = frameImageRect(l, X, Y, asset.img.naturalWidth, asset.img.naturalHeight)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(l.key ? applyKey(asset.img, l.key) : asset.img, r.x, r.y, r.w, r.h)
  } else if (placeholder) {
    ctx.fillStyle = 'rgba(150,156,168,.35)'
    ctx.fill()
  }
  if (l.border && l.borderW > 0) {
    // stroke is centred on the outline, the clip keeps the inner half: the border stays inside the frame
    ctx.lineWidth = l.borderW * 2
    ctx.strokeStyle = l.borderC
    ctx.stroke()
  }
  ctx.restore()
}

export interface SceneOptions {
  /** layer to leave out (e.g. while it is being edited inline) */
  skipId?: string | null
  /** solid colour painted under everything (for formats without alpha) */
  matte?: string
  /** editor only: show empty frames as a grey shape */
  placeholders?: boolean
  /** animation time in seconds; undefined = every layer in its finished, still state */
  t?: number
}

export function drawScene(
  ctx: CanvasRenderingContext2D, doc: Doc, bg: CanvasImageSource | null,
  assets: Record<string, Asset>, opts: SceneOptions = {},
) {
  const { width: W, height: H } = doc
  ctx.clearRect(0, 0, W, H)
  if (opts.matte) {
    ctx.fillStyle = opts.matte
    ctx.fillRect(0, 0, W, H)
  }
  if (bg) ctx.drawImage(doc.bgKey ? applyKey(bg, doc.bgKey) : bg, 0, 0, W, H)
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i]
    if (!l.visible || l.id === opts.skipId) continue
    const a = animState(l, opts.t, W, H)
    if (a && (a.alpha <= 0 || a.reveal <= 0 || a.chars <= 0)) continue
    if (a) {
      ctx.save()
      ctx.globalAlpha = a.alpha
      ctx.translate(a.dx, a.dy)
      const X = layerX(l, W), Y = layerY(l, H), h = layerHeight(l)
      if (a.scale !== 1) {
        ctx.translate(X + l.w / 2, Y + h / 2)
        ctx.scale(a.scale, a.scale)
        ctx.translate(-(X + l.w / 2), -(Y + h / 2))
      }
      if (a.reveal < 1) {
        // reveal from the left; the margin keeps glow / outline / border inside the clip
        const pad = 60
        ctx.beginPath()
        ctx.rect(X - pad, Y - pad, (l.w + pad * 2) * a.reveal, h + pad * 2)
        ctx.clip()
      }
    }
    if (l.kind === 'image') drawImageLayer(ctx, l, W, H, assets[l.assetId])
    else if (l.kind === 'frame') drawFrameLayer(ctx, l, W, H, assets[l.assetId], !!opts.placeholders)
    else drawTextLayer(ctx, l, W, H, a?.chars ?? 1)
    if (a) ctx.restore()
  }
}
