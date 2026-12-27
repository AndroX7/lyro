import type { Asset, ShapeForm, ShapeLayer, ShapePaint } from '../types'
import { layerX, layerY } from './geometry'

/**
 * Drawing shape layers. Each shape is painted once into a bitmap of its own (with its glow, shadow,
 * outline and rotation) and that bitmap is what every frame draws, so moving a shape, or animating
 * it, costs one image copy however heavy its glow is. The bitmap is redrawn only when the shape's
 * look or size changes, at the resolution it is shown at, so it stays sharp when zoomed in.
 */

export const FORM_LABELS: Record<ShapeForm, string> = {
  rect: 'Rectangle', ellipse: 'Ellipse', pill: 'Pill', triangle: 'Triangle', diamond: 'Diamond',
  polygon: 'Polygon', star: 'Star', parallelogram: 'Slanted', arrow: 'Arrow', line: 'Line',
}

/** a size each form looks right at when added or switched to */
export const FORM_BOX: Partial<Record<ShapeForm, [number, number]>> = {
  ellipse: [280, 280], triangle: [300, 260], diamond: [280, 280], polygon: [300, 300], star: [300, 300], line: [520, 8], pill: [420, 96], arrow: [420, 160],
}

export const PAINTS: { id: ShapePaint; label: string }[] = [{ id: 'none', label: 'None' }, { id: 'solid', label: 'Solid' }, { id: 'linear', label: 'Linear' }, { id: 'radial', label: 'Radial' }, { id: 'image', label: 'Image' }]

/** One-click looks. */
export const SHAPE_PRESETS: { name: string; patch: Partial<ShapeLayer> }[] = [
  { name: 'Sunset', patch: { paint: 'linear', c1: '#ff7a1a', c2: '#ff3d77', angle: 35, stroke: false, glow: false, shadow: true, opacity: 1 } },
  { name: 'Neon', patch: { paint: 'none', stroke: true, strokeC: '#19e3ff', strokeW: 4, dash: false, glow: true, glowC: '#19e3ff', glowB: 22, shadow: false, opacity: 1 } },
  { name: 'Glass', patch: { paint: 'linear', c1: '#ffffff', c2: '#9fb3ff', angle: 120, opacity: 0.22, stroke: true, strokeC: '#ffffff', strokeW: 1.5, dash: false, glow: false, shadow: false } },
  { name: 'Esports', patch: { paint: 'linear', c1: '#101418', c2: '#1d2630', angle: 0, stroke: true, strokeC: '#9be8b0', strokeW: 3, dash: false, glow: false, shadow: true, opacity: 0.95 } },
  { name: 'Gold', patch: { paint: 'linear', c1: '#f9e19a', c2: '#b8860b', angle: 90, stroke: false, glow: true, glowC: '#f5c542', glowB: 18, shadow: false, opacity: 1 } },
  { name: 'Candy', patch: { paint: 'radial', c1: '#ff9bd2', c2: '#7b2cff', stroke: false, glow: false, shadow: true, opacity: 1 } },
]

type P = [number, number]

/** Trace a closed polygon with its corners rounded by up to `r` px. */
function roundedPoly(ctx: CanvasRenderingContext2D, pts: P[], r: number) {
  const n = pts.length
  if (r <= 0) {
    ctx.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < n; i++) ctx.lineTo(pts[i][0], pts[i][1])
    ctx.closePath()
    return
  }
  // start halfway along the last edge, then round every corner with arcTo
  const [ax, ay] = pts[n - 1], [bx, by] = pts[0]
  ctx.moveTo((ax + bx) / 2, (ay + by) / 2)
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n], o = pts[(i - 1 + n) % n]
    const lim = Math.min(Math.hypot(p[0] - o[0], p[1] - o[1]), Math.hypot(q[0] - p[0], q[1] - p[1])) / 2
    ctx.arcTo(p[0], p[1], q[0], q[1], Math.min(r, lim))
  }
  ctx.closePath()
}

/** The outline of a shape in a w × h box with its top-left at (0, 0). */
export function traceForm(ctx: CanvasRenderingContext2D, l: Pick<ShapeLayer, 'form' | 'radius' | 'points' | 'inner' | 'skew'>, w: number, h: number) {
  const r = Math.max(0, l.radius)
  ctx.beginPath()
  switch (l.form) {
    case 'rect': ctx.roundRect(0, 0, w, h, Math.min(r, w / 2, h / 2)); break
    case 'pill': ctx.roundRect(0, 0, w, h, Math.min(w, h) / 2); break
    case 'ellipse': ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break
    case 'triangle': roundedPoly(ctx, [[w / 2, 0], [w, h], [0, h]], r); break
    case 'diamond': roundedPoly(ctx, [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]], r); break
    case 'parallelogram': { const s = l.skew * w; roundedPoly(ctx, [[s, 0], [w, 0], [w - s, h], [0, h]], r); break }
    case 'arrow': {
      const head = Math.min(w * 0.9, Math.max(h * 0.3, w * (0.2 + l.skew * 0.6))), t = h * 0.21
      roundedPoly(ctx, [[0, h / 2 - t], [w - head, h / 2 - t], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h / 2 + t], [0, h / 2 + t]], r)
      break
    }
    case 'polygon':
    case 'star': {
      const n = Math.max(3, Math.round(l.points)), star = l.form === 'star'
      const pts: P[] = []
      for (let i = 0; i < n * (star ? 2 : 1); i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / (n * (star ? 2 : 1))
        const k = star && i % 2 ? l.inner : 1
        pts.push([w / 2 + Math.cos(a) * (w / 2) * k, h / 2 + Math.sin(a) * (h / 2) * k])
      }
      roundedPoly(ctx, pts, r)
      break
    }
    case 'line': ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); break
  }
}

function paintOf(ctx: CanvasRenderingContext2D, l: ShapeLayer, w: number, h: number): string | CanvasGradient {
  if (l.paint === 'linear') {
    const a = (l.angle * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a)
    // across the whole box in that direction
    const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2
    const g = ctx.createLinearGradient(w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half)
    g.addColorStop(0, l.c1); g.addColorStop(1, l.c2)
    return g
  }
  if (l.paint === 'radial') {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2)
    g.addColorStop(0, l.c1); g.addColorStop(1, l.c2)
    return g
  }
  return l.c1
}

/** Paint the shape itself (fill, outline) in its w × h box; `shadow` is already set by the caller. */
function body(ctx: CanvasRenderingContext2D, l: ShapeLayer, w: number, h: number, pic?: HTMLImageElement) {
  traceForm(ctx, l, w, h)
  if (l.form === 'line') {
    ctx.lineCap = l.radius > 0 ? 'round' : 'butt'
    if (l.stroke && l.strokeW > 0) { ctx.lineWidth = h + l.strokeW * 2; ctx.strokeStyle = l.strokeC; ctx.stroke() }
    if (l.dash) ctx.setLineDash([h * 2.2, h * 1.6])
    ctx.lineWidth = h
    ctx.strokeStyle = paintOf(ctx, l, w, h)
    ctx.stroke()
    ctx.setLineDash([])
    return
  }
  if (l.paint === 'image') {
    // the picture covering the shape, centred and cropped, or whole inside it ('contain'): nothing until one is picked
    if (pic?.naturalWidth) {
      const k = (l.imgFit === 'contain' ? Math.min : Math.max)(w / pic.naturalWidth, h / pic.naturalHeight)
      const iw = pic.naturalWidth * k, ih = pic.naturalHeight * k
      ctx.save()
      ctx.clip()
      ctx.drawImage(pic, (w - iw) / 2, (h - ih) / 2, iw, ih)
      ctx.restore()
    }
  } else if (l.paint !== 'none') { ctx.fillStyle = paintOf(ctx, l, w, h); ctx.fill() }
  if (l.stroke && l.strokeW > 0) {
    // the outline sits inside the shape's edge (half in, half out), like a design tool's centre stroke
    ctx.lineWidth = l.strokeW
    ctx.lineJoin = 'round'
    ctx.strokeStyle = l.strokeC
    if (l.dash) ctx.setLineDash([l.strokeW * 3, l.strokeW * 2])
    ctx.stroke()
    ctx.setLineDash([])
  }
}

interface Cached { sig: string; canvas: HTMLCanvasElement; ox: number; oy: number; res: number }
const cache = new Map<string, Cached>()

/** What the bitmap depends on: the look and size, not the position. */
const sigOf = (l: ShapeLayer, res: number, pic?: HTMLImageElement) =>
  [l.form, l.w, l.h, l.paint, l.paint === 'image' ? `${pic?.src ?? ''}:${pic?.naturalWidth ?? 0}:${l.imgFit ?? ''}` : '', l.c1, l.c2, l.angle, l.radius, l.stroke, l.strokeC, l.strokeW, l.dash, l.glow, l.glowC, l.glowB, l.shadow, l.rotation, l.points, l.inner, l.skew, res].join('|')

function render(l: ShapeLayer, res: number, pic?: HTMLImageElement): Cached {
  const w = l.w, h = l.h
  const extra = (l.stroke ? l.strokeW : 0) + (l.glow ? l.glowB * 1.6 : 0) + (l.shadow ? Math.max(12, Math.min(w, h) * 0.08) * 2.2 : 0) + 3
  // the rotated box's bounds
  const a = (l.rotation * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a))
  const bw = w * c + h * s, bh = w * s + h * c
  const ox = (bw - w) / 2 + extra, oy = (bh - h) / 2 + extra
  const cw = Math.ceil((bw + extra * 2) * res), ch = Math.ceil((bh + extra * 2) * res)
  const canvas = cache.get(l.id)?.canvas ?? document.createElement('canvas')
  canvas.width = Math.max(1, Math.min(8192, cw))
  canvas.height = Math.max(1, Math.min(8192, ch))
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(res, 0, 0, res, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.translate(ox + w / 2, oy + h / 2)
  ctx.rotate(a)
  ctx.translate(-w / 2, -h / 2)
  // glow: twice for a stronger halo; shadow: soft and a little down
  if (l.glow && l.glowB > 0) {
    ctx.save()
    ctx.shadowColor = l.glowC
    ctx.shadowBlur = l.glowB * res
    body(ctx, l, w, h, pic)
    body(ctx, l, w, h, pic)
    ctx.restore()
  }
  if (l.shadow) {
    const d = Math.max(12, Math.min(w, h) * 0.08)
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,.55)'
    ctx.shadowBlur = d * 1.6 * res
    ctx.shadowOffsetY = d * 0.45 * res
    body(ctx, l, w, h, pic)
    ctx.restore()
  }
  if (!l.glow && !l.shadow) body(ctx, l, w, h, pic)
  else { ctx.save(); body(ctx, l, w, h, pic); ctx.restore() }
  return { sig: sigOf(l, res, pic), canvas, ox, oy, res }
}

/** Draw a shape layer at its place on the overlay. */
export function drawShapeLayer(ctx: CanvasRenderingContext2D, l: ShapeLayer, W: number, H: number, assets?: Record<string, Asset>) {
  if (l.opacity <= 0 || l.w < 1 || l.h < 1) return
  // the resolution it is shown at (editor zoom, exports), in steps so a zoom animation doesn't redraw it every frame
  const t = ctx.getTransform()
  const res = Math.min(4, Math.max(0.25, Math.ceil(Math.hypot(t.a, t.b) * 4) / 4))
  // an image fill uses the picture's still (its first frame for a video / GIF): the bitmap stays cached
  const pic = l.paint === 'image' && l.img ? assets?.[l.img]?.img : undefined
  let e = cache.get(l.id)
  if (!e || e.sig !== sigOf(l, res, pic)) {
    e = render(l, res, pic)
    cache.delete(l.id)
    if (cache.size >= 400) cache.delete(cache.keys().next().value!)
    cache.set(l.id, e)
  }
  ctx.save()
  ctx.globalAlpha *= l.opacity
  ctx.drawImage(e.canvas, layerX(l, W) - e.ox, layerY(l, H) - e.oy, e.canvas.width / e.res, e.canvas.height / e.res)
  ctx.restore()
}
