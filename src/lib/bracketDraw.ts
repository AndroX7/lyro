import type { BracketLayer } from '../types'
import { bracketSize, championOf, resolve, roundTitle, type Match, type Who } from './bracket'
import { layerX, layerY } from './geometry'

/**
 * Laying out and drawing a bracket. Everything is laid out in design units (a match card is 220 ×
 * 56) and drawn scaled to fit the layer's box, so resizing the layer scales it like a picture.
 *
 *  - rounds are columns; a match sits halfway between the two it is fed by, joined by elbow lines
 *  - double elimination: the upper bracket on top, the lower bracket under it, the grand final(s)
 *    to the right between the two finals; `view` can show only one of the halves
 *  - first-round matches decided by a bye are not drawn (the player simply waits in round 2)
 *  - a match being played has an accent edge, the winner's row is highlighted, the loser dimmed
 */

const CW = 220, CH = 56, ROW = CH / 2, GAP_Y = 18, GAP_X = 56, HEAD = 34, TITLE = 64, SECTION = 34, PAD = 16

export interface Card { m: Match; x: number; y: number }
interface Line { pts: [number, number][]; on: boolean }
interface Label { x: number; y: number; text: string; kind: 'round' | 'section' | 'title' }

export interface BracketLayout { w: number; h: number; cards: Card[]; lines: Line[]; labels: Label[]; champion: number | null; finalId: string; nums: Map<string, number> }

const layouts = new WeakMap<BracketLayer, BracketLayout>()

export function layoutOf(l: BracketLayer): BracketLayout {
  const hit = layouts.get(l)
  if (hit) return hit
  const ms = resolve(l)
  const byId = new Map(ms.map(m => [m.id, m]))
  const P = bracketSize(l.players.length), k = Math.log2(P)
  const double = l.format === 'double' && k >= 2
  const showUpper = !double || l.view !== 'lower', showLower = double && l.view !== 'upper'
  const cards: Card[] = [], lines: Line[] = [], labels: Label[] = []
  const pos = new Map<string, { x: number; y: number }>()
  let top = PAD
  if (l.title.trim()) { labels.push({ x: PAD, y: top + 26, text: l.title.trim(), kind: 'title' }); top += TITLE }

  const colX = (c: number) => PAD + c * (CW + GAP_X)
  /** a round decided entirely by byes is not drawn and takes no column */
  const empty = (side: 'W' | 'L', r: number) => ms.every(m => m.side !== side || m.round !== r || m.walkover)
  const unit = CH + GAP_Y

  // ---- upper bracket (or the single-elimination one)
  let upperBottom = top, upperCols = 0
  if (showUpper) {
    if (double) { labels.push({ x: PAD, y: top + 18, text: 'UPPER BRACKET', kind: 'section' }); top += SECTION }
    const y0 = top + HEAD
    let col = 0
    for (let r = 1; r <= k; r++) {
      const n = P >> r
      const skip = empty('W', r)
      if (!skip) labels.push({ x: colX(col), y: top + 18, text: roundTitle('W', r, k, double), kind: 'round' })
      for (let i = 0; i < n; i++) {
        const id = `W${r}-${i}`
        const y = r === 1 ? y0 + i * unit : (pos.get(`W${r - 1}-${2 * i}`)!.y + pos.get(`W${r - 1}-${2 * i + 1}`)!.y) / 2
        pos.set(id, { x: colX(col), y })
      }
      if (!skip) col++
    }
    upperCols = col
    upperBottom = y0 + (P / 2) * unit - GAP_Y
    const p3 = byId.get('P3')
    if (p3) {
      const fin = pos.get(`W${k}-0`)!
      const y = Math.max(upperBottom + HEAD + 10, fin.y + CH + HEAD + 24)
      labels.push({ x: fin.x, y: y - 12, text: roundTitle('P3', 1, k, false), kind: 'round' })
      pos.set('P3', { x: fin.x, y })
      upperBottom = Math.max(upperBottom, y + CH)
    }
  }

  // ---- lower bracket
  let lowerCols = 0
  if (showLower) {
    let t = showUpper ? upperBottom + 40 : top
    labels.push({ x: PAD, y: t + 18, text: 'LOWER BRACKET', kind: 'section' }); t += SECTION
    const y0 = t + HEAD
    const R = 2 * k - 2
    let col = 0
    for (let r = 1; r <= R; r++) {
      const skip = empty('L', r)
      if (!skip) labels.push({ x: colX(col), y: t + 18, text: roundTitle('L', r, R, true), kind: 'round' })
      for (let i = 0; byId.has(`L${r}-${i}`); i++) {
        const id = `L${r}-${i}`
        let y: number
        if (r === 1) y = y0 + i * unit
        else if (r % 2 === 0) y = pos.get(`L${r - 1}-${i}`)!.y // the drop round sits level with its lower-bracket feeder
        else y = (pos.get(`L${r - 1}-${2 * i}`)!.y + pos.get(`L${r - 1}-${2 * i + 1}`)!.y) / 2
        pos.set(id, { x: colX(col), y })
      }
      if (!skip) col++
    }
    lowerCols = col
  }

  // ---- grand finals: right of both halves, between the two finals
  if (double) {
    const col = Math.max(showUpper ? upperCols : 0, showLower ? lowerCols : 0)
    const uf = pos.get(`W${k}-0`), lf = pos.get(`L${2 * k - 2}-0`)
    const gy = uf && lf ? (uf.y + lf.y) / 2 : (uf ?? lf)!.y
    for (const id of ['GF1', 'GF2']) {
      const m = byId.get(id)
      if (!m) continue
      const c = col + (id === 'GF2' ? 1 : 0)
      pos.set(id, { x: colX(c), y: gy })
      labels.push({ x: colX(c), y: gy - 14, text: roundTitle('GF', m.round, 1, true), kind: 'round' })
    }
  }

  for (const m of ms) {
    const p = pos.get(m.id)
    if (!p) continue
    // a match decided by a bye is not shown: the player just waits for the next round
    if (m.walkover) continue
    cards.push({ m, ...p })
  }
  const shown = new Set(cards.map(c => c.m.id))
  // elbow lines from each match to the one its winner moves on to
  for (const c of cards) {
    for (const s of [c.m.a, c.m.b]) {
      if (!('win' in s) || !shown.has(s.win)) continue
      const from = pos.get(s.win)!
      const x0 = from.x + CW, y0 = from.y + CH / 2, x1 = c.x, y1 = c.y + CH / 2
      const mx = x0 + (x1 - x0) / 2
      const src = byId.get(s.win)!
      lines.push({ pts: [[x0, y0], [mx, y0], [mx, y1], [x1, y1]], on: typeof src.winner === 'number' })
    }
  }
  let w = 0, h = 0
  for (const c of cards) { w = Math.max(w, c.x + CW); h = Math.max(h, c.y + CH) }
  for (const lb of labels) if (lb.kind !== 'title') w = Math.max(w, lb.x + 120)
  // the match that decided the tournament (where the champion gets the crown)
  const gf2 = byId.get('GF2')
  const finalId = double ? (gf2 && !gf2.unused ? 'GF2' : 'GF1') : `W${k}-0`
  const out = { w: Math.max(w + PAD, 300), h: h + PAD, cards, lines, labels, champion: championOf(ms), finalId, nums: new Map(ms.map(m => [m.id, m.num])) }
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
function fromText(c: Card, slot: 'a' | 'b', nums: Map<string, number>) {
  const s = c.m[slot]
  if ('lose' in s) return `Loser of ${nums.get(s.lose) ?? '?'}`
  if ('win' in s) return `Winner of ${nums.get(s.win) ?? '?'}`
  return 'TBD'
}

function rgba(hex: string, a: number) {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16) || 0
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`
}

/** Draw a bracket layer at its place on the overlay. */
export function drawBracketLayer(ctx: CanvasRenderingContext2D, l: BracketLayer, W: number, H: number) {
  const lay = layoutOf(l)
  const X = layerX(l, W), Y = layerY(l, H)
  const k = Math.min(l.w / lay.w, l.h / lay.h)
  const st = l.style
  const nums = lay.nums
  const f = (size: number, weight = 500) => `${weight} ${size}px "${st.font}", Inter, system-ui, sans-serif`
  ctx.save()
  ctx.translate(X + (l.w - lay.w * k) / 2, Y + (l.h - lay.h * k) / 2)
  ctx.scale(k, k)
  ctx.textBaseline = 'middle'

  // lines first, under the cards; the path a winner has taken in the accent colour
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const on of [false, true]) {
    ctx.strokeStyle = on ? rgba(st.accent, 0.85) : st.line
    ctx.lineWidth = on ? 2.5 : 2
    ctx.beginPath()
    for (const ln of lay.lines) {
      if (ln.on !== on) continue
      const [[x0, y0], [mx], [, y1], [x1]] = ln.pts
      const r = Math.min(8, Math.abs(y1 - y0) / 2, (x1 - x0) / 4)
      const dir = Math.sign(y1 - y0)
      ctx.moveTo(x0, y0)
      if (dir === 0) { ctx.lineTo(x1, y1); continue }
      ctx.lineTo(mx - r, y0)
      ctx.quadraticCurveTo(mx, y0, mx, y0 + dir * r)
      ctx.lineTo(mx, y1 - dir * r)
      ctx.quadraticCurveTo(mx, y1, mx + r, y1)
      ctx.lineTo(x1, y1)
    }
    ctx.stroke()
  }

  for (const lb of lay.labels) {
    if (lb.kind === 'title') { ctx.font = f(30, 800); ctx.fillStyle = st.text }
    else if (lb.kind === 'section') { ctx.font = f(13, 800); ctx.fillStyle = st.accent }
    else { ctx.font = f(12, 700); ctx.fillStyle = st.muted }
    ctx.fillText(lb.kind === 'round' ? lb.text.toUpperCase() : lb.text, lb.x, lb.y)
  }

  for (const c of lay.cards) drawCard(ctx, l, c, c.m.id === lay.finalId ? lay.champion : null, nums, f)
  ctx.restore()
}

function drawCard(ctx: CanvasRenderingContext2D, l: BracketLayer, c: Card, crowned: number | null, nums: Map<string, number>, f: (s: number, w?: number) => string) {
  const st = l.style, m = c.m
  const { x, y } = c
  const dim = m.unused
  ctx.save()
  if (dim) ctx.globalAlpha *= 0.35
  // card with a soft shadow
  ctx.shadowColor = 'rgba(0,0,0,.35)'
  ctx.shadowBlur = 10
  ctx.shadowOffsetY = 3
  ctx.fillStyle = st.card
  ctx.beginPath()
  ctx.roundRect(x, y, CW, CH, 7)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  // match number to the left
  ctx.font = f(11, 600)
  ctx.fillStyle = st.muted
  ctx.textAlign = 'right'
  ctx.fillText(String(m.num), x - 7, y + CH / 2)
  ctx.textAlign = 'left'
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
    const won = m.winner !== null && m.winner === p && typeof p === 'number'
    const lost = m.winner !== null && !won
    if (won) {
      // the winner's row, lit
      ctx.fillStyle = rgba(st.accent, 0.16)
      ctx.beginPath()
      ctx.roundRect(x + (m.ready ? 4 : 0), ry, CW - 36 - (m.ready ? 4 : 0), ROW, row === 0 ? [7, 0, 0, 0] : [0, 0, 0, 7])
      ctx.fill()
    }
    // seed
    ctx.font = f(10.5, 600)
    ctx.fillStyle = st.muted
    ctx.textAlign = 'center'
    if (typeof p === 'number') ctx.fillText(String(p + 1), x + 16, cy)
    ctx.textAlign = 'left'
    // name (or where it comes from)
    const known = typeof p === 'number' || p === 'bye'
    ctx.font = known ? f(13.5, won ? 800 : 600) : f(12, 500)
    ctx.fillStyle = !known || p === 'bye' ? rgba(st.muted, 0.8) : lost ? rgba(st.text, 0.45) : st.text
    const label = known ? name(l, p) : fromText(c, slot, nums)
    const crown = won && p === crowned
    const shownName = fit(ctx, label, CW - 36 - 30 - (crown ? 18 : 0))
    ctx.fillText(shownName, x + 30, cy + 0.5)
    // the champion's crown, in the deciding final
    if (crown) drawCrown(ctx, x + 30 + ctx.measureText(shownName).width + 12, cy, st.accent)
    // score box
    ctx.fillStyle = won ? st.accent : rgba(st.text, 0.06)
    ctx.beginPath()
    ctx.roundRect(x + CW - 36, ry, 36, ROW, row === 0 ? [0, 7, 0, 0] : [0, 0, 7, 0])
    ctx.fill()
    if (score != null || m.winner !== null) {
      ctx.font = f(13.5, 800)
      ctx.textAlign = 'center'
      ctx.fillStyle = won ? '#ffffff' : lost ? rgba(st.text, 0.45) : st.text
      ctx.fillText(score != null ? String(score) : won ? 'W' : '–', x + CW - 18, cy + 0.5)
      ctx.textAlign = 'left'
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
  const lay = layoutOf(l)
  const k = Math.min(l.w / lay.w, l.h / lay.h)
  const ox = layerX(l, W) + (l.w - lay.w * k) / 2, oy = layerY(l, H) + (l.h - lay.h * k) / 2
  const x = (px - ox) / k, y = (py - oy) / k
  for (const c of lay.cards) {
    if (x >= c.x && x <= c.x + CW && y >= c.y && y <= c.y + CH) return { id: c.m.id, row: y < c.y + ROW ? 1 : 2 }
  }
  return null
}
