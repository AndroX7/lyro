import type { Doc, Layer, TextLayer } from '../types'

export const layerLines = (l: TextLayer) => l.text.split('\n')
export const layerHeight = (l: Layer) => (l.kind === 'image' ? l.h : Math.round(layerLines(l).length * l.size * l.lh))
export const layerX = (l: Layer, W: number) => l.x ?? Math.round((W - l.w) / 2)
export const layerY = (l: Layer, H: number) => l.y ?? Math.round((H - layerHeight(l)) / 2)
export const isAuto = (l: Layer) => l.x == null || l.y == null

export interface SnapResult { x: number; y: number; gx: number | null; gy: number | null }

/** Snap a moving layer to canvas edges/centre and to other visible layers. */
export function snapMove(l: Layer, nx: number, ny: number, doc: Doc, threshold: number): SnapResult {
  const { width: W, height: H } = doc
  const h = layerHeight(l)
  const xs = [0, W / 2, W]
  const ys = [0, H / 2, H]
  for (const o of doc.layers) {
    if (o.id === l.id || !o.visible) continue
    const ox = layerX(o, W), oy = layerY(o, H), oh = layerHeight(o)
    xs.push(ox, ox + o.w / 2, ox + o.w)
    ys.push(oy, oy + oh / 2, oy + oh)
  }
  let gx: number | null = null, gy: number | null = null
  let best = threshold
  for (const off of [0, l.w / 2, l.w]) for (const t of xs) {
    const d = Math.abs(nx + off - t)
    if (d < best) { best = d; gx = t; nx = t - off }
  }
  best = threshold
  for (const off of [0, h / 2, h]) for (const t of ys) {
    const d = Math.abs(ny + off - t)
    if (d < best) { best = d; gy = t; ny = t - off }
  }
  return { x: Math.round(nx), y: Math.round(ny), gx, gy }
}
