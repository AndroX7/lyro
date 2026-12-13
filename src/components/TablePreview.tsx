import { useEffect, useRef } from 'react'
import type { TableLayer } from '../types'
import { ensureFonts } from '../lib/fonts'
import { drawTableLayer, tableHeightFor } from '../lib/tableDraw'

/**
 * A table drawn by the real renderer at `width` px (template thumbnails, the generate dialog).
 * `live` keeps redrawing, so the shine and a rolling list move as they will on stream.
 */
export function TablePreview({ layer, width, live = false, className }: { layer: TableLayer; width: number; live?: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    // a template thumbnail shows the look at its own size: the table's stretch doesn't apply
    const plain: TableLayer = { ...layer, unit: undefined, rowH: undefined }
    const l: TableLayer = { ...plain, id: `${layer.id}|preview|${layer.theme}|${width}`, x: 0, y: 0, w: width, h: tableHeightFor(plain, width), flash: false }
    c.width = Math.round(width * dpr)
    c.height = Math.round(l.h * dpr)
    c.style.width = width + 'px'
    c.style.height = l.h + 'px'
    const ctx = c.getContext('2d')
    if (!ctx) return
    let raf = 0, alive = true
    const draw = () => {
      if (!alive) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, l.h)
      drawTableLayer(ctx, l, width, l.h, { instant: true })
      if (live) raf = requestAnimationFrame(draw)
    }
    void ensureFonts([l]).then(draw)
    return () => { alive = false; cancelAnimationFrame(raf) }
  }, [layer, width, live])
  return <canvas ref={ref} className={className} />
}
