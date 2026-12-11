import { useStore } from '../store'
import type { TableColumn, TableLayer, TableTheme } from '../types'
import { newTableLayer } from './layers'
import { MAX_COLUMNS, MAX_ROWS, parsePasted, shapedContent, sortRows, themeStyle } from './table'
import { tableHeightFor } from './tableDraw'

/**
 * Creating and editing tables. Every change keeps the height in step with the rows (the width stays
 * where the user put it) and is one undo step unless said otherwise.
 */

const toast = (m: string) => useStore.getState().showToast(m)
const current = (id: string) => useStore.getState().doc.layers.find((l): l is TableLayer => l.id === id && l.kind === 'table')
const sized = (l: TableLayer): TableLayer => ({ ...l, h: tableHeightFor(l, l.w) })

export interface NewTable {
  content: string
  cols: number
  rows: number
  theme: TableTheme
}

/** Add a table on the left of the canvas, about a third of its width, never taller than it. */
export function createTable(o: NewTable) {
  const s = useStore.getState()
  const { width: W, height: H } = s.doc
  const c = shapedContent(o.content, Math.max(1, Math.min(MAX_COLUMNS, o.cols)), Math.max(0, Math.min(MAX_ROWS, o.rows)))
  let l = sized(newTableLayer({
    name: c.title ? c.title.charAt(0) + c.title.slice(1).toLowerCase() : 'Table',
    title: c.title, columns: c.columns, rows: c.rows, rank: c.rank, medals: c.rank,
    theme: o.theme, style: themeStyle(o.theme), w: Math.round(Math.max(420, Math.min(W * 0.92, W * (o.cols > 2 ? 0.48 : 0.38)))),
  }, s.doc.layers.length))
  // a long list shows 8 rows at a time and rolls through the rest
  if (l.rows.length > 10) l = sized({ ...l, shown: 8, scroll: true })
  if (l.h > H * 0.9) l = sized({ ...l, w: Math.max(240, Math.round(l.w * (H * 0.9) / l.h)) })
  l = { ...l, x: Math.round(W * 0.03), y: Math.round((H - l.h) / 2) }
  s.insertLayers([l], {})
  toast('Table added. Edit its rows on the right; new rows slide in on stream.')
}

export function updateTable(id: string, patch: Partial<TableLayer>, commit = true) {
  const l = current(id)
  if (!l) return
  const s = useStore.getState()
  s.setLayer(id, sized({ ...l, ...patch }))
  if (commit) s.commit()
}

/** Switch template: its colours, fonts and row style (the content stays). */
export const applyTheme = (id: string, theme: TableTheme) => updateTable(id, { theme, style: themeStyle(theme) })

export function setCell(id: string, r: number, c: number, value: string, commit = false) {
  const l = current(id)
  if (!l) return
  const rows = l.rows.map((row, i) => (i === r ? row.map((v, j) => (j === c ? value : v)) : row))
  updateTable(id, { rows }, commit)
}

/**
 * Add a row. `where`: 'top' (newest first, like a donation feed), 'bottom', or a column index to keep
 * the table sorted by (largest first).
 */
export function addRow(id: string, cells: string[], where: 'top' | 'bottom' | number = 'top') {
  const l = current(id)
  if (!l) return
  if (l.rows.length >= MAX_ROWS) return toast(`A table holds up to ${MAX_ROWS} rows.`)
  const row = l.columns.map((_, i) => (cells[i] ?? '').trim())
  let rows = where === 'top' ? [row, ...l.rows] : [...l.rows, row]
  if (typeof where === 'number') rows = sortRows(rows, where, true)
  updateTable(id, { rows })
}

export function removeRow(id: string, r: number) {
  const l = current(id)
  if (l) updateTable(id, { rows: l.rows.filter((_, i) => i !== r) })
}

export function moveRow(id: string, r: number, dir: -1 | 1) {
  const l = current(id)
  if (!l) return
  const j = r + dir
  if (j < 0 || j >= l.rows.length) return
  const rows = [...l.rows];
  [rows[r], rows[j]] = [rows[j], rows[r]]
  updateTable(id, { rows })
}

export function sortTable(id: string, col: number, desc: boolean) {
  const l = current(id)
  if (!l) return
  updateTable(id, { rows: sortRows(l.rows, col, desc) })
  toast(`Sorted by ${l.columns[col]?.label || `column ${col + 1}`}, ${desc ? 'largest' : 'smallest'} first.`)
}

export function addColumn(id: string) {
  const l = current(id)
  if (!l) return
  if (l.columns.length >= MAX_COLUMNS) return toast(`Up to ${MAX_COLUMNS} columns.`)
  const col: TableColumn = { label: `Column ${l.columns.length + 1}`, align: 'left', width: 1.5 }
  updateTable(id, { columns: [...l.columns, col], rows: l.rows.map(r => [...r, '']) })
}

export function removeColumn(id: string, c: number) {
  const l = current(id)
  if (!l || l.columns.length <= 1) return
  updateTable(id, { columns: l.columns.filter((_, i) => i !== c), rows: l.rows.map(r => r.filter((_, i) => i !== c)) })
}

export function setColumn(id: string, c: number, patch: Partial<TableColumn>, commit = true) {
  const l = current(id)
  if (!l) return
  updateTable(id, { columns: l.columns.map((col, i) => (i === c ? { ...col, ...patch } : col)) }, commit)
}

/** Rows from a spreadsheet / CSV / "Name - Amount" lines, replacing or appended. */
export function pasteRows(id: string, text: string, replace: boolean) {
  const l = current(id)
  if (!l) return
  const rows = parsePasted(text, l.columns.length)
  if (!rows.length) return toast('Nothing to add: paste one row per line.')
  updateTable(id, { rows: (replace ? rows : [...l.rows, ...rows]).slice(0, MAX_ROWS) })
  toast(`${rows.length} row${rows.length === 1 ? '' : 's'} ${replace ? 'pasted' : 'added'}.`)
}

export const clearRows = (id: string) => updateTable(id, { rows: [] })

export const openTableDialog = () => useStore.setState({ tableOpen: true })
