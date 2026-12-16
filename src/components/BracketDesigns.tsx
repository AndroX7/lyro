import { useEffect, useRef } from 'react'
import type { BracketDesign } from '../types'
import { sampleBracket } from '../lib/bracketActions'
import { drawBracketLayer, layoutOf } from '../lib/bracketDraw'
import { ensureFonts } from '../lib/fonts'

const BRACKET_DESIGNS: { id: BracketDesign; name: string; note: string }[] = [
  { id: 'esports', name: 'Esports', note: 'Logos, big names, score boxes' },
  { id: 'broadcast', name: 'Broadcast', note: 'Title banner, cyan edges, note strip' },
  { id: 'neon', name: 'Neon', note: 'Blue → magenta chevron plates' },
  { id: 'classic', name: 'Classic', note: 'Compact two-row cards' },
]

/**
 * A real thumbnail of a design: a little 4-player bracket drawn once by the same renderer the canvas and
 * OBS use (its fonts loaded first), so what you pick is what you get.
 */
function DesignThumb({ design }: { design: BracketDesign }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let alive = true
    const l = sampleBracket(design)
    void ensureFonts([l]).catch(() => {}).then(() => {
      const c = ref.current
      if (!alive || !c) return
      const lay = layoutOf(l)
      const dpr = Math.min(2, devicePixelRatio || 1)
      const W = c.clientWidth || 200, H = c.clientHeight || 90
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr)
      const g = c.getContext('2d')
      if (!g) return
      g.scale(dpr, dpr)
      // fitted into the thumbnail, a little margin around it
      const k = Math.min((W - 12) / lay.w, (H - 12) / lay.h)
      drawBracketLayer(g, { ...l, x: (W - lay.w * k) / 2, y: (H - lay.h * k) / 2, w: lay.w * k, h: lay.h * k }, W, H, {}, true)
    })
    return () => { alive = false }
  }, [design])
  return <canvas ref={ref} className="bkd-thumb" aria-hidden="true" />
}

/** The bracket designs as picture cards (the Create bracket dialog and the inspector's Style tab). */
export function BracketDesignPicker({ value, onPick, compact = false }: { value: BracketDesign; onPick: (d: BracketDesign) => void; compact?: boolean }) {
  return (
    <div className={'bkd-grid' + (compact ? ' compact' : '')} role="radiogroup" aria-label="Design">
      {BRACKET_DESIGNS.map(d => (
        <button key={d.id} role="radio" aria-checked={value === d.id} className={'bkd-card' + (value === d.id ? ' on' : '')} onClick={() => onPick(d.id)} title={d.note}>
          <DesignThumb design={d.id} />
          <b>{d.name}</b>
          {!compact && <span>{d.note}</span>}
        </button>
      ))}
    </div>
  )
}
