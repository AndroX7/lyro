import { useMemo, useState } from 'react'
import { useStore } from '../store'
import type { TableLayer, TableTheme } from '../types'
import { CONTENTS, MAX_COLUMNS, THEMES, shapedContent, themeStyle } from '../lib/table'
import { newTableLayer } from '../lib/layers'
import { createTable } from '../lib/tableActions'
import { TablePreview } from './TablePreview'

/** "Generate table": what it lists, how many columns and rows, and its template, with a live preview. */
export function TableDialog() {
  const open = useStore(s => s.tableOpen)
  if (!open) return null
  return <TableDialogInner />
}

const ICONS: Record<string, string> = { donations: '💸', top: '🏆', leaderboard: '📊', schedule: '🗓️', blank: '▦' }

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="tb-step">
      <span className="lbl">{label}</span>
      <div className="tb-step-row">
        <button className="btn icon" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer ${label.toLowerCase()}`}>−</button>
        <input className="in mono" inputMode="numeric" value={value} aria-label={label}
          onChange={e => { const v = Number(e.target.value.replace(/\D/g, '')); if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v))) }} />
        <button className="btn icon" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${label.toLowerCase()}`}>+</button>
      </div>
    </div>
  )
}

function TableDialogInner() {
  const close = () => useStore.setState({ tableOpen: false })
  const [content, setContent] = useState('donations')
  const [cols, setCols] = useState(CONTENTS[0].columns.length)
  const [rows, setRows] = useState(6)
  const [theme, setTheme] = useState<TableTheme>('neon')

  const pickContent = (id: string) => {
    const c = CONTENTS.find(x => x.id === id)!
    setContent(id)
    setCols(c.columns.length)
    setRows(id === 'blank' ? 5 : Math.min(8, Math.max(5, c.rows.length - 2)))
  }

  // the table as it will be created, for the previews
  const draft = useMemo(() => {
    const c = shapedContent(content, cols, rows)
    return (t: TableTheme): TableLayer => newTableLayer({ id: 'draft-' + t, title: c.title, columns: c.columns, rows: c.rows, rank: c.rank, medals: c.rank, theme: t, style: themeStyle(t) }, 0)
  }, [content, cols, rows])
  const main = useMemo(() => draft(theme), [draft, theme])
  const thumbs = useMemo(() => THEMES.map(t => ({ ...draft(t.id), rows: draft(t.id).rows.slice(0, 3), shine: false })), [draft])

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="tbTitle" onPointerDown={e => { if (e.target === e.currentTarget) close() }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <div className="dialog tb-dialog">
        <div className="dialog-head tr-head">
          <div><h3 id="tbTitle">Generate table</h3><p>A donor list, top supporters, a leaderboard… on the overlay. Rows can be edited, sorted and pasted afterwards.</p></div>
          <button className="btn icon ghost tr-x" onClick={close} aria-label="Close">×</button>
        </div>
        <div className="tb-body">
          <div className="tb-left scroll">
            <div className="eyebrow">What it lists</div>
            <div className="tb-contents">
              {CONTENTS.map(c => (
                <button key={c.id} className={'tb-content' + (content === c.id ? ' on' : '')} onClick={() => pickContent(c.id)} aria-pressed={content === c.id}>
                  <span className="tb-emoji" aria-hidden="true">{ICONS[c.id]}</span>{c.name}
                </button>
              ))}
            </div>
            <div className="tb-steps">
              <Stepper label="Columns" value={cols} min={1} max={MAX_COLUMNS} onChange={setCols} />
              <Stepper label="Rows" value={rows} min={0} max={50} onChange={setRows} />
            </div>
            <div className="eyebrow">Template</div>
            <div className="tb-themes">
              {THEMES.map((t, i) => (
                <button key={t.id} className={'tb-theme' + (theme === t.id ? ' on' : '')} onClick={() => setTheme(t.id)} aria-pressed={theme === t.id} title={t.note}>
                  <span className={'tb-theme-prev' + (t.id === 'minimal' || t.id === 'glass' ? ' dark' : '')}><TablePreview layer={thumbs[i]} width={150} /></span>
                  <b>{t.name}</b>
                  <span className="dim">{t.note}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="tb-right">
            <div className="tb-stage checker"><TablePreview layer={main} width={340} live /></div>
            <p className="help sub">This preview is live: the first row shines, and rows you add later slide in. Long lists can roll like credits (in the inspector).</p>
          </div>
        </div>
        <div className="dialog-foot">
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" onClick={() => { createTable({ content, cols, rows, theme }); close() }}>Generate table</button>
        </div>
      </div>
    </div>
  )
}
