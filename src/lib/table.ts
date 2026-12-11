import type { Align, TableColumn, TableLayer, TableStyle, TableTheme } from '../types'

/**
 * Tables on the overlay (donor lists, top supporters, leaderboards…): templates, ready-made
 * contents, and the helpers behind sorting and pasting. Drawing is in tableDraw.ts.
 */

export const MAX_COLUMNS = 8
export const MAX_ROWS = 100

export const THEMES: { id: TableTheme; name: string; note: string; style: TableStyle }[] = [
  {
    id: 'neon', name: 'Neon', note: 'Dark with a glowing cyan edge',
    style: { font: 'Inter', headFont: 'Oswald', panel: '#0b0f1e', panelA: 0.88, row: '#141a33', rowA: 0.85, title: '#eaf6ff', head: '#19e3ff', text: '#eaf6ff', muted: '#7d8bb8', accent: '#19e3ff', line: '#26315e', radius: 16, rowStyle: 'cards', titleAlign: 'left' },
  },
  {
    id: 'gold', name: 'Gold', note: 'Black and gold, for top supporters',
    style: { font: 'Montserrat', headFont: 'Oswald', panel: '#0d0b07', panelA: 0.92, row: '#1a160d', rowA: 0.9, title: '#f5d27a', head: '#c9a54a', text: '#fbf3dc', muted: '#9c8a5c', accent: '#f5c542', line: '#3b311a', radius: 14, rowStyle: 'flat', titleAlign: 'center' },
  },
  {
    id: 'glass', name: 'Glass', note: 'Light, see-through rows',
    style: { font: 'Inter', headFont: 'Inter', panel: '#ffffff', panelA: 0.1, row: '#ffffff', rowA: 0.14, title: '#ffffff', head: '#ffffff', text: '#ffffff', muted: '#dfe4ee', accent: '#ffd166', line: '#ffffff', radius: 20, rowStyle: 'pills', titleAlign: 'left' },
  },
  {
    id: 'esports', name: 'Esports', note: 'Brushed panels, mint highlights',
    style: { font: 'Inter', headFont: 'Bebas Neue', panel: '#0f1216', panelA: 0.9, row: '#1a1e24', rowA: 1, title: '#f4f6f8', head: '#9be8b0', text: '#f4f6f8', muted: '#7a818c', accent: '#9be8b0', line: '#2a3038', radius: 6, rowStyle: 'cards', titleAlign: 'left' },
  },
  {
    id: 'minimal', name: 'Minimal', note: 'No panel, just clean text',
    style: { font: 'Inter', headFont: 'Inter', panel: '#000000', panelA: 0, row: '#000000', rowA: 0, title: '#ffffff', head: '#ffffff', text: '#ffffff', muted: '#d0d4dc', accent: '#ff6b3d', line: '#ffffff', radius: 0, rowStyle: 'flat', titleAlign: 'left' },
  },
  {
    id: 'candy', name: 'Candy', note: 'Pink and purple, TikTok vibes',
    style: { font: 'Montserrat', headFont: 'Montserrat', panel: '#2a0e3d', panelA: 0.9, row: '#ff4fa3', rowA: 0.16, title: '#ffffff', head: '#ff9bd2', text: '#ffffff', muted: '#e4b6ff', accent: '#ffd23f', line: '#ff4fa3', radius: 22, rowStyle: 'pills', titleAlign: 'center' },
  },
]

export const themeStyle = (id: TableTheme) => ({ ...(THEMES.find(t => t.id === id) ?? THEMES[0]).style })

/** Ready-made contents for "Generate table". */
export const CONTENTS: { id: string; name: string; title: string; columns: TableColumn[]; rows: string[][]; rank: boolean }[] = [
  {
    id: 'donations', name: 'Donations', title: 'LATEST DONATIONS', rank: false,
    columns: [{ label: 'Name', align: 'left', width: 3 }, { label: 'Amount', align: 'right', width: 2 }, { label: 'Message', align: 'left', width: 4 }],
    rows: [['Nova', 'Rp 250.000', 'GG bang, mantap!'], ['Rizky', 'Rp 100.000', 'Semangat terus'], ['Anya', 'Rp 75.000', 'Salam dari Bandung'], ['Kaito', 'Rp 50.000', 'One more round pls'], ['Putri', 'Rp 25.000', 'Love the stream'], ['Dimas', 'Rp 20.000', 'GG WP'], ['Sora', 'Rp 15.000', 'Hype!'], ['Budi', 'Rp 10.000', 'Mantap jiwa']],
  },
  {
    id: 'top', name: 'Top supporters', title: 'TOP SUPPORTERS', rank: true,
    columns: [{ label: 'Name', align: 'left', width: 3 }, { label: 'Total', align: 'right', width: 2 }],
    rows: [['Nova', 'Rp 1.250.000'], ['Rizky', 'Rp 980.000'], ['Anya', 'Rp 640.000'], ['Kaito', 'Rp 420.000'], ['Putri', 'Rp 300.000'], ['Dimas', 'Rp 250.000'], ['Sora', 'Rp 180.000'], ['Budi', 'Rp 120.000']],
  },
  {
    id: 'leaderboard', name: 'Leaderboard', title: 'LEADERBOARD', rank: true,
    columns: [{ label: 'Player', align: 'left', width: 3 }, { label: 'Kills', align: 'center', width: 1 }, { label: 'Points', align: 'right', width: 1.5 }],
    rows: [['ALPHA', '14', '86'], ['NOVA', '11', '72'], ['ONIC', '9', '61'], ['EVOS', '8', '55'], ['BTR', '6', '43'], ['AE', '5', '38'], ['RRQ', '4', '30'], ['GEEK', '2', '18']],
  },
  {
    id: 'schedule', name: 'Schedule', title: 'TODAY', rank: false,
    columns: [{ label: 'Time', align: 'left', width: 1 }, { label: 'Match', align: 'left', width: 4 }],
    rows: [['14:30', 'AE vs ONIC'], ['16:00', 'BTR vs EVOS'], ['19:15', 'Upper Final'], ['21:00', 'Grand Final'], ['22:30', 'Awards'], ['23:00', 'Closing'], ['', ''], ['', '']],
  },
  {
    id: 'blank', name: 'Blank', title: 'TABLE', rank: false,
    columns: [{ label: 'Column 1', align: 'left', width: 1 }, { label: 'Column 2', align: 'left', width: 1 }],
    rows: [],
  },
]

/** a content preset resized to `cols` columns and `rows` rows (extra cells empty, sample rows repeated) */
export function shapedContent(id: string, cols: number, rows: number) {
  const c = CONTENTS.find(x => x.id === id) ?? CONTENTS[0]
  const columns: TableColumn[] = Array.from({ length: cols }, (_, i) => c.columns[i] ?? { label: `Column ${i + 1}`, align: 'left' as Align, width: 1 })
  const body = Array.from({ length: rows }, (_, r) => {
    const src = c.rows.length ? c.rows[r % c.rows.length] : []
    return columns.map((_, i) => src[i] ?? '')
  })
  return { title: c.title, columns, rows: body, rank: c.rank }
}

/**
 * The number in a cell, for sorting: "Rp 250.000" → 250000, "$1,234.50" → 1234.5, "14" → 14.
 * Null when there is none.
 */
export function parseAmount(s: string): number | null {
  const m = /-?[\d.,]*\d/.exec(s.replace(/\s/g, ''))
  if (!m) return null
  let t = m[0]
  const dot = t.lastIndexOf('.'), comma = t.lastIndexOf(',')
  if (dot >= 0 && comma >= 0) {
    // both: the last one is the decimal mark
    const dec = dot > comma ? '.' : ','
    t = t.replace(dec === '.' ? /,/g : /\./g, '').replace(dec, '.')
  } else if (dot >= 0 || comma >= 0) {
    const sep = dot >= 0 ? '.' : ','
    const parts = t.split(sep)
    // groups of three after the first: thousands (250.000, 1,250,000); otherwise a decimal (12.5)
    t = parts.length > 2 || (parts[1]?.length === 3 && parts[0] !== '0') ? parts.join('') : parts.join('.')
  }
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}

/** a column holding numbers / money (gets the accent colour, sorts numerically) */
export const isAmountColumn = (l: Pick<TableLayer, 'rows' | 'columns'>, col: number) => {
  const label = l.columns[col]?.label ?? ''
  if (/amount|total|nominal|jumlah|donasi|donation|points?|score|poin|rp|idr|usd|\$/i.test(label)) return true
  const vals = l.rows.map(r => r[col] ?? '').filter(Boolean)
  return vals.length > 0 && vals.every(v => /\d/.test(v) && v.replace(/[\d\s.,]/g, '').length <= 4)
}

/** rows sorted by a column: numbers numerically (largest first when `desc`), text alphabetically */
export function sortRows(rows: string[][], col: number, desc: boolean) {
  const numeric = rows.every(r => !r[col] || parseAmount(r[col]) != null)
  const sorted = [...rows].sort((a, b) => {
    if (numeric) return (parseAmount(a[col] ?? '') ?? -Infinity) - (parseAmount(b[col] ?? '') ?? -Infinity)
    return (a[col] ?? '').localeCompare(b[col] ?? '', undefined, { sensitivity: 'base', numeric: true })
  })
  return desc ? sorted.reverse() : sorted
}

/**
 * Rows pasted from a spreadsheet (tab separated), a CSV, or plain lines like "Nova - Rp 50.000",
 * cut / padded to `cols` columns.
 */
export function parsePasted(text: string, cols: number): string[][] {
  const lines = text.replace(/\r/g, '').split('\n').map(s => s.trim()).filter(Boolean)
  const split = (line: string) => {
    if (line.includes('\t')) return line.split('\t')
    if (line.includes(';')) return line.split(';')
    if (/,\s/.test(line) || (line.match(/,/g)?.length ?? 0) >= cols - 1 && !/\d,\d{3}/.test(line)) return line.split(',')
    if (/\s[-–|]\s/.test(line)) return line.split(/\s[-–|]\s/)
    return [line]
  }
  return lines.slice(0, MAX_ROWS).map(line => {
    const cells = split(line).map(c => c.trim().replace(/^"(.*)"$/, '$1'))
    return Array.from({ length: cols }, (_, i) => (i === cols - 1 && cells.length > cols ? cells.slice(i).join(' ') : cells[i] ?? ''))
  })
}
