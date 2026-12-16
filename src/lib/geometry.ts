import type { Doc, Layer, TextLayer } from '../types'

export const layerLines = (l: TextLayer) => l.text.split('\n')
export const layerHeight = (l: Layer) => (l.kind === 'text' ? Math.round(layerLines(l).length * l.size * l.lh) : l.h)
export const layerX = (l: Layer, W: number) => l.x ?? Math.round((W - l.w) / 2)
export const layerY = (l: Layer, H: number) => l.y ?? Math.round((H - layerHeight(l)) / 2)
export const isAuto = (l: Layer) => l.x == null || l.y == null

export interface Rect { x: number; y: number; w: number; h: number }

export const layerRect = (l: Layer, W: number, H: number): Rect => ({ x: layerX(l, W), y: layerY(l, H), w: l.w, h: layerHeight(l) })

/** Bounding box around several layers. */
export function boundsOf(layers: Layer[], W: number, H: number): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const l of layers) {
    const r = layerRect(l, W, H)
    x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y)
    x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h)
  }
  return layers.length ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 }
}

export interface SnapResult { x: number; y: number; gx: number | null; gy: number | null }

/** Snap a moving box to canvas edges/centre and to the other visible layers (`exclude` = the ones moving). */
export function snapMove(r: Rect, exclude: Set<string>, doc: Doc, threshold: number): SnapResult {
  const { width: W, height: H } = doc
  let nx = r.x, ny = r.y
  const xs = [0, W / 2, W]
  const ys = [0, H / 2, H]
  for (const o of doc.layers) {
    if (exclude.has(o.id) || !o.visible) continue
    const ox = layerX(o, W), oy = layerY(o, H), oh = layerHeight(o)
    xs.push(ox, ox + o.w / 2, ox + o.w)
    ys.push(oy, oy + oh / 2, oy + oh)
  }
  let gx: number | null = null, gy: number | null = null
  let best = threshold
  for (const off of [0, r.w / 2, r.w]) for (const t of xs) {
    const d = Math.abs(r.x + off - t)
    if (d < best) { best = d; gx = t; nx = t - off }
  }
  best = threshold
  for (const off of [0, r.h / 2, r.h]) for (const t of ys) {
    const d = Math.abs(r.y + off - t)
    if (d < best) { best = d; gy = t; ny = t - off }
  }
  return { x: Math.round(nx), y: Math.round(ny), gx, gy }
}

/** a picture's / frame's turn in degrees (0 for every other layer, and for layers saved before rotation) */
export const rotationOf = (l: Layer) => (l.kind === 'image' || l.kind === 'frame' ? (l.rotation ?? 0) % 360 : 0)
