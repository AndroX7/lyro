import type { TableLayer } from '../types'
import { layerX, layerY } from './geometry'
import { isAmountColumn } from './table'

/**
 * Drawing a table layer. Laid out in design units (900 wide) and scaled to the layer's width, so it
 * resizes like a picture and its height follows its rows.
 *
 *  - a panel, an optional title and column headers, then the rows (flat with lines, cards or pills)
 *  - a rank column with gold / silver / bronze medals for the top three
 *  - columns holding amounts are picked out in the accent colour
 *  - a row that was just added slides in and lights up (noticed by each renderer, like bracket results)
 *  - `shine`: a light sweeps over the first row; `scroll`: a long list rolls by like credits
 */

const DW = 900, PAD = 24
const FLASH = 2.2
const SHINE = 3.4
const MEDALS = ['#f5c542', '#cfd6df', '#d0884a']

interface Layout {
  /** design width: 900, or wider / narrower once stretched on its own */
  dw: number
  /** px per design unit */
  k: number
  sc: number
  titleH: number
  headH: number
  rowH: number
  gap: number
  shown: number
  bodyTop: number
  bodyH: number
  h: number
  rankW: number
  /** cell boxes (x, w) in design units, per column */
  cols: { x: number; w: number }[]
  /** where the row backgrounds start and end */
  rowX: number
  rowW: number
}

const layouts = new WeakMap<TableLayer, Layout>()

/** px per design unit for a table drawn `w` px wide */
export const tableUnit = (l: TableLayer, w = l.w) => l.unit ?? w / DW
/** the default row height in design units */
export const defaultRowH = (l: TableLayer) => Math.round(54 * l.scale)
export const MIN_ROW_H = 22, MAX_ROW_H = 400

function layoutOf(l: TableLayer, w = l.w): Layout {
  const hit = layouts.get(l)
  if (hit && w === l.w) return hit
  const k = tableUnit(l, w)
  const dw = Math.max(160, w / k)
  const sc = l.scale
  const titleH = l.showTitle && l.title.trim() ? Math.round(74 * sc) : 0
  const headH = l.header ? Math.round(40 * sc) : 0
  const rowH = Math.max(MIN_ROW_H, Math.min(MAX_ROW_H, l.rowH ?? defaultRowH(l)))
  const gap = l.style.rowStyle === 'flat' ? 0 : Math.round(8 * sc)
  const n = Math.max(1, l.rows.length)
  const shown = l.shown > 0 ? Math.min(l.shown, n) : n
  const bodyTop = PAD + titleH + headH
  const bodyH = shown * rowH + (shown - 1) * gap
  const rowX = PAD, rowW = dw - PAD * 2
  const inner = innerPad(l, rowH, sc)
  const rankW = l.rank ? Math.round(64 * sc) : 0
  const total = l.columns.reduce((a, c) => a + c.width, 0) || 1
  const avail = rowW - inner * 2 - rankW
  let x = rowX + inner + rankW
  const cols = l.columns.map(c => {
    const w = (avail * c.width) / total
    const box = { x: x + 8 * sc, w: w - 16 * sc }
    x += w
    return box
  })
  const out = { dw, k, sc, titleH, headH, rowH, gap, shown, bodyTop, bodyH, h: bodyTop + bodyH + PAD, rankW, cols, rowX, rowW }
  if (w === l.w) layouts.set(l, out)
  return out
}

const innerPad = (l: TableLayer, rowH: number, sc: number) => (l.style.rowStyle === 'pills' ? rowH * 0.45 : 18 * sc)

/** height of a table drawn `w` px wide */
export const tableHeightFor = (l: TableLayer, w: number) => { const lay = layoutOf(l, w); return Math.max(20, Math.round(lay.h * lay.k)) }

/** The row height (design units) that makes the table `h` px tall, keeping its text size. */
export function rowHForHeight(l: TableLayer, h: number) {
  const lay = layoutOf(l)
  const rowH = (h / lay.k - lay.bodyTop - PAD - (lay.shown - 1) * lay.gap) / lay.shown
  return Math.round(Math.max(MIN_ROW_H, Math.min(MAX_ROW_H, rowH)) * 10) / 10
}

/**
 * Where its column and row lines are, in px from the table's top-left, for dragging them in the
 * editor. `cols[i]` sits between column i and i + 1; `rows[j]` under row j (shown rows only).
 */
export function tableLines(l: TableLayer) {
  const lay = layoutOf(l), { k } = lay
  const inner = innerPad(l, lay.rowH, lay.sc)
  const avail = lay.rowW - inner * 2 - lay.rankW
  let x = lay.rowX + inner + lay.rankW
  const total = l.columns.reduce((a, c) => a + c.width, 0) || 1
  const cols: number[] = []
  l.columns.forEach((c, i) => { x += (avail * c.width) / total; if (i < l.columns.length - 1) cols.push(x * k) })
  const rows: number[] = []
  for (let j = 0; j < lay.shown; j++) rows.push((lay.bodyTop + (j + 1) * lay.rowH + j * lay.gap + lay.gap / 2) * k)
  return {
    cols, rows,
    /** px of column share per px dragged */
    perPx: total / (avail * k),
    top: (PAD + lay.titleH) * k, bottom: (lay.bodyTop + lay.bodyH) * k,
    left: lay.rowX * k, right: (lay.rowX + lay.rowW) * k,
    rowH: lay.rowH, k,
  }
}

/* ---------- new rows ---------- */

const seen = new Map<string, Map<string, number>>()
const rowKey = (r: string[]) => r.join('\u0001')

/** seconds since each row first appeared (Infinity = it was there when the page loaded) */
function rowAges(l: TableLayer, instant: boolean): number[] {
  if (instant || !l.flash) return l.rows.map(() => Infinity)
  const now = performance.now()
  let known = seen.get(l.id)
  const fresh = !known
  if (!known) { if (seen.size > 200) seen.clear(); known = new Map(); seen.set(l.id, known) }
  const keys = l.rows.map(rowKey)
  for (const k of keys) if (!known.has(k)) known.set(k, fresh ? -Infinity : now)
  // forget rows that are gone (an edited row counts as new)
  for (const k of [...known.keys()]) if (!keys.includes(k)) known.delete(k)
  return keys.map(k => (now - (known.get(k) ?? -Infinity)) / 1000)
}

/** true while a new row is still sliding in / glowing */
export function tablesAnimating() {
  const now = performance.now()
  for (const m of seen.values()) for (const at of m.values()) if ((now - at) / 1000 < FLASH) return true
  return false
}

/** a table that keeps moving on its own (and how long one loop takes, for exports) */
export const tableLoops = (l: TableLayer) => l.visible && (l.shine || scrolls(l))
export const scrolls = (l: TableLayer) => l.scroll && l.shown > 0 && l.rows.length > l.shown
export const tableLoopLength = (l: TableLayer) => Math.max(l.shine ? SHINE : 0, scrolls(l) ? l.rows.length / l.scrollSpeed : 0)

/* ---------- drawing ---------- */

function rgba(hex: string, a: number) {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16) || 0
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16) || 0
  const f = (v: number) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))
  return `rgb(${f(n >> 16 & 255)},${f(n >> 8 & 255)},${f(n & 255)})`
}

function fit(ctx: CanvasRenderingContext2D, s: string, max: number) {
  if (max <= 0) return ''
  if (ctx.measureText(s).width <= max) return s
  let t = s
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}

const ease = (p: number) => 1 - (1 - Math.min(1, Math.max(0, p))) ** 3

const bodyCanvas = new Map<string, HTMLCanvasElement>()

export interface TableDrawOptions {
  /** exports / thumbnails: no new-row animation */
  instant?: boolean
  /** seconds, for the shine and the rolling list */
  clock?: number
  /** editor: hint text in an empty table */
  placeholder?: boolean
}

/** Draw a table layer at its place on the overlay. */
export function drawTableLayer(ctx: CanvasRenderingContext2D, l: TableLayer, W: number, H: number, o: TableDrawOptions = {}) {
  const lay = layoutOf(l)
  const st = l.style
  const X = layerX(l, W), Y = layerY(l, H)
  const k = lay.k
  const DW = lay.dw
  const clock = o.clock ?? performance.now() / 1000
  const ages = rowAges(l, !!o.instant)
  const f = (size: number, weight = 600, family = st.font) => `${weight} ${Math.round(size * lay.sc * 10) / 10}px "${family}", Inter, system-ui, sans-serif`
  const minimal = l.theme === 'minimal'

  ctx.save()
  ctx.translate(X, Y)
  ctx.scale(k, k)
  ctx.textBaseline = 'middle'

  drawPanel(ctx, l, lay)
  const shadowText = () => { if (minimal) { ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 1.5 } }

  // ---- title
  if (lay.titleH) {
    const ty = PAD + lay.titleH / 2 - 4 * lay.sc
    ctx.save()
    const bebas = /bebas|anton/i.test(st.headFont)
    ctx.font = f(bebas ? 40 : 30, bebas ? 400 : 800, st.headFont)
    ctx.textAlign = st.titleAlign
    const tx = st.titleAlign === 'left' ? PAD + 22 * lay.sc : st.titleAlign === 'right' ? DW - PAD - 6 : DW / 2
    if (l.theme === 'neon') { ctx.shadowColor = rgba(st.accent, 0.9); ctx.shadowBlur = 16 }
    shadowText()
    if (l.theme === 'candy' || l.theme === 'gold') {
      const tw = ctx.measureText(l.title).width
      const g = ctx.createLinearGradient(tx - tw / 2, 0, tx + tw / 2, 0)
      g.addColorStop(0, st.title)
      g.addColorStop(0.5, st.accent)
      g.addColorStop(1, st.title)
      ctx.fillStyle = g
    } else ctx.fillStyle = st.title
    ctx.fillText(l.title, tx, ty)
    ctx.shadowColor = 'transparent'
    // accents around the title
    const tw = ctx.measureText(l.title).width
    if (st.titleAlign === 'left') {
      ctx.fillStyle = st.accent
      ctx.beginPath()
      ctx.roundRect(PAD + 4 * lay.sc, ty - 15 * lay.sc, 5 * lay.sc, 30 * lay.sc, 3)
      ctx.fill()
    } else if (st.titleAlign === 'center') {
      ctx.strokeStyle = rgba(st.accent, 0.7)
      ctx.lineWidth = 2
      for (const dir of [-1, 1]) {
        const x0 = DW / 2 + dir * (tw / 2 + 18 * lay.sc), x1 = DW / 2 + dir * (tw / 2 + 90 * lay.sc)
        const g = ctx.createLinearGradient(x0, 0, x1, 0)
        g.addColorStop(0, rgba(st.accent, 0.9))
        g.addColorStop(1, rgba(st.accent, 0))
        ctx.strokeStyle = g
        ctx.beginPath(); ctx.moveTo(x0, ty); ctx.lineTo(x1, ty); ctx.stroke()
        ctx.fillStyle = st.accent
        ctx.beginPath(); ctx.arc(x0 + dir * 2, ty, 3, 0, Math.PI * 2); ctx.fill()
      }
    }
    ctx.restore()
  }

  // ---- column headers
  if (lay.headH) {
    const hy = PAD + lay.titleH + lay.headH / 2 - 3 * lay.sc
    ctx.save()
    ctx.font = f(14, 800, st.headFont)
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1.5px'
    ctx.fillStyle = st.head
    shadowText()
    if (l.rank) { ctx.textAlign = 'center'; ctx.fillText('#', lay.rowX + innerPad(l, lay.rowH, lay.sc) + lay.rankW / 2, hy) }
    l.columns.forEach((c, i) => {
      const b = lay.cols[i]
      ctx.textAlign = c.align
      ctx.fillText(fit(ctx, c.label.toUpperCase(), b.w), c.align === 'left' ? b.x : c.align === 'right' ? b.x + b.w : b.x + b.w / 2, hy)
    })
    ctx.restore()
    ctx.fillStyle = rgba(st.head, 0.35)
    ctx.fillRect(lay.rowX, PAD + lay.titleH + lay.headH - 5 * lay.sc, lay.rowW, 1.5)
  }

  // ---- rows
  if (!l.rows.length) {
    ctx.font = f(17, 500)
    ctx.fillStyle = rgba(st.muted, 0.9)
    ctx.textAlign = 'center'
    ctx.fillText(o.placeholder ? 'Add rows in the inspector →' : 'No entries yet', DW / 2, lay.bodyTop + lay.rowH / 2)
  } else if (scrolls(l)) {
    drawRolling(ctx, l, lay, k, clock, ages, f)
  } else {
    for (let i = 0; i < lay.shown; i++) drawRow(ctx, l, lay, i, lay.bodyTop + i * (lay.rowH + lay.gap), ages[i], clock, f)
  }
  ctx.restore()
}

function drawPanel(ctx: CanvasRenderingContext2D, l: TableLayer, lay: Layout) {
  const st = l.style, DW = lay.dw
  if (st.panelA <= 0) return
  const r = Math.min(st.radius * 1.2, lay.h / 2)
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(0, 0, DW, lay.h, r)
  if (l.theme === 'candy') {
    const g = ctx.createLinearGradient(0, 0, DW, lay.h)
    g.addColorStop(0, rgba(st.panel, st.panelA))
    g.addColorStop(1, rgba(shade(st.panel, -0.35), st.panelA))
    ctx.fillStyle = g
  } else ctx.fillStyle = rgba(st.panel, st.panelA)
  if (l.theme === 'neon') { ctx.shadowColor = rgba(st.accent, 0.45); ctx.shadowBlur = 26 }
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.clip()
  if (l.theme === 'glass') {
    // a sheen over the top
    const g = ctx.createLinearGradient(0, 0, 0, lay.h)
    g.addColorStop(0, 'rgba(255,255,255,.16)')
    g.addColorStop(0.45, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, DW, lay.h)
  }
  if (l.theme === 'gold') {
    const g = ctx.createLinearGradient(0, 0, DW, 0)
    g.addColorStop(0, rgba(st.accent, 0))
    g.addColorStop(0.5, st.accent)
    g.addColorStop(1, rgba(st.accent, 0))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, DW, 3)
    ctx.fillRect(0, lay.h - 3, DW, 3)
  }
  if (l.theme === 'esports') {
    ctx.fillStyle = st.accent
    ctx.fillRect(0, 0, 6, lay.h)
  }
  ctx.restore()
  // the border
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(0.75, 0.75, DW - 1.5, lay.h - 1.5, r)
  ctx.lineWidth = 1.5
  ctx.strokeStyle = l.theme === 'neon' ? rgba(st.accent, 0.65) : l.theme === 'glass' ? 'rgba(255,255,255,.28)' : rgba(st.line, 0.8)
  ctx.stroke()
  ctx.restore()
}

type Font = (size: number, weight?: number, family?: string) => string

function drawRow(ctx: CanvasRenderingContext2D, l: TableLayer, lay: Layout, i: number, y: number, age: number, clock: number, f: Font) {
  const st = l.style, row = l.rows[i]
  if (!row) return
  const { rowH, rowX, rowW, sc } = lay
  const top3 = l.medals && i < 3
  const medal = top3 ? MEDALS[i] : null
  const fresh = age < FLASH
  const p = fresh ? ease(age / 0.5) : 1
  ctx.save()
  // a new row slides in from the right and fades in
  if (fresh && p < 1) { ctx.translate((1 - p) * 70, 0); ctx.globalAlpha *= p }
  const r = st.rowStyle === 'pills' ? rowH / 2 : st.rowStyle === 'cards' ? Math.min(st.radius, rowH / 2) : 0
  const shape = () => { ctx.beginPath(); ctx.roundRect(rowX, y, rowW, rowH, r) }

  // background
  if (st.rowStyle === 'flat') {
    if (l.zebra && i % 2 === 1 && st.rowA > 0) { ctx.fillStyle = rgba(st.row, Math.min(1, st.rowA * 0.8)); ctx.fillRect(rowX, y, rowW, rowH) }
    if (l.theme === 'minimal' || st.rowA === 0) { ctx.fillStyle = rgba(st.line, 0.22); ctx.fillRect(rowX, y + rowH - 1, rowW, 1) }
    else if (i < lay.shown - 1) { ctx.fillStyle = rgba(st.line, 0.6); ctx.fillRect(rowX, y + rowH - 1, rowW, 1) }
  } else {
    shape()
    ctx.fillStyle = rgba(st.row, Math.min(1, st.rowA * (l.zebra && i % 2 === 1 ? 0.7 : 1)))
    ctx.fill()
  }
  // the top three: a glow of their medal colour from the left
  if (medal && st.rowA > 0) {
    ctx.save()
    if (st.rowStyle === 'flat') { ctx.beginPath(); ctx.rect(rowX, y, rowW, rowH) } else shape()
    ctx.clip()
    const g = ctx.createLinearGradient(rowX, 0, rowX + rowW * 0.6, 0)
    g.addColorStop(0, rgba(medal, i === 0 ? 0.28 : 0.16))
    g.addColorStop(1, rgba(medal, 0))
    ctx.fillStyle = g
    ctx.fillRect(rowX, y, rowW, rowH)
    if (st.rowStyle !== 'pills') { ctx.fillStyle = medal; ctx.fillRect(rowX, y, 4, rowH) }
    ctx.restore()
  }
  // a fresh row lights up, then settles
  if (fresh) {
    const glow = Math.max(0, 1 - Math.max(0, age - 0.4) / (FLASH - 0.4))
    ctx.save()
    if (st.rowStyle === 'flat') { ctx.beginPath(); ctx.rect(rowX + 1, y + 1, rowW - 2, rowH - 2) } else shape()
    ctx.strokeStyle = rgba(st.accent, 0.95 * glow)
    ctx.shadowColor = rgba(st.accent, 0.8 * glow)
    ctx.shadowBlur = 18
    ctx.lineWidth = 2.5
    ctx.stroke()
    ctx.fillStyle = rgba(st.accent, 0.12 * glow)
    ctx.fill()
    ctx.restore()
  }
  // the first row: a light sweeping over it now and then
  if (l.shine && i === 0) {
    const ph = (clock % SHINE) / SHINE
    if (ph < 0.45) {
      const u = ph / 0.45
      const cx = rowX - rowW * 0.3 + u * rowW * 1.6
      ctx.save()
      if (st.rowStyle === 'flat') { ctx.beginPath(); ctx.rect(rowX, y, rowW, rowH) } else shape()
      ctx.clip()
      const g = ctx.createLinearGradient(cx - 120, y, cx + 120, y + rowH)
      g.addColorStop(0, 'rgba(255,255,255,0)')
      g.addColorStop(0.5, `rgba(255,255,255,${0.22 * Math.sin(u * Math.PI)})`)
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(rowX, y, rowW, rowH)
      ctx.restore()
    }
  }

  const cy = y + rowH / 2
  const shadow = () => { if (l.theme === 'minimal') { ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 1.5 } }
  // rank: a medal for the top three, a number for the rest
  if (l.rank) {
    const inner = innerPad(l, rowH, sc)
    const rx = rowX + inner + lay.rankW / 2
    if (medal) {
      const d = rowH * 0.62
      const g = ctx.createRadialGradient(rx - d * 0.18, cy - d * 0.2, 1, rx, cy, d / 2)
      g.addColorStop(0, shade(medal, 0.45))
      g.addColorStop(1, medal)
      ctx.fillStyle = g
      ctx.shadowColor = rgba(medal, 0.6)
      ctx.shadowBlur = 10
      ctx.beginPath()
      ctx.arc(rx, cy, d / 2, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.font = f(19, 800)
      ctx.fillStyle = '#1b1406'
      ctx.textAlign = 'center'
      ctx.fillText(String(i + 1), rx, cy + 1)
    } else {
      ctx.font = f(18, 700)
      ctx.fillStyle = st.muted
      ctx.textAlign = 'center'
      shadow()
      ctx.fillText(String(i + 1), rx, cy + 1)
      ctx.shadowColor = 'transparent'
    }
  }
  // cells: the first column bold, amounts in the accent colour
  l.columns.forEach((c, ci) => {
    const b = lay.cols[ci], text = row[ci] ?? ''
    if (!text) return
    const amount = isAmountColumn(l, ci)
    ctx.font = ci === 0 ? f(i === 0 && l.medals ? 21 : 20, 700) : amount ? f(20, 800) : f(17, 500)
    ctx.fillStyle = amount ? st.accent : ci === 0 ? st.text : rgba(st.text, 0.78)
    if (amount && l.theme === 'neon') { ctx.shadowColor = rgba(st.accent, 0.7); ctx.shadowBlur = 10 }
    shadow()
    ctx.textAlign = c.align
    ctx.fillText(fit(ctx, text, b.w), c.align === 'left' ? b.x : c.align === 'right' ? b.x + b.w : b.x + b.w / 2, cy + 1)
    ctx.shadowColor = 'transparent'
  })
  ctx.restore()
}

/** a long list rolling upwards through the visible rows, softly faded at the top and bottom */
function drawRolling(ctx: CanvasRenderingContext2D, l: TableLayer, lay: Layout, k: number, clock: number, ages: number[], f: Font) {
  const DW = lay.dw
  const unit = lay.rowH + lay.gap
  const n = l.rows.length
  const offset = (clock * l.scrollSpeed * unit) % (n * unit)
  // drawn into a canvas of its own (at screen resolution) so the fade does not eat the panel
  let c = bodyCanvas.get(l.id)
  if (!c) { if (bodyCanvas.size > 30) bodyCanvas.clear(); c = document.createElement('canvas'); bodyCanvas.set(l.id, c) }
  const bw = Math.ceil(DW * k), bh = Math.ceil(lay.bodyH * k)
  if (c.width !== bw) c.width = Math.max(1, bw)
  if (c.height !== bh) c.height = Math.max(1, bh)
  const cx = c.getContext('2d')!
  cx.setTransform(1, 0, 0, 1, 0, 0)
  cx.clearRect(0, 0, c.width, c.height)
  cx.setTransform(k, 0, 0, k, 0, -lay.bodyTop * k)
  cx.textBaseline = 'middle'
  const first = Math.floor(offset / unit)
  for (let j = 0; j <= lay.shown + 1; j++) {
    const i = (first + j) % n
    const y = lay.bodyTop + (first + j) * unit - offset
    drawRow(cx, l, lay, i, y, ages[i], clock, f)
  }
  const fadeH = Math.min(lay.rowH * 0.8, lay.bodyH / 3) * k
  cx.setTransform(1, 0, 0, 1, 0, 0)
  const g = cx.createLinearGradient(0, 0, 0, c.height)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(fadeH / c.height, '#000')
  g.addColorStop(1 - fadeH / c.height, '#000')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  cx.globalCompositeOperation = 'destination-in'
  cx.fillStyle = g
  cx.fillRect(0, 0, c.width, c.height)
  cx.globalCompositeOperation = 'source-over'
  ctx.drawImage(c, 0, lay.bodyTop, DW, lay.bodyH)
}
