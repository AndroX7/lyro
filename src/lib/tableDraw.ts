import type { Align, Asset, TableLayer, TableTextRole, TextLayer, TextLook } from '../types'
import { canvasAlign, fillAligned } from './textAlign'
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
  const gap = l.style.gap != null ? Math.round(l.style.gap * sc) : l.style.rowStyle === 'flat' ? 0 : Math.round(8 * sc)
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
export const tableLoops = (l: TableLayer) => l.visible && (l.shine || scrolls(l) || lookFxSpeed(l) > 0)
export const scrolls = (l: TableLayer) => l.scroll && l.shown > 0 && l.rows.length > l.shown
export const tableLoopLength = (l: TableLayer) => Math.max(l.shine ? SHINE : 0, scrolls(l) ? l.rows.length / l.scrollSpeed : 0, lookFxSpeed(l))
/** the slowest looping text effect on its styled text (0 if none) */
const lookFxSpeed = (l: TableLayer) => Object.values(l.looks ?? {}).reduce((m, k) => (k && k.fx !== 'none' ? Math.max(m, k.fxSpeed) : m), 0)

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
  /** seconds since the slide went on air, for the rows' entrance (undefined = all in) */
  t?: number
  /** pictures (a panel background) */
  assets?: Record<string, Asset>
  /** draws a styled text exactly like a text box (glow, outline, effects…); without it a plain fill */
  text?: (ctx: CanvasRenderingContext2D, l: TextLayer, clock: number) => void
}

/* ---------- styled text ---------- */

export const TEXT_ROLES: { id: TableTextRole; label: string; hint: string }[] = [
  { id: 'title', label: 'Title', hint: 'The title above the table' },
  { id: 'head', label: 'Headers', hint: 'The column names' },
  { id: 'name', label: 'First column', hint: 'Names: the first column of every row' },
  { id: 'amount', label: 'Amounts', hint: 'Columns holding numbers or money' },
  { id: 'cell', label: 'Other cells', hint: 'Every other cell (messages…)' },
]

/** How a part of the table lines up: its own setting, else its column's (the title: the template's). */
export function alignOf(l: TableLayer, role: TableTextRole, col = 0): Align {
  return l.aligns?.[role] ?? (role === 'title' ? l.style.titleAlign : l.columns[col]?.align ?? 'left')
}

/** The template's own look for a part of the table: where customising it starts. */
export function defaultLook(l: TableLayer, role: TableTextRole): TextLook {
  const st = l.style
  const bebas = /bebas|anton/i.test(st.headFont)
  const neon = l.theme === 'neon'
  const base: TextLook = {
    font: st.font, weight: 600, bold: false, size: 18, track: 0, upper: false, fill: 'solid', c1: st.text, c2: st.accent,
    glow: false, glowC: st.accent, glowB: 12, stroke: false, strokeC: '#000000', strokeW: 3, fx: 'none', fxSpeed: 2, fxC: st.accent,
  }
  if (role === 'title') return { ...base, font: st.headFont, weight: bebas ? 400 : 800, size: bebas ? 40 : 30, c1: st.title, glow: neon, glowB: 16 }
  if (role === 'head') return { ...base, font: st.headFont, weight: 800, size: 14, track: 1.5, upper: true, c1: st.head }
  if (role === 'name') return { ...base, weight: 700, size: 20 }
  if (role === 'amount') return { ...base, weight: 800, size: 20, c1: st.accent, glow: neon, glowB: 10 }
  return { ...base, weight: 500, size: 17 }
}

const lookFont = (k: TextLook, sc: number) => `${k.bold ? Math.max(k.weight, 700) : k.weight} ${Math.round(k.size * sc * 10) / 10}px "${k.font}", Inter, system-ui, sans-serif`
const LH = 1.2

/** A styled text waiting to be drawn over the table, in design units. */
interface Job {
  look: TextLook
  key: string
  text: string
  x: number
  cy: number
  w: number
  align: Align
  /** its row's entrance / new-row slide: alpha, offset, scale around (ox, oy) */
  a: number
  dx: number
  dy: number
  s: number
  ox: number
  oy: number
}

const boxes = new Map<string, { l: TextLayer; look: TextLook; k: number; sc: number }>()

/** Shorten a text to fit `w` in its own font (letter spacing included). */
function fitLook(ctx: CanvasRenderingContext2D, look: TextLook, sc: number, text: string, w: number) {
  ctx.font = lookFont(look, sc)
  const t = look.upper ? text.toUpperCase() : text
  const extra = look.track * sc * [...t].length
  return fit(ctx, t, Math.max(0, w - extra))
}

/**
 * Draw the queued texts on `ctx`, whose design unit (0, 0) sits at (X0, Y0) with `k` px per unit and
 * no other scaling: each becomes a text box in those pixels, so it is drawn (and cached) just like one.
 */
function flushText(ctx: CanvasRenderingContext2D, jobs: Job[], X0: number, Y0: number, k: number, sc: number, l: TableLayer, clock: number, o: TableDrawOptions) {
  for (const j of jobs) {
    if (j.a <= 0 || !j.text) continue
    const lk = j.look
    const size = Math.max(1, lk.size * sc * k)
    const box = { x: Math.round(X0 + j.x * k), y: Math.round(Y0 + j.cy * k - (size * LH) / 2), w: Math.max(1, j.w * k) }
    ctx.save()
    ctx.globalAlpha *= j.a
    if (j.dx || j.dy) ctx.translate(j.dx * k, j.dy * k)
    if (j.s !== 1) { const px = X0 + j.ox * k, py = Y0 + j.oy * k; ctx.translate(px, py); ctx.scale(j.s, j.s); ctx.translate(-px, -py) }
    if (o.text) {
      // the same text box object while nothing about it changes: its cached key and bitmaps are reused
      const prev = boxes.get(j.key)
      const tl: TextLayer = prev && prev.look === lk && prev.l.text === j.text && prev.l.x === box.x && prev.l.y === box.y && prev.l.w === box.w && prev.k === k && prev.sc === sc && prev.l.align === j.align ? prev.l : {
        id: j.key, kind: 'text', name: '', x: box.x, y: box.y, w: box.w, visible: true, locked: false, dot: '#fff', group: null, anim: null,
        text: j.text, font: lk.font, weight: lk.weight, bold: lk.bold, size: Math.round(size * 10) / 10, lh: LH, track: Math.round(lk.track * sc * k * 10) / 10,
        align: j.align, fill: lk.fill, c1: lk.c1, c2: lk.c2,
        glow: lk.glow, glowC: lk.glowC, glowB: Math.round(lk.glowB * k), stroke: lk.stroke, strokeC: lk.strokeC, strokeW: Math.round(lk.strokeW * k * 10) / 10,
        fx: lk.fx, fxSpeed: lk.fxSpeed, fxC: lk.fxC,
      }
      if (tl !== prev?.l) {
        boxes.delete(j.key)
        if (boxes.size > 2000) boxes.delete(boxes.keys().next().value!)
        boxes.set(j.key, { l: tl, look: lk, k, sc })
      }
      o.text(ctx, tl, clock)
    } else {
      // thumbnails: just the font and colour
      ctx.font = lookFont({ ...lk, size: lk.size * k }, sc)
      ctx.textBaseline = 'middle'
      ctx.fillStyle = lk.c1
      fillAligned(ctx, j.text, box.x, box.w, Y0 + j.cy * k, j.align)
    }
    ctx.restore()
  }
  void l
}

/* ---------- rows coming in ---------- */

/** seconds until the last shown row is in (0 when there is no entrance) */
export function rowIntroLength(l: TableLayer) {
  const r = l.rowIntro
  if (!r) return 0
  const n = Math.min(l.shown > 0 ? l.shown : l.rows.length, Math.max(1, l.rows.length))
  return r.delay + Math.max(0, n - 1) * r.stagger + r.duration
}

/** Where the row shown at place `i` is in its entrance at `t` seconds. */
function introOf(l: TableLayer, i: number, t: number | undefined) {
  const r = l.rowIntro
  if (!r || t == null) return { a: 1, dx: 0, dy: 0, s: 1 }
  const p = Math.max(0, Math.min(1, (t - r.delay - i * r.stagger) / Math.max(0.05, r.duration)))
  const e = 1 - (1 - p) ** 3
  if (r.type === 'slide') return { a: Math.min(1, p * 1.6), dx: (1 - e) * -80, dy: 0, s: 1 }
  if (r.type === 'rise') return { a: Math.min(1, p * 1.6), dx: 0, dy: (1 - e) * 34, s: 1 }
  // pop: grows a little past its size, then settles
  if (r.type === 'pop') return { a: Math.min(1, p * 2), dx: 0, dy: 0, s: p < 1 ? 0.82 + 0.18 * (1 + Math.sin(p * Math.PI) * 0.35) * e : 1 }
  return { a: e, dx: 0, dy: 0, s: 1 }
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
  const jobs: Job[] = []
  const looks = l.looks ?? {}

  ctx.save()
  ctx.translate(X, Y)
  ctx.scale(k, k)
  ctx.textBaseline = 'middle'

  drawPanel(ctx, l, lay, o.assets)
  const shadowText = () => { if (minimal) { ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 1.5 } }

  // ---- title
  if (lay.titleH) {
    const ty = PAD + lay.titleH / 2 - 4 * lay.sc
    ctx.save()
    const bebas = /bebas|anton/i.test(st.headFont)
    ctx.font = f(bebas ? 40 : 30, bebas ? 400 : 800, st.headFont)
    // a justified title sits where a left one does, spread to the right edge
    const ta = alignOf(l, 'title'), at = canvasAlign(ta)
    ctx.textAlign = at
    const tx = at === 'left' ? PAD + 22 * lay.sc : at === 'right' ? DW - PAD - 6 : DW / 2
    const bx = at === 'left' ? tx : PAD, bw = at === 'left' ? DW - PAD - tx : at === 'right' ? tx - PAD : DW - PAD * 2
    if (l.theme === 'neon') { ctx.shadowColor = rgba(st.accent, 0.9); ctx.shadowBlur = 16 }
    shadowText()
    if (looks.title) {
      // styled like a text box: drawn after the table, over it
      const lk = looks.title
      jobs.push({ look: lk, key: `${l.id}|t`, text: fitLook(ctx, lk, lay.sc, l.title, bw), x: bx, cy: ty, w: bw, align: ta, a: 1, dx: 0, dy: 0, s: 1, ox: 0, oy: 0 })
      ctx.font = lookFont(lk, lay.sc)
    } else if (l.theme === 'candy' || l.theme === 'gold') {
      const tw = ctx.measureText(l.title).width
      const g = ctx.createLinearGradient(tx - tw / 2, 0, tx + tw / 2, 0)
      g.addColorStop(0, st.title)
      g.addColorStop(0.5, st.accent)
      g.addColorStop(1, st.title)
      ctx.fillStyle = g
    } else ctx.fillStyle = st.title
    if (!looks.title) fillAligned(ctx, l.title, bx, bw, ty, ta)
    ctx.shadowColor = 'transparent'
    // accents around the title
    const tw = ctx.measureText(l.title).width
    if (at === 'left') {
      ctx.fillStyle = st.accent
      ctx.beginPath()
      ctx.roundRect(PAD + 4 * lay.sc, ty - 15 * lay.sc, 5 * lay.sc, 30 * lay.sc, 3)
      ctx.fill()
    } else if (at === 'center') {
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
    if (st.headBar) {
      // a coloured bar behind the column names
      // a tint of its colour with a solid line under it: the header text stays readable on it
      const bh = lay.headH - 8 * lay.sc, by = PAD + lay.titleH
      ctx.save()
      ctx.fillStyle = rgba(st.headBar, 0.24)
      ctx.beginPath()
      ctx.roundRect(lay.rowX, by, lay.rowW, bh, Math.min(st.radius, bh / 2))
      ctx.fill()
      ctx.fillStyle = st.headBar
      ctx.fillRect(lay.rowX + 6, by + bh - 2, lay.rowW - 12, 2)
      ctx.restore()
    }
    ctx.save()
    ctx.font = f(14, 800, st.headFont)
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1.5px'
    ctx.fillStyle = st.head
    shadowText()
    if (l.rank) { ctx.textAlign = 'center'; ctx.fillText('#', lay.rowX + innerPad(l, lay.rowH, lay.sc) + lay.rankW / 2, hy) }
    l.columns.forEach((c, i) => {
      const b = lay.cols[i], a = alignOf(l, 'head', i)
      if (looks.head) {
        jobs.push({ look: looks.head, key: `${l.id}|h${i}`, text: fitLook(ctx, looks.head, lay.sc, c.label, b.w), x: b.x, cy: hy, w: b.w, align: a, a: 1, dx: 0, dy: 0, s: 1, ox: 0, oy: 0 })
        return
      }
      fillAligned(ctx, fit(ctx, c.label.toUpperCase(), b.w), b.x, b.w, hy, a)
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
    drawRolling(ctx, l, lay, k, clock, ages, f, o)
  } else {
    for (let i = 0; i < lay.shown; i++) drawRow(ctx, l, lay, i, lay.bodyTop + i * (lay.rowH + lay.gap), ages[i], clock, f, jobs, introOf(l, i, o.t))
  }
  ctx.restore()
  if (jobs.length) flushText(ctx, jobs, X, Y, k, lay.sc, l, clock, o)
}

interface PanelCache { sig: string; canvas: HTMLCanvasElement; pad: number; res: number }
const panels = new Map<string, PanelCache>()

/**
 * The panel behind everything (fill, gradient, picture, glow, shadow, border). It depends only on
 * the table's look and size, so it is painted once into a bitmap and copied every frame: moving a
 * table with a big glow costs one image copy.
 */
function drawPanel(ctx: CanvasRenderingContext2D, l: TableLayer, lay: Layout, assets?: Record<string, Asset>) {
  const st = l.style
  const img = st.panelImg ? assets?.[st.panelImg] : undefined
  if (st.panelA <= 0 && !img && !st.border) return
  const t = ctx.getTransform()
  const res = Math.min(4, Math.max(0.25, Math.ceil(Math.hypot(t.a, t.b) * 4) / 4))
  const glowB = st.glow ? st.glowB ?? 24 : l.theme === 'neon' && st.glow == null ? 26 : 0
  const pad = Math.ceil(glowB * 1.6 + (st.shadow ? 40 : 0) + 4)
  const sig = [lay.dw, lay.h, res, l.theme, st.panel, st.panelA, st.panelFill, st.panel2, st.panelAngle, st.radius, img?.id, st.panelImgA,
    st.border, st.borderC, st.borderW, st.glow, st.glowC, st.glowB, st.shadow, st.accent, st.line].join('|')
  let c = panels.get(l.id)
  if (!c || c.sig !== sig) {
    const canvas = c?.canvas ?? document.createElement('canvas')
    canvas.width = Math.max(1, Math.min(8192, Math.ceil((lay.dw + pad * 2) * res)))
    canvas.height = Math.max(1, Math.min(8192, Math.ceil((lay.h + pad * 2) * res)))
    const pc = canvas.getContext('2d')!
    pc.setTransform(res, 0, 0, res, pad * res, pad * res)
    paintPanel(pc, l, lay, img, glowB, res)
    c = { sig, canvas, pad, res }
    panels.delete(l.id)
    if (panels.size > 60) panels.delete(panels.keys().next().value!)
    panels.set(l.id, c)
  }
  ctx.drawImage(c.canvas, -c.pad, -c.pad, c.canvas.width / c.res, c.canvas.height / c.res)
}

function paintPanel(ctx: CanvasRenderingContext2D, l: TableLayer, lay: Layout, img: Asset | undefined, glowB: number, res: number) {
  const st = l.style, DW = lay.dw
  const r = Math.min(st.radius * 1.2, lay.h / 2)
  const fill = (): string | CanvasGradient => {
    const a = st.panelA
    if (st.panelFill === 'linear') {
      const ang = ((st.panelAngle ?? 90) * Math.PI) / 180, dx = Math.cos(ang), dy = Math.sin(ang)
      const half = (Math.abs(dx) * DW + Math.abs(dy) * lay.h) / 2
      const g = ctx.createLinearGradient(DW / 2 - dx * half, lay.h / 2 - dy * half, DW / 2 + dx * half, lay.h / 2 + dy * half)
      g.addColorStop(0, rgba(st.panel, a)); g.addColorStop(1, rgba(st.panel2 ?? st.accent, a))
      return g
    }
    if (st.panelFill === 'radial') {
      const g = ctx.createRadialGradient(DW / 2, lay.h / 2, 0, DW / 2, lay.h / 2, Math.hypot(DW, lay.h) / 2)
      g.addColorStop(0, rgba(st.panel, a)); g.addColorStop(1, rgba(st.panel2 ?? st.accent, a))
      return g
    }
    if (l.theme === 'candy' && !st.panelFill) {
      const g = ctx.createLinearGradient(0, 0, DW, lay.h)
      g.addColorStop(0, rgba(st.panel, a))
      g.addColorStop(1, rgba(shade(st.panel, -0.35), a))
      return g
    }
    return rgba(st.panel, a)
  }
  const body = () => { ctx.beginPath(); ctx.roundRect(0, 0, DW, lay.h, r) }
  // halo and shadow first: drawn with an opaque body so they are full strength even under a see-through panel
  if (glowB > 0 || st.shadow) {
    for (const kind of ['shadow', 'glow'] as const) {
      if (kind === 'shadow' && !st.shadow) continue
      if (kind === 'glow' && glowB <= 0) continue
      ctx.save()
      ctx.shadowColor = kind === 'glow' ? rgba(st.glowC ?? st.accent, st.glow ? 0.8 : 0.45) : 'rgba(0,0,0,.6)'
      ctx.shadowBlur = (kind === 'glow' ? glowB : 30) * res
      ctx.shadowOffsetY = kind === 'shadow' ? 12 * res : 0
      body()
      ctx.fillStyle = '#000'
      // cut the body itself out afterwards: only its halo stays
      ctx.fill()
      ctx.restore()
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      body()
      ctx.fill()
      ctx.restore()
    }
  }
  ctx.save()
  body()
  if (st.panelA > 0) { ctx.fillStyle = fill(); ctx.fill() }
  ctx.clip()
  if (img) {
    // the picture covers the panel
    const iw = img.img.naturalWidth || 1, ih = img.img.naturalHeight || 1
    const kk = Math.max(DW / iw, lay.h / ih)
    ctx.globalAlpha = st.panelImgA ?? 1
    ctx.drawImage(img.img, (DW - iw * kk) / 2, (lay.h - ih * kk) / 2, iw * kk, ih * kk)
    ctx.globalAlpha = 1
  }
  if (l.theme === 'glass' && !st.panelFill) {
    // a sheen over the top
    const g = ctx.createLinearGradient(0, 0, 0, lay.h)
    g.addColorStop(0, 'rgba(255,255,255,.16)')
    g.addColorStop(0.45, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, DW, lay.h)
  }
  if (l.theme === 'gold' && !st.panelFill) {
    const g = ctx.createLinearGradient(0, 0, DW, 0)
    g.addColorStop(0, rgba(st.accent, 0))
    g.addColorStop(0.5, st.accent)
    g.addColorStop(1, rgba(st.accent, 0))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, DW, 3)
    ctx.fillRect(0, lay.h - 3, DW, 3)
  }
  if (l.theme === 'esports' && !st.panelFill) {
    ctx.fillStyle = st.accent
    ctx.fillRect(0, 0, 6, lay.h)
  }
  ctx.restore()
  // the border: custom, or the template's
  if (st.border === false) return
  ctx.save()
  ctx.beginPath()
  if (st.border) {
    const bw = Math.max(0.5, st.borderW ?? 2)
    ctx.roundRect(bw / 2, bw / 2, DW - bw, lay.h - bw, Math.max(0, r - bw / 2))
    ctx.lineWidth = bw
    ctx.strokeStyle = st.borderC ?? st.accent
  } else {
    if (st.panelA <= 0) { ctx.restore(); return }
    ctx.roundRect(0.75, 0.75, DW - 1.5, lay.h - 1.5, r)
    ctx.lineWidth = 1.5
    ctx.strokeStyle = l.theme === 'neon' ? rgba(st.accent, 0.65) : l.theme === 'glass' ? 'rgba(255,255,255,.28)' : rgba(st.line, 0.8)
  }
  ctx.stroke()
  ctx.restore()
}

type Font = (size: number, weight?: number, family?: string) => string

type Intro = { a: number; dx: number; dy: number; s: number }

function drawRow(ctx: CanvasRenderingContext2D, l: TableLayer, lay: Layout, i: number, y: number, age: number, clock: number, f: Font, jobs: Job[], intro: Intro) {
  const st = l.style, row = l.rows[i]
  if (!row || intro.a <= 0) return
  const { rowH, rowX, rowW, sc } = lay
  const top3 = l.medals && i < 3
  const medal = top3 ? MEDALS[i] : null
  const fresh = age < FLASH
  const p = fresh ? ease(age / 0.5) : 1
  ctx.save()
  // its entrance on air, then: a new row slides in from the right and fades in
  const rcx = rowX + rowW / 2, rcy = y + rowH / 2
  ctx.globalAlpha *= intro.a
  if (intro.dx || intro.dy) ctx.translate(intro.dx, intro.dy)
  if (intro.s !== 1) { ctx.translate(rcx, rcy); ctx.scale(intro.s, intro.s); ctx.translate(-rcx, -rcy) }
  const slide = fresh && p < 1 ? (1 - p) * 70 : 0
  if (fresh && p < 1) { ctx.translate(slide, 0); ctx.globalAlpha *= p }
  const tf = { a: intro.a * (fresh && p < 1 ? p : 1), dx: intro.dx + slide, dy: intro.dy, s: intro.s, ox: rcx, oy: rcy }
  const r = st.rowStyle === 'pills' ? rowH / 2 : st.rowStyle === 'cards' ? Math.min(st.radius, rowH / 2) : 0
  const shape = () => { ctx.beginPath(); ctx.roundRect(rowX, y, rowW, rowH, r) }

  // background
  const rowPaint = (alpha: number) => {
    if (st.rowFill !== 'linear') return rgba(st.row, alpha)
    const g = ctx.createLinearGradient(rowX, 0, rowX + rowW, 0)
    g.addColorStop(0, rgba(st.row, alpha)); g.addColorStop(1, rgba(st.row2 ?? st.accent, alpha))
    return g
  }
  if (st.rowStyle === 'flat') {
    if (l.zebra && i % 2 === 1 && st.rowA > 0) { ctx.fillStyle = rowPaint(Math.min(1, st.rowA * 0.8)); ctx.fillRect(rowX, y, rowW, rowH) }
    else if (st.rowFill === 'linear' && st.rowA > 0) { ctx.fillStyle = rowPaint(st.rowA); ctx.fillRect(rowX, y, rowW, rowH) }
    if (l.theme === 'minimal' || st.rowA === 0) { ctx.fillStyle = rgba(st.line, 0.22); ctx.fillRect(rowX, y + rowH - 1, rowW, 1) }
    else if (i < lay.shown - 1) { ctx.fillStyle = rgba(st.line, 0.6); ctx.fillRect(rowX, y + rowH - 1, rowW, 1) }
  } else {
    shape()
    ctx.fillStyle = rowPaint(Math.min(1, st.rowA * (l.zebra && i % 2 === 1 ? 0.7 : 1)))
    ctx.fill()
  }
  if (st.rowBorder) {
    ctx.save()
    if (st.rowStyle === 'flat') { ctx.beginPath(); ctx.rect(rowX + 0.5, y + 0.5, rowW - 1, rowH - 1) } else shape()
    ctx.strokeStyle = rgba(st.line, 0.9)
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.restore()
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
  l.columns.forEach((_, ci) => {
    const b = lay.cols[ci], text = row[ci] ?? ''
    if (!text) return
    const amount = isAmountColumn(l, ci)
    const role = amount ? 'amount' : ci === 0 ? 'name' : 'cell'
    const lk = l.looks?.[role], a = alignOf(l, role, ci)
    if (lk) {
      jobs.push({ look: lk, key: `${l.id}|r${i}c${ci}`, text: fitLook(ctx, lk, sc, text, b.w), x: b.x, cy: cy + 1, w: b.w, align: a, ...tf })
      return
    }
    ctx.font = ci === 0 ? f(i === 0 && l.medals ? 21 : 20, 700) : amount ? f(20, 800) : f(17, 500)
    ctx.fillStyle = amount ? st.accent : ci === 0 ? st.text : rgba(st.text, 0.78)
    if (amount && l.theme === 'neon') { ctx.shadowColor = rgba(st.accent, 0.7); ctx.shadowBlur = 10 }
    shadow()
    fillAligned(ctx, fit(ctx, text, b.w), b.x, b.w, cy + 1, a)
    ctx.shadowColor = 'transparent'
  })
  ctx.restore()
}

/** a long list rolling upwards through the visible rows, softly faded at the top and bottom */
function drawRolling(ctx: CanvasRenderingContext2D, l: TableLayer, lay: Layout, k: number, clock: number, ages: number[], f: Font, o: TableDrawOptions) {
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
  const jobs: Job[] = []
  for (let j = 0; j <= lay.shown + 1; j++) {
    const i = (first + j) % n
    const y = lay.bodyTop + (first + j) * unit - offset
    drawRow(cx, l, lay, i, y, ages[i], clock, f, jobs, introOf(l, Math.max(0, j - 1), o.t))
  }
  // styled texts into this canvas too (its pixels: design units × k, from the top of the rows)
  if (jobs.length) { cx.setTransform(1, 0, 0, 1, 0, 0); flushText(cx, jobs.map(j => ({ ...j, key: j.key + '|roll' })), 0, -lay.bodyTop * k, k, lay.sc, l, clock, o) }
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
