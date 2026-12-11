import type { Asset, BracketLayer } from '../types'
import { bracketSize, championOf, formatMatchDate, logoOf, matchBo, matchInfo, resolve, roundTitle, type Match, type Who } from './bracket'
import { layerX, layerY } from './geometry'
import { assetFrame } from './media'
import { DIM, REVEAL, TRAVEL, clamp01, easeInOut, pathUpTo, pointAlong, sinceChange } from './bracketAnim'

/**
 * Laying out and drawing a bracket. Everything is laid out in design units and drawn scaled to fit
 * the layer's box, so resizing the layer scales it like a picture.
 *
 *  - rounds follow each other along the main axis (left → right, or bottom → top when vertical, the
 *    final on top); a
 *    match sits halfway between the two it is fed by, joined by elbow lines
 *  - double elimination: the upper bracket first, the lower bracket beside it on the cross axis, the
 *    grand final(s) after both, between the two finals; `view` can show only one of the halves
 *  - first-round matches decided by a bye are not drawn (the player simply waits in round 2)
 *  - two designs: classic (compact two-row cards) and esports (match label + date above, time on
 *    the side, team logo, big team name and a separate score box)
 *
 * The layout is computed on a logical (main, cross) grid and mapped to x / y by the orientation.
 */

const TITLE = 64, SECTION = 34, PAD = 16

/** sizes of one match block (header + optional time column + the two team rows) */
interface Metrics {
  design: BracketLayer['design']
  /** the rows' area */
  cw: number
  ch: number
  /** above the rows: match label and date */
  head: number
  /** left of the rows: the match time, written sideways (esports) */
  left: number
  rowH: number
  rowGap: number
  /** esports row parts */
  logo: number
  nameW: number
  scoreGap: number
  scoreW: number
  /** classic: a logo before the name when any team has one */
  logos: boolean
  gapMain: number
  gapCross: number
}

function metricsOf(l: BracketLayer): Metrics {
  const infos = Object.values(l.info)
  const anyTime = infos.some(i => i.time)
  const anyInfo = l.bestOf > 0 || infos.some(i => i.date || i.time || i.bo)
  const logos = Object.keys(l.logos).length > 0
  if (l.design === 'esports') {
    const rowH = 56, logo = 56, nameW = 168, scoreGap = 6, scoreW = 52
    return {
      design: 'esports', rowH, rowGap: 6, logo, nameW, scoreGap, scoreW, logos,
      cw: logo + 2 + nameW + scoreGap + scoreW, ch: rowH * 2 + 6, head: 30, left: anyTime ? 30 : 0,
      gapMain: 64, gapCross: 34,
    }
  }
  return {
    design: 'classic', rowH: 28, rowGap: 0, logo: 0, nameW: 0, scoreGap: 0, scoreW: 36, logos,
    cw: 220, ch: 56, head: anyInfo ? 18 : 0, left: 0, gapMain: 56, gapCross: 18,
  }
}

export interface Card { m: Match; x: number; y: number }
/** a winner moves on from `from` to `to`, into its row `slot` */
interface Link { from: Card; to: Card; slot: 'a' | 'b' }
interface Label { x: number; y: number; text: string; kind: 'round' | 'section' | 'title'; /** sits right above a row of blocks (vertical) */ above?: boolean }

export interface BracketLayout {
  w: number
  h: number
  cards: Card[]
  links: Link[]
  vertical: boolean
  labels: Label[]
  champion: number | null
  finalId: string
  nums: Map<string, number>
  mx: Metrics
}

const layouts = new WeakMap<BracketLayer, BracketLayout>()

export function layoutOf(l: BracketLayer): BracketLayout {
  const hit = layouts.get(l)
  if (hit) return hit
  const mx = metricsOf(l)
  const vertical = l.orient === 'vertical'
  const bw = mx.left + mx.cw, bh = mx.head + mx.ch
  // a block's extent along the main axis (rounds) and the cross axis (matches of a round)
  const mainSize = vertical ? bh : bw, crossSize = vertical ? bw : bh
  const gapMain = mx.gapMain + (vertical ? 24 : 0)
  // (main, cross) → (x, y)
  const at = (m: number, c: number) => (vertical ? { x: c, y: m } : { x: m, y: c })

  const ms = resolve(l)
  const byId = new Map(ms.map(m => [m.id, m]))
  const P = bracketSize(l.players.length), k = Math.log2(P)
  const double = l.format === 'double' && k >= 2
  const showUpper = !double || l.view !== 'lower', showLower = double && l.view !== 'upper'
  const cards: Card[] = [], links: Link[] = [], labels: Label[] = []
  /** logical position of each match block: m = main axis, c = cross axis */
  const pos = new Map<string, { m: number; c: number }>()
  const label = (m: number, c: number, text: string, kind: Label['kind'], above = false) => labels.push({ ...at(m, c), text, kind, above })

  let top = PAD
  if (l.title.trim()) { labels.push({ x: PAD, y: top + 26, text: l.title.trim(), kind: 'title' }); top += TITLE }
  // horizontal: the title pushes everything down = the cross axis; vertical: the main axis
  const mainStart = (vertical ? top : PAD) + (vertical ? (double ? SECTION : 0) + 24 : 0)
  let crossTop = vertical ? PAD : top
  /** round titles: above a column (horizontal) or before a row (vertical) */
  const HEAD = vertical ? 0 : 34
  const colM = (c: number) => mainStart + c * (mainSize + gapMain)
  const roundLabel = (col: number, crossStart: number, text: string) => {
    if (vertical) label(colM(col) - 14, crossStart, text, 'round', true)
    else label(colM(col), crossStart + 18, text, 'round')
  }
  /** a label right before a single block (finals, 3rd place) */
  const cardLabel = (p: { m: number; c: number }, text: string) => {
    if (vertical) label(p.m - 14, p.c, text, 'round', true)
    else label(p.m, p.c - 12, text, 'round')
  }
  const sectionLabel = (crossStart: number, text: string) => {
    if (vertical) label(top + 18, crossStart, text, 'section')
    else label(PAD, crossStart + 18, text, 'section')
  }
  /** a round decided entirely by byes is not drawn and takes no column */
  const empty = (side: 'W' | 'L', r: number) => ms.every(m => m.side !== side || m.round !== r || m.walkover)
  const unit = crossSize + mx.gapCross

  // ---- upper bracket (or the single-elimination one)
  let upperEnd = crossTop, upperCols = 0
  if (showUpper) {
    if (double) { sectionLabel(crossTop, 'UPPER BRACKET'); if (!vertical) crossTop += SECTION }
    const c0 = crossTop + HEAD
    let col = 0
    for (let r = 1; r <= k; r++) {
      const n = P >> r
      const skip = empty('W', r)
      if (!skip) roundLabel(col, crossTop, roundTitle('W', r, k, double))
      for (let i = 0; i < n; i++) {
        const id = `W${r}-${i}`
        const c = r === 1 ? c0 + i * unit : (pos.get(`W${r - 1}-${2 * i}`)!.c + pos.get(`W${r - 1}-${2 * i + 1}`)!.c) / 2
        pos.set(id, { m: colM(col), c })
      }
      if (!skip) col++
    }
    upperCols = col
    upperEnd = c0 + (P / 2) * unit - mx.gapCross
    const p3 = byId.get('P3')
    if (p3) {
      const fin = pos.get(`W${k}-0`)!
      const c = Math.max(upperEnd + 44, fin.c + crossSize + 58)
      const p = { m: fin.m, c }
      pos.set('P3', p)
      cardLabel(p, roundTitle('P3', 1, k, false))
      upperEnd = Math.max(upperEnd, c + crossSize)
    }
  }

  // ---- lower bracket, beside the upper one on the cross axis
  let lowerCols = 0
  if (showLower) {
    let t = showUpper ? upperEnd + 40 : crossTop
    sectionLabel(t, 'LOWER BRACKET')
    if (!vertical) t += SECTION
    const c0 = t + HEAD
    const R = 2 * k - 2
    let col = 0
    for (let r = 1; r <= R; r++) {
      const skip = empty('L', r)
      if (!skip) roundLabel(col, t, roundTitle('L', r, R, true))
      for (let i = 0; byId.has(`L${r}-${i}`); i++) {
        const id = `L${r}-${i}`
        let c: number
        if (r === 1) c = c0 + i * unit
        else if (r % 2 === 0) c = pos.get(`L${r - 1}-${i}`)!.c // the drop round sits level with its lower-bracket feeder
        else c = (pos.get(`L${r - 1}-${2 * i}`)!.c + pos.get(`L${r - 1}-${2 * i + 1}`)!.c) / 2
        pos.set(id, { m: colM(col), c })
      }
      if (!skip) col++
    }
    lowerCols = col
  }

  // ---- grand finals: after both halves, between the two finals
  if (double) {
    const col = Math.max(showUpper ? upperCols : 0, showLower ? lowerCols : 0)
    const uf = pos.get(`W${k}-0`), lf = pos.get(`L${2 * k - 2}-0`)
    const gc = uf && lf ? (uf.c + lf.c) / 2 : (uf ?? lf)!.c
    for (const id of ['GF1', 'GF2']) {
      const m = byId.get(id)
      if (!m) continue
      const p = { m: colM(col + (id === 'GF2' ? 1 : 0)), c: gc }
      pos.set(id, p)
      cardLabel(p, roundTitle('GF', m.round, 1, true))
    }
  }

  for (const m of ms) {
    const p = pos.get(m.id)
    // a match decided by a bye is not shown: the player just waits for the next round
    if (!p || m.walkover) continue
    cards.push({ m, ...at(p.m, p.c) })
  }
  // links from each match to the one its winner moves on to (drawn from the rows, see linkPath)
  const cardOf = new Map(cards.map(c => [c.m.id, c]))
  for (const c of cards) {
    for (const slot of ['a', 'b'] as const) {
      const s = c.m[slot]
      const from = 'win' in s ? cardOf.get(s.win) : undefined
      if (from) links.push({ from, to: c, slot })
    }
  }
  // vertical brackets grow upwards: the first round at the bottom, the final on top. Laid out top-down
  // above, then mirrored; round titles stay right above their row.
  if (vertical && cards.length) {
    const lo = Math.min(...cards.map(c => c.y)), hi = Math.max(...cards.map(c => c.y + bh))
    const flip = (y: number) => lo + hi - y
    for (const c of cards) c.y = flip(c.y + bh)
    for (const lb of labels) if (lb.above) lb.y = flip(lb.y + 14 + bh) - 14
  }
  let w = 0, h = 0
  for (const c of cards) { w = Math.max(w, c.x + bw); h = Math.max(h, c.y + bh) }
  for (const lb of labels) if (lb.kind !== 'title') { w = Math.max(w, lb.x + 150); h = Math.max(h, lb.y + 10) }
  // the match that decided the tournament (where the champion gets the crown)
  const gf2 = byId.get('GF2')
  const finalId = double ? (gf2 && !gf2.unused ? 'GF2' : 'GF1') : `W${k}-0`
  const out = { w: Math.max(w + PAD, 300), h: h + PAD, cards, links, vertical, labels, champion: championOf(ms), finalId, nums: new Map(ms.map(m => [m.id, m.num])), mx }
  layouts.set(l, out)
  return out
}

/** height of a bracket layer drawn `w` px wide */
export const bracketHeightFor = (l: BracketLayer, w: number) => {
  const lay = layoutOf(l)
  return Math.max(40, Math.round(w * lay.h / lay.w))
}

const name = (l: BracketLayer, p: Who) => (typeof p === 'number' ? l.players[p]?.trim() || `Player ${p + 1}` : p === 'bye' ? 'BYE' : '')

/** where the empty slot's player comes from, e.g. "Loser of 5" */
function fromText(c: Card, slot: 'a' | 'b', nums: Map<string, number>, short = false) {
  const s = c.m[slot]
  if ('lose' in s) return short ? `L${nums.get(s.lose) ?? '?'}` : `Loser of ${nums.get(s.lose) ?? '?'}`
  if ('win' in s) return short ? `W${nums.get(s.win) ?? '?'}` : `Winner of ${nums.get(s.win) ?? '?'}`
  return 'TBD'
}

function rgba(hex: string, a: number) {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16) || 0
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`
}

/** lighter / darker version of a colour (amount -1..1) */
function shade(hex: string, amt: number) {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16) || 0
  const f = (v: number) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))
  return `rgb(${f(n >> 16 & 255)},${f(n >> 8 & 255)},${f(n & 255)})`
}

type Font = (size: number, weight?: number, family?: string) => string

/** Draw a bracket layer at its place on the overlay. */
export function drawBracketLayer(ctx: CanvasRenderingContext2D, l: BracketLayer, W: number, H: number, assets: Record<string, Asset> = {}, instant = false) {
  const lay = layoutOf(l)
  const X = layerX(l, W), Y = layerY(l, H)
  const k = Math.min(l.w / lay.w, l.h / lay.h)
  const st = l.style
  const esports = lay.mx.design === 'esports'
  const f: Font = (size, weight = 500, family = st.font) => `${weight} ${size}px "${family}", Inter, system-ui, sans-serif`
  ctx.save()
  ctx.translate(X + (l.w - lay.w * k) / 2, Y + (l.h - lay.h * k) / 2)
  ctx.scale(k, k)
  ctx.textBaseline = 'middle'

  // seconds since each match got its winner (Infinity = settled); drives every animation below
  const ages = new Map(lay.cards.map(c => [c.m.id, sinceChange(`${l.id}:${c.m.id}`, String(c.m.winner ?? ''), instant)]))
  const glowC = esports ? st.win : st.accent
  const neutral = esports ? rgba(st.line, 0.45) : st.line
  const radius = esports ? 3 : 8

  // lines first, under the cards
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const tokens: { link: Link; pts: Pt[]; u: number }[] = []
  for (const link of lay.links) {
    const m = link.from.m
    const decided = typeof m.winner === 'number' && !m.unused
    const wr = decided ? (m.winner === m.p1 ? 0 : 1) : null
    const pts = linkPath(lay, link, wr)
    const age = ages.get(m.id) ?? Infinity
    const u = !decided ? 0 : age < TRAVEL ? easeInOut(age / TRAVEL) : 1
    // the plain line (all of it until the winner has travelled it)
    if (u < 1) stroke(ctx, pts, neutral, esports ? 2 : 2, radius)
    if (decided) {
      // the winner's way, lit, growing behind the travelling token
      ctx.save()
      ctx.shadowColor = rgba(glowC, 0.75)
      ctx.shadowBlur = 10
      stroke(ctx, pathUpTo(pts, u), glowC, 2.6, radius)
      ctx.restore()
      if (u < 1) tokens.push({ link, pts, u })
      // the loser's way stops short, dimmed
      if (!lay.vertical) {
        const [x0] = pts[0], mid = pts[1][0]
        const y = rowMid(lay, link.from, wr === 0 ? 1 : 0)
        stroke(ctx, [[x0, y], [x0 + (mid - x0) * 0.55, y]], rgba(st.line, 0.18 * clamp01(age / DIM)), 2, 0)
      }
    }
  }

  for (const lb of lay.labels) {
    if (lb.kind === 'title') { ctx.font = f(30, 800); ctx.fillStyle = st.text }
    else if (lb.kind === 'section') { ctx.font = f(13, 800); ctx.fillStyle = st.accent }
    else { ctx.font = f(12, 700); ctx.fillStyle = st.muted }
    ctx.fillText(lb.kind === 'round' ? lb.text.toUpperCase() : lb.text, lb.x, lb.y)
  }

  for (const c of lay.cards) {
    const crowned = c.m.id === lay.finalId ? lay.champion : null
    if (esports) drawEsportsCard(ctx, l, lay, c, crowned, assets, f, ages)
    else drawClassicCard(ctx, l, lay, c, crowned, assets, f, ages)
  }
  // winners on their way to the next match, over everything
  for (const t of tokens) {
    const m = t.link.from.m
    const team = typeof m.winner === 'number' ? l.players[m.winner] : undefined
    if (team) drawToken(ctx, l, team, assets[logoOf(l, team) ?? ''], pointAlong(t.pts, t.u), t.u, esports, glowC, f)
  }
  ctx.restore()
}

type Pt = [number, number]

/** the middle of a team row (0 = top) of a block */
const rowMid = (lay: BracketLayout, c: Card, row: 0 | 1) => c.y + lay.mx.head + row * (lay.mx.rowH + lay.mx.rowGap) + lay.mx.rowH / 2

/**
 * The line a winner takes from `link.from` into its row of `link.to`. Horizontal: out of the winner's
 * row (`row`, or the middle while undecided) into the target row; vertical: up from the block's top
 * into the bottom of the next one.
 */
function linkPath(lay: BracketLayout, link: Link, row: 0 | 1 | null): Pt[] {
  const mx = lay.mx, { from, to } = link
  if (lay.vertical) {
    const x0 = from.x + mx.left + mx.cw / 2, y0 = from.y
    const x1 = to.x + mx.left + mx.cw * (link.slot === 'a' ? 0.3 : 0.7), y1 = to.y + mx.head + mx.ch
    const my = (y0 + y1) / 2
    return [[x0, y0], [x0, my], [x1, my], [x1, y1]]
  }
  const x0 = from.x + mx.left + mx.cw, y0 = row == null ? from.y + mx.head + mx.ch / 2 : rowMid(lay, from, row)
  const x1 = to.x + mx.left, y1 = rowMid(lay, to, link.slot === 'a' ? 0 : 1)
  const xm = x0 + (x1 - x0) / 2
  return [[x0, y0], [xm, y0], [xm, y1], [x1, y1]]
}

function stroke(ctx: CanvasRenderingContext2D, pts: Pt[], color: string, width: number, radius: number) {
  if (pts.length < 2) return
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  elbow(ctx, pts, radius)
  ctx.stroke()
}

/** the winner's logo and name, travelling along the line (grows out of the row, lands in the next one) */
function drawToken(ctx: CanvasRenderingContext2D, l: BracketLayer, team: string, logo: Asset | undefined, [x, y]: Pt, u: number, esports: boolean, glow: string, f: Font) {
  const s = u < 0.14 ? 1 - (1 - u / 0.14) ** 3 : u > 0.86 ? 1 - 0.4 * ((u - 0.86) / 0.14) : 1
  const h = esports ? 42 : 26
  const label = esports ? team.toUpperCase() : team
  ctx.save()
  ctx.font = esports ? f(Math.round(h * 0.62), 400, l.style.nameFont) : f(13, 800)
  const tw = Math.min(ctx.measureText(label).width, esports ? 170 : 130)
  const w = h * 0.9 + tw + h * 0.5
  ctx.translate(x, y)
  ctx.scale(s, s)
  ctx.globalAlpha *= Math.min(1, s * 1.4)
  // a glowing pill
  ctx.shadowColor = rgba(glow, 0.9)
  ctx.shadowBlur = 18
  ctx.fillStyle = rgba(l.style.card, 0.96)
  ctx.beginPath()
  ctx.roundRect(-w / 2, -h / 2, w, h, h / 2)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.strokeStyle = glow
  ctx.lineWidth = 2
  ctx.stroke()
  // logo (or a dot in the glow colour)
  const d = h - 10, lx = -w / 2 + 5
  ctx.save()
  ctx.beginPath()
  ctx.arc(lx + d / 2, 0, d / 2, 0, Math.PI * 2)
  ctx.clip()
  if (!drawLogo(ctx, logo, lx, -d / 2, d, d)) { ctx.fillStyle = rgba(glow, 0.85); ctx.fillRect(lx, -d / 2, d, d) }
  ctx.restore()
  ctx.fillStyle = glow
  ctx.shadowColor = rgba(glow, 0.8)
  ctx.shadowBlur = 8
  ctx.fillText(fit(ctx, label, tw), lx + d + h * 0.25, esports ? 2 : 0.5)
  ctx.restore()
}

/** a polyline with rounded corners */
function elbow(ctx: CanvasRenderingContext2D, pts: [number, number][], radius: number) {
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1]
    const r = Math.min(radius, Math.hypot(x1 - x0, y1 - y0) / 2, Math.hypot(x2 - x1, y2 - y1) / 2)
    if (r < 0.5) ctx.lineTo(x1, y1)
    else ctx.arcTo(x1, y1, x2, y2, r)
  }
  const [lx, ly] = pts[pts.length - 1]
  ctx.lineTo(lx, ly)
}

/** "M3 - BO5" and "4 NOV 2026", the time on its own */
function headerTexts(l: BracketLayer, m: Match) {
  const info = matchInfo(l, m.id), bo = matchBo(l, m.id)
  return { label: `M${m.num}${bo ? ` - BO${bo}` : ''}`, date: formatMatchDate(info.date), time: info.time }
}

/** a team logo fitted (contained) in a box */
function drawLogo(ctx: CanvasRenderingContext2D, a: Asset | undefined, x: number, y: number, w: number, h: number) {
  if (!a) return false
  const src = assetFrame(a)
  const iw = a.img.naturalWidth || 1, ih = a.img.naturalHeight || 1
  const s = Math.min(w / iw, h / ih)
  ctx.drawImage(src, x + (w - iw * s) / 2, y + (h - ih * s) / 2, iw * s, ih * s)
  return true
}

/**
 * How a team row looks right now: the loser dims (0..1) after the result, the winner glows (brighter
 * just after winning), and a row whose team is still on its way here fades it in on arrival.
 */
function rowState(m: Match, slot: 'a' | 'b', p: Who, ages: Map<string, number>) {
  const won = m.winner !== null && m.winner === p && typeof p === 'number'
  const lost = m.winner !== null && !won
  const age = ages.get(m.id) ?? Infinity
  const dim = lost ? clamp01(age / DIM) : 0
  const glow = won ? 1 + (age < 1.4 ? 0.9 * (1 - age / 1.4) : 0) : 0
  const src = m[slot]
  const from = 'win' in src ? src.win : 'lose' in src ? src.lose : null
  const srcAge = from ? ages.get(from) ?? Infinity : Infinity
  // a winner arrives at the end of its trip; a loser dropping to the lower bracket once it has dimmed
  const reveal = typeof p === 'number' && from ? clamp01((srcAge - ('win' in src ? TRAVEL : DIM)) / REVEAL) : 1
  return { won, lost, dim, glow, reveal }
}

function drawClassicCard(ctx: CanvasRenderingContext2D, l: BracketLayer, lay: BracketLayout, c: Card, crowned: number | null, assets: Record<string, Asset>, f: Font, ages: Map<string, number>) {
  const st = l.style, m = c.m, mx = lay.mx
  const CW = mx.cw, CH = mx.ch, ROW = mx.rowH
  const x = c.x, y = c.y + mx.head
  ctx.save()
  if (m.unused) ctx.globalAlpha *= 0.35
  // match label and schedule above the card
  if (mx.head) {
    const { label, date, time } = headerTexts(l, m)
    ctx.font = f(10.5, 700)
    ctx.fillStyle = st.muted
    ctx.fillText(label, x + 2, c.y + 8)
    ctx.textAlign = 'right'
    ctx.fillText([date, time].filter(Boolean).join(' · '), x + CW - 2, c.y + 8)
    ctx.textAlign = 'left'
  }
  // card with a soft shadow
  ctx.shadowColor = 'rgba(0,0,0,.35)'
  ctx.shadowBlur = 10
  ctx.shadowOffsetY = 3
  ctx.fillStyle = st.card
  ctx.beginPath()
  ctx.roundRect(x, y, CW, CH, 7)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  // match number to the left (when there is no header showing it)
  if (!mx.head) {
    ctx.font = f(11, 600)
    ctx.fillStyle = st.muted
    ctx.textAlign = 'right'
    ctx.fillText(String(m.num), x - 7, y + CH / 2)
    ctx.textAlign = 'left'
  }
  // being played: an accent edge
  if (m.ready) {
    ctx.fillStyle = st.accent
    ctx.beginPath()
    ctx.roundRect(x, y, 4, CH, [7, 0, 0, 7])
    ctx.fill()
  }
  // the divider between the two rows
  ctx.fillStyle = rgba(st.text, 0.07)
  ctx.fillRect(x + 1, y + ROW - 0.5, CW - 2, 1)

  for (const [row, p, score, slot] of [[0, m.p1, m.res.s1, 'a'], [1, m.p2, m.res.s2, 'b']] as const) {
    const ry = y + row * ROW, cy = ry + ROW / 2
    const { won, lost, dim, glow, reveal } = rowState(m, slot, p, ages)
    const fade = 1 - 0.65 * dim
    if (won) {
      // the winner's row, lit
      ctx.fillStyle = rgba(st.accent, 0.12 + 0.06 * glow)
      ctx.beginPath()
      ctx.roundRect(x + (m.ready ? 4 : 0), ry, CW - 36 - (m.ready ? 4 : 0), ROW, row === 0 ? [7, 0, 0, 0] : [0, 0, 0, 7])
      ctx.fill()
    }
    ctx.save()
    ctx.globalAlpha *= reveal
    // seed
    ctx.font = f(10.5, 600)
    ctx.fillStyle = rgba(st.muted, fade)
    ctx.textAlign = 'center'
    if (typeof p === 'number') ctx.fillText(String(p + 1), x + 16, cy)
    ctx.textAlign = 'left'
    // logo: greyed out for the loser, glowing for the winner
    let nx = x + 30
    if (mx.logos) {
      const a = typeof p === 'number' ? assets[logoOf(l, l.players[p]) ?? ''] : undefined
      ctx.save()
      if (lost) { ctx.globalAlpha *= 1 - 0.6 * dim; if (dim > 0) ctx.filter = `grayscale(${dim})` }
      if (won) { ctx.shadowColor = rgba(st.accent, 0.8); ctx.shadowBlur = 8 * glow }
      drawLogo(ctx, a, nx, ry + 4, ROW - 8, ROW - 8)
      ctx.restore()
      nx += ROW - 2
    }
    // name
    const known = typeof p === 'number' || p === 'bye'
    ctx.font = known ? f(13.5, won ? 800 : 600) : f(12, 500)
    ctx.fillStyle = !known || p === 'bye' ? rgba(st.muted, 0.8) : lost ? rgba(st.text, 0.9 * fade) : st.text
    const label = known ? name(l, p) : fromText(c, slot, lay.nums)
    const crown = won && p === crowned
    const shownName = fit(ctx, label, x + CW - 36 - nx - (crown ? 18 : 0))
    if (won) { ctx.shadowColor = rgba(st.accent, 0.7); ctx.shadowBlur = 6 * glow }
    ctx.fillText(shownName, nx, cy + 0.5)
    ctx.shadowBlur = 0
    // the champion's crown, in the deciding final
    if (crown) drawCrown(ctx, nx + ctx.measureText(shownName).width + 12, cy, st.accent)
    ctx.restore()
    // still on its way here: where it comes from, fading out
    if (reveal < 1) {
      ctx.font = f(12, 500)
      ctx.fillStyle = rgba(st.muted, 0.8 * (1 - reveal))
      ctx.fillText(fromText(c, slot, lay.nums), x + 30, cy + 0.5)
    }
    // score box
    ctx.fillStyle = won ? st.accent : rgba(st.text, 0.06)
    ctx.beginPath()
    ctx.roundRect(x + CW - 36, ry, 36, ROW, row === 0 ? [0, 7, 0, 0] : [0, 0, 7, 0])
    ctx.fill()
    if (score != null || m.winner !== null) {
      ctx.font = f(13.5, 800)
      ctx.textAlign = 'center'
      ctx.fillStyle = won ? '#ffffff' : lost ? rgba(st.text, 0.9 * fade) : st.text
      ctx.fillText(score != null ? String(score) : won ? 'W' : '–', x + CW - 18, cy + 0.5)
      ctx.textAlign = 'left'
    }
  }
  ctx.restore()
}

/** the brushed, diagonal texture of the esports name panels */
function brushed(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.strokeStyle = rgba(color, 0.05)
  ctx.lineWidth = 6
  ctx.beginPath()
  for (let i = -h; i < w; i += 14) { ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + h * 0.9, y) }
  ctx.stroke()
  // a soft sheen from the top
  const g = ctx.createLinearGradient(0, y, 0, y + h)
  g.addColorStop(0, rgba(color, 0.06))
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}

function drawEsportsCard(ctx: CanvasRenderingContext2D, l: BracketLayer, lay: BracketLayout, c: Card, crowned: number | null, assets: Record<string, Asset>, f: Font, ages: Map<string, number>) {
  const st = l.style, m = c.m, mx = lay.mx
  const x0 = c.x + mx.left, y0 = c.y + mx.head
  const { label, date, time } = headerTexts(l, m)
  ctx.save()
  if (m.unused) ctx.globalAlpha *= 0.35

  // header: "M1 - BO5" on the left, the date on the right
  ctx.font = f(15, 800)
  ctx.fillStyle = st.text
  ctx.fillText(label, x0 + 2, c.y + mx.head / 2 - 2)
  if (date) {
    ctx.font = f(15, 700)
    ctx.fillStyle = rgba(st.text, 0.72)
    ctx.textAlign = 'right'
    ctx.fillText(date, x0 + mx.cw - 2, c.y + mx.head / 2 - 2)
    ctx.textAlign = 'left'
  }
  // the time, sideways along the left edge
  if (mx.left && time) {
    ctx.save()
    ctx.translate(c.x + mx.left / 2 - 1, y0 + mx.ch / 2)
    ctx.rotate(-Math.PI / 2)
    ctx.font = f(14, 700)
    ctx.fillStyle = rgba(st.text, 0.75)
    ctx.textAlign = 'center'
    ctx.fillText(time, 0, 0)
    ctx.restore()
  }
  // being played: a thin accent bar down the side
  if (m.ready) {
    ctx.fillStyle = st.accent
    ctx.fillRect(x0 - 5, y0, 3, mx.ch)
  }

  const panel = st.card, panelHi = shade(st.card, 0.06)
  for (const [row, p, score, slot] of [[0, m.p1, m.res.s1, 'a'], [1, m.p2, m.res.s2, 'b']] as const) {
    const ry = y0 + row * (mx.rowH + mx.rowGap)
    const H = mx.rowH
    const { won, lost, dim, glow, reveal } = rowState(m, slot, p, ages)
    const fade = 1 - 0.7 * dim
    const known = typeof p === 'number' || p === 'bye'
    // logo panel: the loser's logo greys out and dims, the winner's glows
    ctx.fillStyle = panel
    ctx.fillRect(x0, ry, mx.logo, H)
    const team = typeof p === 'number' ? l.players[p] : undefined
    ctx.save()
    ctx.globalAlpha *= reveal * (lost ? 1 - 0.65 * dim : 1)
    if (lost && dim > 0) ctx.filter = `grayscale(${dim})`
    if (won) { ctx.shadowColor = rgba(st.win, 0.75); ctx.shadowBlur = 12 * glow }
    const drew = drawLogo(ctx, assets[logoOf(l, team) ?? ''], x0 + 6, ry + 6, mx.logo - 12, H - 12)
    if (!drew && team) {
      // no logo: the team's initials
      ctx.font = f(18, 800)
      ctx.fillStyle = rgba(st.text, 0.5)
      ctx.textAlign = 'center'
      ctx.fillText(team.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase(), x0 + mx.logo / 2, ry + H / 2 + 1)
      ctx.textAlign = 'left'
    }
    ctx.restore()
    // name panel
    const nx = x0 + mx.logo + 2
    ctx.fillStyle = panelHi
    ctx.fillRect(nx, ry, mx.nameW, H)
    brushed(ctx, nx, ry, mx.nameW, H, st.text)
    if (won) {
      // a soft light along the winner's panel
      const g = ctx.createLinearGradient(nx, 0, nx + mx.nameW, 0)
      g.addColorStop(0, rgba(st.win, 0.16 * glow * reveal))
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(nx, ry, mx.nameW, H)
    }
    const crown = won && p === crowned
    ctx.save()
    if (known) {
      ctx.globalAlpha *= reveal
      ctx.font = f(Math.round(H * 0.68), 400, st.nameFont)
      ctx.fillStyle = p === 'bye' ? rgba(st.muted, 0.8) : won ? st.win : lost ? rgba(st.text, fade) : st.text
      if (won) { ctx.shadowColor = rgba(st.win, 0.85); ctx.shadowBlur = 12 * glow }
    } else {
      ctx.font = f(14, 600)
      ctx.fillStyle = rgba(st.muted, 0.9)
    }
    const text = known ? name(l, p).toUpperCase() : fromText(c, slot, lay.nums)
    const shownName = fit(ctx, text, mx.nameW - 24 - (crown ? 20 : 0))
    ctx.fillText(shownName, nx + 12, ry + H / 2 + (known ? 2 : 0))
    ctx.shadowBlur = 0
    if (crown) drawCrown(ctx, nx + 12 + ctx.measureText(shownName).width + 14, ry + H / 2, st.win)
    ctx.restore()
    // still on its way here: where it comes from, fading out
    if (known && reveal < 1) {
      ctx.font = f(14, 600)
      ctx.fillStyle = rgba(st.muted, 0.9 * (1 - reveal))
      ctx.fillText(fromText(c, slot, lay.nums), nx + 12, ry + H / 2)
    }
    // score panel
    const sx = nx + mx.nameW + mx.scoreGap
    ctx.fillStyle = panel
    ctx.fillRect(sx, ry, mx.scoreW, H)
    if (score != null || m.winner !== null) {
      ctx.save()
      ctx.font = f(Math.round(H * 0.72), 400, st.nameFont)
      ctx.fillStyle = lost ? rgba(st.text, fade) : st.text
      if (won) { ctx.shadowColor = rgba(st.win, 0.6); ctx.shadowBlur = 8 * glow }
      ctx.textAlign = 'center'
      ctx.fillText(score != null ? String(score) : won ? 'W' : '–', sx + mx.scoreW / 2, ry + H / 2 + 2)
      ctx.restore()
    }
  }
  ctx.restore()
}

function drawCrown(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x - 7, y + 5)
  ctx.lineTo(x - 7, y - 4)
  ctx.lineTo(x - 3.5, y)
  ctx.lineTo(x, y - 6)
  ctx.lineTo(x + 3.5, y)
  ctx.lineTo(x + 7, y - 4)
  ctx.lineTo(x + 7, y + 5)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/** shorten with an ellipsis to fit `max` px */
function fit(ctx: CanvasRenderingContext2D, s: string, max: number) {
  if (ctx.measureText(s).width <= max) return s
  let t = s
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}

/** Which match and which player row is at overlay point (px, py), for picking a winner on the canvas. */
export function bracketHit(l: BracketLayer, W: number, H: number, px: number, py: number): { id: string; row: 1 | 2 } | null {
  const lay = layoutOf(l), mx = lay.mx
  const k = Math.min(l.w / lay.w, l.h / lay.h)
  const ox = layerX(l, W) + (l.w - lay.w * k) / 2, oy = layerY(l, H) + (l.h - lay.h * k) / 2
  const x = (px - ox) / k, y = (py - oy) / k
  for (const c of lay.cards) {
    const rx = c.x + mx.left, ry = c.y + mx.head
    if (x >= rx && x <= rx + mx.cw && y >= ry && y <= ry + mx.ch) return { id: c.m.id, row: y < ry + mx.rowH + mx.rowGap / 2 ? 1 : 2 }
  }
  return null
}
