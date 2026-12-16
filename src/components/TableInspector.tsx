import { memo, useMemo, useState } from 'react'
import { useStore } from '../store'
import type { Align, TableLayer, TableRowStyle, TableStyle } from '../types'
import { AnimationSection, LayerTabs, NumIn, PositionSection, Swatch, Toggle } from './Inspector'
import { moving } from '../lib/inspectorTab'
import { Icon } from './icons'
import { TablePreview } from './TablePreview'
import { RowIntroSection, TableDesignSection, TableTextSection } from './TableDesign'
import { BUILTIN_FONTS } from '../lib/fonts'
import { pickAndAddFont } from '../lib/actions'
import { MAX_COLUMNS, MAX_ROWS, THEMES, isAmountColumn } from '../lib/table'
import { MIN_ROW_H, defaultRowH, rowHForHeight, tableHeightFor, tableUnit } from '../lib/tableDraw'
import {
  addColumn, addRow, applyTheme, clearRows, moveRow, pasteRows, removeColumn, removeRow, setCell, setColumn, sortTable, updateTable,
} from '../lib/tableActions'

const ALIGNS: { id: Align; label: string }[] = [{ id: 'left', label: 'L' }, { id: 'center', label: 'C' }, { id: 'right', label: 'R' }, { id: 'justify', label: 'J' }]
const ROW_STYLES: { id: TableRowStyle; label: string }[] = [{ id: 'flat', label: 'Flat' }, { id: 'cards', label: 'Cards' }, { id: 'pills', label: 'Pills' }]
const COLORS: [keyof TableStyle, string][] = [['accent', 'Accent'], ['text', 'Text'], ['title', 'Title'], ['head', 'Headers'], ['panel', 'Panel'], ['row', 'Rows']]

/** Fields that only say where the table is and how big: moving or resizing it changes nothing else. */
const GEOMETRY = new Set(['x', 'y', 'w', 'h', 'unit', 'rowH', 'columns'])
const sameContent = (a: TableLayer, b: TableLayer) => {
  if (a.id !== b.id) return false
  for (const k of Object.keys({ ...a, ...b }) as (keyof TableLayer)[]) if (!GEOMETRY.has(k) && a[k] !== b[k]) return false
  // column widths change while a column line is dragged; their names and alignment are content
  return a.columns.length === b.columns.length && a.columns.every((c, i) => c.label === b.columns[i].label && c.align === b.columns[i].align)
}

/**
 * A table's inspector. Its big part (rows spreadsheet, templates, text styles, design) is kept as it
 * is while the table is only moved, stretched or has a line dragged, so dragging stays at full frame
 * rate; the size, position and animation fields follow live.
 */
export function TableInspector({ l }: { l: TableLayer }) {
  const [stable, setStable] = useState(l)
  if (stable !== l && !sameContent(stable, l)) setStable(l)
  const shown = sameContent(stable, l) ? stable : l
  return (
    <LayerTabs l={l} tabs={[
      { id: 'data', label: 'Data', render: () => <TableBody l={shown} part="data" /> },
      { id: 'style', label: 'Style', render: () => <TableBody l={shown} part="style" /> },
      { id: 'motion', label: 'Motion', dot: moving(l, !!l.rowIntro || l.scroll), render: () => <><RowIntroSection l={shown} /><AnimationSection l={l} /></> },
      { id: 'layout', label: 'Layout', render: () => <><TableSizeSection l={l} /><PositionSection l={l} /></> },
    ]} />
  )
}

/** Size, row height and the stretch / column resets: these follow the table live while it is dragged. */
function TableSizeSection({ l }: { l: TableLayer }) {
  const commit = useStore.getState().commit
  const set = (p: Partial<TableLayer>, now = true) => updateTable(l.id, p, now)
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Size</span><span className="rmeta">{l.w} × {l.h}</span></div>
      <div className="field">
          <div className="lbl">Size <span className="dim">{l.unit != null ? 'stretched: text keeps its size' : 'scales like a picture'}</span></div>
          <div className="grid2">
            <NumIn k="W" label="Width" min={120} max={20000} value={l.w} onChange={v => v != null && v >= 60 && useStore.getState().setLayer(l.id, { w: Math.round(v), h: tableHeightFor(l, Math.round(v)) })} />
            <NumIn k="H" label="Height" min={40} max={20000} value={l.h} onChange={v => {
              if (v == null || v < 40) return
              const unit = tableUnit(l), base = { ...l, unit }, rowH = rowHForHeight(base, Math.round(v))
              useStore.getState().setLayer(l.id, { unit, rowH, h: tableHeightFor({ ...base, rowH }, l.w) })
            }} />
          </div>
          <p className="help sub">On the canvas: the side handles stretch it wider, the bottom handle makes rows taller, the corner scales everything. Drag the lines between columns or rows to size them.</p>
        </div>
        <div className="field">
          <div className="lbl"><span>Row height</span><span className="mono">{l.rowH != null ? `${Math.round(l.rowH * tableUnit(l))}px` : 'auto'}</span></div>
          <div className="range-row">
            <input type="range" min={MIN_ROW_H} max={160} value={Math.round(l.rowH ?? defaultRowH(l))} aria-label="Row height"
              onChange={e => { const rowH = Number(e.target.value), unit = tableUnit(l); useStore.getState().setLayer(l.id, { rowH, unit, h: tableHeightFor({ ...l, rowH, unit }, l.w) }) }}
              onPointerUp={commit} onKeyUp={commit} />
          </div>
        </div>
        {(l.unit != null || l.rowH != null || l.columns.some(c => c.width !== l.columns[0].width)) && (
          <div className="mini-btns">
            {(l.unit != null || l.rowH != null) && <button className="btn" title="Rows back to their normal height, and the table scales like a picture again"
              onClick={() => { const next = { ...l, unit: undefined, rowH: undefined }; useStore.getState().setLayer(l.id, { unit: undefined, rowH: undefined, h: tableHeightFor(next, l.w) }); commit() }}>Reset stretch</button>}
            <button className="btn" title="Give every column the same width" onClick={() => set({ columns: l.columns.map(c => ({ ...c, width: 1 })) })}>Equal columns</button>
          </div>
        )}
    </div>
  )
}

/** a table: quick add, template, columns, rows (a little spreadsheet), display options and colours */
const TableBody = memo(function TableBody({ l, part }: { l: TableLayer; part: 'data' | 'style' }) {
  const fonts = useStore(s => s.fonts)
  const commit = useStore.getState().commit
  const set = (p: Partial<TableLayer>, now = true) => updateTable(l.id, p, now)
  const setStyle = (p: Partial<TableStyle>, now = false) => updateTable(l.id, { style: { ...l.style, ...p } }, now)

  // quick add: one input per column, Enter adds
  const [draft, setDraft] = useState<string[]>([])
  const amountCol = l.columns.findIndex((_, i) => isAmountColumn(l, i))
  const [where, setWhere] = useState<'top' | 'bottom' | 'sorted'>('top')
  const submit = () => {
    if (!draft.some(v => v?.trim())) return
    addRow(l.id, draft, where === 'sorted' && amountCol >= 0 ? amountCol : where === 'sorted' ? 'top' : where)
    setDraft([])
    ;(document.getElementById(`tq-${l.id}-0`) as HTMLInputElement | null)?.focus()
  }

  const [paste, setPaste] = useState<string | null>(null)
  const [sortCol, setSortCol] = useState(Math.max(0, amountCol))
  // template thumbnails: this table's own content in every look
  // template thumbnails: redrawn only when what they show changes, not when the table is moved or resized
  const thumbSig = JSON.stringify([l.columns, l.rows.slice(0, 3), l.rank, l.medals, l.zebra, l.scale, l.header])
  const thumbs = useMemo(() => THEMES.map(t => ({ ...l, x: 0, y: 0, theme: t.id, style: THEMES.find(x => x.id === t.id)!.style, rows: l.rows.slice(0, 3), shine: false, scroll: false, shown: 0, showTitle: false, looks: undefined, rowIntro: null, aligns: undefined })),
    [thumbSig]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {part === 'data' && <>
      <div className="sec tb-quick">
        <div className="sec-h"><span className="eyebrow">Add a row</span><span className="pill auto">{l.rows.length} / {MAX_ROWS}</span></div>
        <form onSubmit={e => { e.preventDefault(); submit() }}>
          <div className="tb-quick-in" style={{ gridTemplateColumns: l.columns.map(c => `${c.width}fr`).join(' ') }}>
            {l.columns.map((c, i) => (
              <input key={i} id={`tq-${l.id}-${i}`} className="in" placeholder={c.label || `Column ${i + 1}`} value={draft[i] ?? ''} aria-label={`New row: ${c.label}`}
                onChange={e => setDraft(d => { const n = [...d]; n[i] = e.target.value; return n })} />
            ))}
          </div>
          <div className="tb-quick-foot">
            <select className="sel-in" value={where} onChange={e => setWhere(e.target.value as typeof where)} aria-label="Where the new row goes">
              <option value="top">New on top</option>
              {amountCol >= 0 && <option value="sorted">Keep sorted by {l.columns[amountCol].label}</option>}
              <option value="bottom">At the bottom</option>
            </select>
            <button className="btn primary" type="submit" disabled={!draft.some(v => v?.trim())}><Icon.plus />Add</button>
          </div>
        </form>
        <p className="help sub">Press Enter to add. On stream the new row slides in and lights up.</p>
      </div>

      </>}
      {part === 'style' && <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Template</span></div>
        <div className="tb-gallery">
          {THEMES.map((t, i) => (
            <button key={t.id} className={'tb-mini' + (l.theme === t.id ? ' on' : '')} onClick={() => applyTheme(l.id, t.id)} aria-pressed={l.theme === t.id} title={t.note}>
              <span className={'tb-theme-prev' + (t.id === 'minimal' || t.id === 'glass' ? ' dark' : '')}><TablePreview layer={thumbs[i]} width={122} /></span>
              {t.name}
            </button>
          ))}
        </div>
      </div>

      </>}
      {part === 'data' && <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Title & columns</span></div>
        <div className="field">
          <div className="lbl fx"><span>Title</span><Toggle label="Show title" on={l.showTitle} onClick={() => set({ showTitle: !l.showTitle })} /></div>
          {l.showTitle && <input className="in" value={l.title} maxLength={80} aria-label="Title" onChange={e => set({ title: e.target.value }, false)} onBlur={commit} />}
        </div>
        <div className="tb-cols">
          {l.columns.map((c, i) => (
            <div key={i} className="tb-col">
              <input className="in" value={c.label} maxLength={40} aria-label={`Column ${i + 1} name`} onChange={e => setColumn(l.id, i, { label: e.target.value }, false)} onBlur={commit} />
              <div className="seg tb-align">
                {ALIGNS.map(a => <button key={a.id} className={c.align === a.id ? 'on' : ''} onClick={() => setColumn(l.id, i, { align: a.id })} title={a.id === 'justify' ? 'Justify: spread the words to the column width' : `Align ${a.id}`} aria-pressed={c.align === a.id}>{a.label}</button>)}
              </div>
              <div className="tb-width" title="Column width">
                <button className="lbtn" onClick={() => setColumn(l.id, i, { width: Math.max(0.3, Math.round((c.width - 0.5) * 10) / 10) })} aria-label="Narrower">−</button>
                <span className="mono">{c.width}</span>
                <button className="lbtn" onClick={() => setColumn(l.id, i, { width: Math.min(10, Math.round((c.width + 0.5) * 10) / 10) })} aria-label="Wider">+</button>
              </div>
              <button className="lbtn" disabled={l.columns.length <= 1} onClick={() => removeColumn(l.id, i)} aria-label={`Remove column ${c.label}`} title="Remove column"><Icon.trash /></button>
            </div>
          ))}
        </div>
        <button className="btn tall" disabled={l.columns.length >= MAX_COLUMNS} onClick={() => addColumn(l.id)}><Icon.plus />Add column</button>
      </div>

      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Rows</span>
          <button className="linkbtn" onClick={() => setPaste(p => (p == null ? '' : null))}>{paste == null ? 'Paste rows…' : 'Close paste'}</button>
        </div>
        {paste != null && (
          <div className="tb-paste">
            <textarea className="in" rows={5} value={paste} onChange={e => setPaste(e.target.value)} spellCheck={false}
              placeholder={'One row per line. Copy cells from Excel / Google Sheets, or type:\nNova - Rp 50.000\nRizky - Rp 25.000'} aria-label="Rows to paste" />
            <div className="mini-btns">
              <button className="btn" disabled={!paste.trim()} onClick={() => { pasteRows(l.id, paste, false); setPaste(null) }}>Add to the end</button>
              <button className="btn" disabled={!paste.trim()} onClick={() => { if (!l.rows.length || confirm('Replace every row?')) { pasteRows(l.id, paste, true); setPaste(null) } }}>Replace all</button>
            </div>
          </div>
        )}
        <div className="tb-grid scroll" role="table" aria-label="Rows">
          <div className="tb-grid-row head" role="row" style={{ gridTemplateColumns: `22px ${l.columns.map(c => `${c.width}fr`).join(' ')} 58px` }}>
            <span>#</span>{l.columns.map((c, i) => <span key={i} role="columnheader">{c.label}</span>)}<span />
          </div>
          {l.rows.map((row, r) => (
            <div key={r} className="tb-grid-row" role="row" style={{ gridTemplateColumns: `22px ${l.columns.map(c => `${c.width}fr`).join(' ')} 58px` }}>
              <span className={'tb-rank' + (l.medals && r < 3 ? ` m${r}` : '')}>{r + 1}</span>
              {row.map((v, c) => (
                <input key={c} className="in" value={v} aria-label={`Row ${r + 1}, ${l.columns[c]?.label}`}
                  onChange={e => setCell(l.id, r, c, e.target.value)} onBlur={commit} />
              ))}
              <span className="tb-row-act">
                <button className="lbtn" disabled={r === 0} onClick={() => moveRow(l.id, r, -1)} aria-label="Move up"><Icon.up /></button>
                <button className="lbtn" disabled={r === l.rows.length - 1} onClick={() => moveRow(l.id, r, 1)} aria-label="Move down"><Icon.down /></button>
                <button className="lbtn" onClick={() => removeRow(l.id, r)} aria-label="Delete row"><Icon.trash /></button>
              </span>
            </div>
          ))}
          {!l.rows.length && <p className="help sub tb-empty">No rows yet: add one above, or paste a list.</p>}
        </div>
        <div className="tb-sort">
          <select className="sel-in" value={sortCol} onChange={e => setSortCol(Number(e.target.value))} aria-label="Sort by column">
            {l.columns.map((c, i) => <option key={i} value={i}>{c.label || `Column ${i + 1}`}</option>)}
          </select>
          <button className="btn" disabled={l.rows.length < 2} onClick={() => sortTable(l.id, sortCol, true)} title="Largest / Z first">Sort ↓</button>
          <button className="btn" disabled={l.rows.length < 2} onClick={() => sortTable(l.id, sortCol, false)} title="Smallest / A first">Sort ↑</button>
          <button className="btn danger" disabled={!l.rows.length} onClick={() => confirm('Remove every row?') && clearRows(l.id)} title="Remove every row"><Icon.trash /></button>
        </div>
      </div>

      </>}
      {part === 'style' && <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Display</span></div>
        <div className="tb-toggles">
          <div className="lbl fx"><span>Column headers</span><Toggle label="Column headers" on={l.header} onClick={() => set({ header: !l.header })} /></div>
          <div className="lbl fx"><span>Rank numbers</span><Toggle label="Rank numbers" on={l.rank} onClick={() => set({ rank: !l.rank })} /></div>
          <div className="lbl fx"><span>Gold, silver, bronze for the top 3</span><Toggle label="Medals" on={l.medals} onClick={() => set({ medals: !l.medals })} /></div>
          <div className="lbl fx"><span>Alternate row shading</span><Toggle label="Zebra rows" on={l.zebra} onClick={() => set({ zebra: !l.zebra })} /></div>
          <div className="lbl fx"><span>Shine over the first row</span><Toggle label="Shine" on={l.shine} onClick={() => set({ shine: !l.shine })} /></div>
          <div className="lbl fx"><span>New rows slide in and light up</span><Toggle label="Highlight new rows" on={l.flash} onClick={() => set({ flash: !l.flash })} /></div>
        </div>
        <div className="field">
          <div className="lbl">Row style</div>
          <div className="seg">{ROW_STYLES.map(x => <button key={x.id} className={l.style.rowStyle === x.id ? 'on' : ''} onClick={() => setStyle({ rowStyle: x.id }, true)}>{x.label}</button>)}</div>
        </div>
        <div className="field">
          <div className="lbl"><span>Text & row size</span><span className="mono">{Math.round(l.scale * 100)}%</span></div>
          <div className="range-row"><input type="range" min={50} max={200} value={Math.round(l.scale * 100)} aria-label="Text and row size" onChange={e => { const scale = Number(e.target.value) / 100; set({ scale, ...(l.rowH != null ? { rowH: Math.round(l.rowH * scale / l.scale * 10) / 10 } : {}) }, false) }} onPointerUp={commit} onKeyUp={commit} /></div>
        </div>
        <div className="field grid2">
          <div><div className="lbl" title="0 = every row">Rows shown</div><NumIn k="#" label="Rows shown at once" value={l.shown || null} placeholder="all" min={0} max={MAX_ROWS} onChange={v => set({ shown: Math.max(0, Math.min(MAX_ROWS, Math.round(v ?? 0))) }, false)} /></div>
          <div className="lbl fx tb-roll"><span>Roll through the rest</span><Toggle label="Roll through the rest" on={l.scroll} onClick={() => set({ scroll: !l.scroll, shown: l.shown || Math.min(8, Math.max(3, l.rows.length - 1)) })} /></div>
        </div>
        {l.scroll && (
          <div className="field">
            <div className="lbl"><span>Rolling speed</span><span className="mono">{l.scrollSpeed.toFixed(2)} rows/s</span></div>
            <div className="range-row"><input type="range" min={5} max={300} value={Math.round(l.scrollSpeed * 100)} aria-label="Rolling speed" onChange={e => set({ scrollSpeed: Number(e.target.value) / 100 }, false)} onPointerUp={commit} onKeyUp={commit} /></div>
            {l.shown > 0 && l.rows.length <= l.shown && <p className="help sub">Rolls once there are more than {l.shown} rows.</p>}
          </div>
        )}
      </div>

      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Colours & fonts</span></div>
        <div className="field grid2">
          <div>
            <div className="lbl">Text font</div>
            <select className="sel-in" value={l.style.font} aria-label="Text font" onChange={e => { if (e.target.value === '__upload') { pickAndAddFont(); return } setStyle({ font: e.target.value }, true) }}>
              {BUILTIN_FONTS.map(f => <option key={f.family}>{f.family}</option>)}
              {fonts.length > 0 && <optgroup label="Your fonts">{fonts.map(f => <option key={f.family}>{f.family}</option>)}</optgroup>}
              <option value="__upload">Upload font…</option>
            </select>
          </div>
          <div>
            <div className="lbl">Title font</div>
            <select className="sel-in" value={l.style.headFont} aria-label="Title font" onChange={e => { if (e.target.value === '__upload') { pickAndAddFont(); return } setStyle({ headFont: e.target.value }, true) }}>
              {BUILTIN_FONTS.map(f => <option key={f.family}>{f.family}</option>)}
              {fonts.length > 0 && <optgroup label="Your fonts">{fonts.map(f => <option key={f.family}>{f.family}</option>)}</optgroup>}
              <option value="__upload">Upload font…</option>
            </select>
          </div>
        </div>
        <div className="tb-swatches">
          {COLORS.map(([k, label]) => <div key={k}><div className="lbl">{label}</div><Swatch label={label} value={l.style[k] as string} onChange={v => setStyle({ [k]: v })} /></div>)}
        </div>
        <div className="field">
          <div className="lbl"><span>Panel opacity</span><span className="mono">{Math.round(l.style.panelA * 100)}%</span></div>
          <div className="range-row"><input type="range" min={0} max={100} value={Math.round(l.style.panelA * 100)} aria-label="Panel opacity" onChange={e => setStyle({ panelA: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
        </div>
        <div className="field">
          <div className="lbl"><span>Row opacity</span><span className="mono">{Math.round(l.style.rowA * 100)}%</span></div>
          <div className="range-row"><input type="range" min={0} max={100} value={Math.round(l.style.rowA * 100)} aria-label="Row opacity" onChange={e => setStyle({ rowA: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
        </div>
        <div className="field">
          <div className="lbl"><span>Corners</span><span className="mono">{l.style.radius}px</span></div>
          <div className="range-row"><input type="range" min={0} max={40} value={l.style.radius} aria-label="Corner radius" onChange={e => setStyle({ radius: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} /></div>
        </div>
      </div>

      <TableTextSection l={l} />
      <TableDesignSection l={l} />
      </>}
    </>
  )
})
