import type { Asset, Doc, ImageLayer, TextLayer } from '../types'
import { layerHeight, layerLines, layerX, layerY } from './geometry'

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

export function drawTextLayer(ctx: Ctx, l: TextLayer, W: number, H: number) {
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

  layerLines(l).forEach((t, i) => {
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
  ctx.globalAlpha = l.opacity
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(asset.img, layerX(l, W), layerY(l, H), l.w, l.h)
  ctx.restore()
}

export interface SceneOptions {
  /** layer to leave out (e.g. while it is being edited inline) */
  skipId?: string | null
  /** solid colour painted under everything (for formats without alpha) */
  matte?: string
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
  if (bg) ctx.drawImage(bg, 0, 0, W, H)
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i]
    if (!l.visible || l.id === opts.skipId) continue
    if (l.kind === 'image') drawImageLayer(ctx, l, W, H, assets[l.assetId])
    else drawTextLayer(ctx, l, W, H)
  }
}
