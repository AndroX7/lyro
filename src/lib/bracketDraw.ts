import type { Asset, BracketLayer, ImageFx, ImageLayer, SlotLook, TextLayer, TextLook } from '../types'
import { drawWithLook } from './imagefx'
import { bracketSize, championOf, formatMatchDate, logoOf, matchBo, matchInfo, resolve, roundTitle, type Match, type Who } from './bracket'
import { layerX, layerY } from './geometry'
import { assetFrame } from './media'
import { DIM, REVEAL, TRAVEL, animTotal, clamp01, easeInOut, pathUpTo, pointAlong, sinceChange, viewSwitchOf } from './bracketAnim'

/* ---------- replay loop ---------- */

/** seconds a winner's trip to the next match takes (its travel speed: 1 = as designed) */
const tripOf = (l: BracketLayer) => TRAVEL / (l.travelSpeed || 1)
/** seconds between one column of results and the next in the replay */
const stepOf = (l: BracketLayer) => tripOf(l) + REVEAL + 0.25

const decided = (m: Match) => typeof m.winner === 'number' && !m.unused && !m.walkover

/** One replay of the bracket in seconds (0 when it has no results to replay). */
export function bracketLoopLength(l: BracketLayer) {
  if (!l.loop || !l.visible) return 0
  const lay = replayLayout(l)
  let last = -1
  for (const c of lay.cards) if (decided(c.m)) last = Math.max(last, lay.depth.get(c.m.id) ?? 0)
  return last < 0 ? 0 : (last + 1) * stepOf(l) + DIM + Math.max(0, l.loopHold)
}

/**
 * Replay: seconds since each match got its winner, the first column of results first, the next one
 * a step later… then everything resets and it plays again. Negative = not played yet in this replay.
 * A pure function of the clock, so the editor, OBS and exports agree and exports loop seamlessly.
 */
function loopAges(l: BracketLayer, lay: BracketLayout, clock: number) {
  const P = bracketLoopLength(l)
  const t = P > 0 ? ((clock % P) + P) % P : Infinity
  const depth = replayLayout(l).depth
  return new Map(lay.cards.map(c => [c.m.id, decided(c.m) ? t - (depth.get(c.m.id) ?? 0) * stepOf(l) : Infinity]))
}

/**
 * The layout the replay is timed on: the whole bracket's. A split bracket's two elements each show only
 * their half, but replay round by round on the same clock, so they stay in step (and loop together).
 */
const wholes = new WeakMap<BracketLayer, BracketLayout>()
function replayLayout(l: BracketLayer): BracketLayout {
  if (!l.split || l.view === 'all') return layoutOf(l)
  let w = wholes.get(l)
  if (!w) { w = build({ ...l, view: 'all', split: '' }, 0, 0); wholes.set(l, w) }
  return w
}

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
 *  - four designs: classic (compact two-row cards), esports (match label + date above, time on
 *    the side, team logo, big team name and a separate score box), broadcast (navy cards with a cyan
 *    edge, a title banner on top and a note strip under it) and neon (blue → magenta chevron plates)
 *
 * The layout is computed on a logical (main, cross) grid and mapped to x / y by the orientation.
 */

const TITLE = 64, SECTION = 34, PAD = 16
/** broadcast: the title banner (with the space under it) and the note strip under the bracket */
const BANNER = 104, FOOT = 42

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
  /** the design's own row height (esports sizes its text by it: a taller card keeps the text's size) */
  textRow: number
}

/* ---------- team names: their size per design, their style, how wide they are ---------- */

/** the team names' size in each design (design units): a custom name style keeps it */
export const NAME_SIZE: Record<BracketLayer['design'], number> = { classic: 13.5, esports: 38, broadcast: 14, neon: 17 }

/** The design's own look of the team names, as a text box look: where a custom name style starts. */
export function defaultNameLook(l: BracketLayer): TextLook {
  const st = l.style, d = l.design
  return {
    font: d === 'esports' ? st.nameFont : st.font, weight: d === 'esports' ? 400 : d === 'broadcast' ? 800 : d === 'neon' ? 700 : 600, bold: false,
    size: NAME_SIZE[d], track: 0, upper: d === 'esports' || d === 'broadcast', fill: 'solid', c1: st.text, c2: st.accent,
    glow: false, glowC: d === 'esports' ? st.win : st.accent, glowB: 10,
    stroke: (st.outlineW ?? 0) > 0, strokeC: st.outlineC, strokeW: Math.max(1, st.outlineW ?? 0), fx: 'none', fxSpeed: 2, fxC: st.accent,
  }
}

const lookFont = (k: TextLook, size: number) => `${k.bold ? Math.max(k.weight, 700) : k.weight} ${size}px "${k.font}", Inter, system-ui, sans-serif`

/** a team name's font in its design (no custom style): the widest weight it is drawn with */
function designNameFont(l: BracketLayer) {
  const st = l.style, size = NAME_SIZE[l.design] * textScale(l)
  if (l.design === 'esports') return `400 ${size}px "${st.nameFont}", Inter, system-ui, sans-serif`
  return `${l.design === 'classic' || l.design === 'broadcast' ? 800 : 700} ${size}px "${st.font}", Inter, system-ui, sans-serif`
}

/** fonts finishing loading change how wide names are: layouts that fit the names are measured again */
let fontEpoch = 0
const fontWaiters = new Set<() => void>()
/** called once a name font that was still loading is in (the layouts are measured again by then) */
export const onNameFontLoaded = (f: () => void) => { fontWaiters.add(f); return () => { fontWaiters.delete(f) } }
const loading = new Set<string>()
/** Is this font there to measure with? If not, it is loaded, and fitted layouts are measured again after. */
function fontReady(font: string) {
  const fs = typeof document !== 'undefined' ? document.fonts : undefined
  if (!fs || fs.check(font)) return true
  if (!loading.has(font)) {
    loading.add(font)
    fs.load(font).then(() => { fontEpoch++; for (const f of fontWaiters) f() }, () => {}).finally(() => loading.delete(font))
  }
  return false
}

let measurer: CanvasRenderingContext2D | null = null
/** How wide the longest team name is drawn (design units), with the room a crown needs. */
function namesWidth(l: BracketLayer) {
  measurer ??= document.createElement('canvas').getContext('2d')
  const g = measurer
  if (!g) return 0
  const lk = l.nameLook
  const upper = lk ? lk.upper : l.design === 'esports' || l.design === 'broadcast'
  g.font = lk ? lookFont(lk, NAME_SIZE[l.design] * textScale(l)) : designNameFont(l)
  // still loading: measured with the fallback for now, again once it is in
  fontReady(g.font)
  let w = 0
  for (const p of l.players) {
    const t = upper ? p.trim().toUpperCase() : p.trim()
    w = Math.max(w, g.measureText(t).width + (lk ? lk.track * [...t].length : 0))
  }
  return Math.ceil(w) + 20
}

function designMetrics(l: BracketLayer, dm: number, dc: number): Omit<Metrics, 'textRow'> {
  const infos = Object.values(l.info)
  // fitted cards: the name area as wide as the longest name (within limits: a slot still to be decided
  // keeps room for "Winner of 12", a very long name is shortened with …)
  const fit = l.fitNames ? namesWidth(l) : 0
  const room = (own: number, min: number) => (fit ? Math.max(min, Math.min(own * 3, fit)) - own : 0)
  const anyTime = infos.some(i => i.time)
  const anyInfo = l.bestOf > 0 || infos.some(i => i.date || i.time || i.bo)
  const logos = Object.keys(l.logos).length > 0
  if (l.design === 'broadcast') {
    return {
      design: 'broadcast', rowH: 36, rowGap: 0, logo: 30, nameW: 0, scoreGap: 0, scoreW: 34, logos,
      cw: 272 + room(176, 96), ch: 72, head: anyInfo ? 18 : 0, left: 0, gapMain: 70 + dm, gapCross: 30 + dc,
    }
  }
  if (l.design === 'neon') {
    return {
      design: 'neon', rowH: 40, rowGap: 4, logo: 30, nameW: 0, scoreGap: 0, scoreW: 72, logos,
      cw: 304 + room(175, 104), ch: 84, head: anyInfo ? 24 : 0, left: 0, gapMain: 66 + dm, gapCross: 28 + dc,
    }
  }
  if (l.design === 'esports') {
    const rowH = 56, logo = 56, nameW = 168 + room(144, 96), scoreGap = 6, scoreW = 52
    return {
      design: 'esports', rowH, rowGap: 6, logo, nameW, scoreGap, scoreW, logos,
      cw: logo + 2 + nameW + scoreGap + scoreW, ch: rowH * 2 + 6, head: 30, left: anyTime ? 30 : 0,
      gapMain: 64 + dm, gapCross: 34 + dc,
    }
  }
  return {
    design: 'classic', rowH: 28, rowGap: 0, logo: 0, nameW: 0, scoreGap: 0, scoreW: 36, logos,
    cw: 220 + room(logos ? 128 : 154, 90), ch: 56, head: anyInfo ? 18 : 0, left: 0, gapMain: 56 + dm, gapCross: 18 + dc,
  }
}

/** the text inside the cards (names, scores, schedule) at the bracket's text size */
const textScale = (l: BracketLayer) => l.textScale ?? 1

/**
 * A match block's sizes: the design's own, with the bracket's card size and text size. The card width
 * and height scale the cards' boxes (the text keeps its size); the text size scales what holds text
 * (the score column, the schedule above and beside the rows) along with it, and the rows never get
 * shorter than their text needs (a long name is shortened with … instead, as before).
 */
function metricsOf(l: BracketLayer, dm = 0, dc = 0): Metrics {
  const m = designMetrics(l, dm, dc)
  const ts = textScale(l), cw = l.cardW ?? 1, chs = Math.max(l.cardH ?? 1, ts)
  const scoreW = m.scoreW * ts
  const rowH = m.rowH * chs, rowGap = m.rowGap * chs, logo = m.logo * chs
  // the score column and the logo (as tall as its row) take their own extra room, not the name's
  const width = m.cw * cw + (scoreW - m.scoreW) + (logo - m.logo)
  return {
    ...m, rowH, rowGap, logo, scoreW, cw: width, ch: m.ch * chs, head: m.head * ts, left: m.left * ts, textRow: m.rowH,
    // esports: the name plate takes what the logo, the gap and the score leave
    nameW: m.nameW ? Math.max(40, width - logo - 2 - m.scoreGap - scoreW) : 0,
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
  /** per match: its column along the rounds (0 = first), for the replay loop */
  depth: Map<string, number>
  /** broadcast: the title banner and the note strip (their top and height) */
  banner: { y: number; h: number } | null
  footer: { y: number; h: number } | null
  /** fonts loaded when it was measured (for cards fitted to the names) */
  epoch: number
}

const layouts = new WeakMap<BracketLayer, BracketLayout>()

/**
 * The bracket's layout. Stretched (sx / sy > 1), the gaps between rounds and between matches grow until it
 * fills the wider / taller shape; cards and text keep their size. Sizes are linear in the two gaps, so two
 * probe layouts give the gaps to use (and one more step absorbs what is not quite linear: labels, 3rd place).
 */
export function layoutOf(l: BracketLayer): BracketLayout {
  const hit = layouts.get(l)
  if (hit && (!l.fitNames || hit.epoch === fontEpoch)) return hit
  const sx = l.sx ?? 1, sy = l.sy ?? 1
  const base = baseOf(l)
  let out = base.lay
  if (sx > 1.001 || sy > 1.001) {
    const tw = out.w * sx, th = out.h * sy
    const { wm, wc, hm, hc } = base.slopes()
    let dm = 0, dc = 0, cur = out
    for (let i = 0; i < 2; i++) {
      const ew = tw - cur.w, eh = th - cur.h
      // close enough: no second pass
      if (i && Math.abs(ew) < 0.5 && Math.abs(eh) < 0.5) break
      const det = wm * hc - wc * hm
      if (Math.abs(det) < 1e-6) break
      dm = Math.max(0, dm + (ew * hc - wc * eh) / det)
      dc = Math.max(0, dc + (wm * eh - ew * hm) / det)
      cur = build(l, dm, dc)
    }
    out = cur
  }
  layouts.set(l, out)
  return out
}

/**
 * The unstretched layout and (on demand) how its size changes with the gaps. Dragging a side only changes
 * sx / sy, so the last one is kept while everything else that shapes the layout stays the very same objects.
 */
let lastBase: { key: unknown[]; lay: BracketLayout; slopes: () => { wm: number; wc: number; hm: number; hc: number } } | null = null
function baseOf(l: BracketLayer) {
  const key = [l.players, l.results, l.info, l.logos, l.format, l.view, l.third, l.reset, l.design, l.orient, l.title, l.bestOf, l.tag, l.dates, l.note, l.eventLogo, l.split, l.fitNames, l.nameLook, l.textScale, l.cardW, l.cardH, l.upperLabel, l.lowerLabel, l.fitNames ? fontEpoch : 0]
  if (lastBase && lastBase.key.every((v, i) => v === key[i])) return lastBase
  const lay = build(l, 0, 0)
  let sl: { wm: number; wc: number; hm: number; hc: number } | null = null
  const slopes = () => {
    if (!sl) {
      const a = build(l, 100, 0), b = build(l, 0, 100)
      sl = { wm: (a.w - lay.w) / 100, wc: (b.w - lay.w) / 100, hm: (a.h - lay.h) / 100, hc: (b.h - lay.h) / 100 }
    }
    return sl
  }
  lastBase = { key, lay, slopes }
  return lastBase
}

/** the unstretched layout's size */
export function naturalSize(l: BracketLayer) {
  const n = baseOf(l).lay
  return { w: n.w, h: n.h }
}

function build(l: BracketLayer, dm: number, dc: number): BracketLayout {
  const mx = metricsOf(l, dm, dc)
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
  // split into two elements: the title / banner go with the upper half, the note and the grand final(s)
  // with one of them only (the note under the lower half, the finals after the upper one)
  const piece = double && !!l.split && l.view !== 'all' ? l.view : null
  // broadcast: a banner (logo, tag, title, dates) instead of the plain title
  const banner = piece !== 'lower' && l.design === 'broadcast' && !!(l.title.trim() || (l.tag ?? '').trim() || (l.dates ?? '').trim() || l.eventLogo)
  if (banner) top += BANNER
  else if (piece !== 'lower' && l.title.trim()) { labels.push({ x: PAD, y: top + 26, text: l.title.trim(), kind: 'title' }); top += TITLE }
  // the halves' titles ('' = none, and no room kept for them)
  const upperLabel = (l.upperLabel ?? 'UPPER BRACKET').trim(), lowerLabel = (l.lowerLabel ?? 'LOWER BRACKET').trim()
  const sections = double && ((showUpper && !!upperLabel) || (showLower && !!lowerLabel))
  // horizontal: the title pushes everything down = the cross axis; vertical: the main axis
  const mainStart = (vertical ? top : PAD) + (vertical ? (sections ? SECTION : 0) + 24 : 0)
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
    if (double && upperLabel) { sectionLabel(crossTop, upperLabel); if (!vertical) crossTop += SECTION }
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
    if (lowerLabel) {
      sectionLabel(t, lowerLabel)
      if (!vertical) t += SECTION
    }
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
  if (double && piece !== 'lower') {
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
  // columns along the rounds (bottom → top when vertical)
  const mains = [...new Set(cards.map(c => (vertical ? -c.y : c.x)))].sort((p, q) => p - q)
  const depth = new Map(cards.map(c => [c.m.id, mains.indexOf(vertical ? -c.y : c.x)]))
  // broadcast: the note strip under everything
  const footY = piece !== 'upper' && l.design === 'broadcast' && (l.note ?? '').trim() ? h + 22 : 0
  if (footY) h = footY + FOOT
  return {
    w: Math.max(w + PAD, banner ? 620 : 300), h: h + PAD, cards, links, vertical, labels, champion: championOf(ms), finalId, nums: new Map(ms.map(m => [m.id, m.num])), mx, depth,
    banner: banner ? { y: PAD, h: BANNER - 24 } : null, footer: footY ? { y: footY, h: FOOT } : null, epoch: fontEpoch,
  }
}

/**
 * Resize a bracket by one side only: wider / taller than it is, the extra room spreads it along that axis
 * (cards and text keep their size); narrower / shorter than its natural shape, it scales down as a whole.
 * `l` is the bracket as it was when the drag started.
 */
export function bracketStretch(l: BracketLayer, axis: 'x' | 'y', size: number): Partial<BracketLayer> {
  const lay = layoutOf(l)
  const k = Math.min(l.w / lay.w, l.h / lay.h)
  const nat = naturalSize(l)
  size = Math.max(40, Math.round(size))
  if (axis === 'x') {
    const sx = size / (k * nat.w)
    if (sx >= 1) return { sx: Math.min(6, sx), w: size, h: l.h }
    const next = layoutOf({ ...l, sx: 1 })
    return { sx: 1, w: size, h: Math.max(40, Math.round(size * next.h / next.w)) }
  }
  const sy = size / (k * nat.h)
  if (sy >= 1) return { sy: Math.min(6, sy), h: size, w: l.w }
  const next = layoutOf({ ...l, sy: 1 })
  return { sy: 1, h: size, w: Math.max(40, Math.round(size * next.w / next.h)) }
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

/* ---------- glows and shadows, drawn once ----------
 * Canvas shadows (shadowBlur) and filters are blurred on the GPU every time they are drawn: fine for a
 * bracket that sits still, but a replay redraws every card, line and name 60 times a second, and the blurs
 * alone dropped frames. So each glow / shadow is rendered once into a small bitmap and copied after that.
 */

interface Sprite { c: HTMLCanvasElement; ox: number; oy: number; w: number; h: number }
const sprites = new Map<string, Sprite | null>()
/** sprite resolution per design unit (they are blurry anyway) */
const SPR = 1.5
const FAR = 4000

/** a blur of `shape` (drawn in its own units, w × h) in `color`: the shadow only, the shape itself left out */
function blurSprite(key: string, w: number, h: number, blur: number, color: string, shape: (g: CanvasRenderingContext2D) => void): Sprite | null {
  let sp = sprites.get(key)
  if (sp !== undefined) return sp
  if (sprites.size > 600) sprites.clear()
  const pad = blur * 2 + 2
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil((w + pad * 2) * SPR))
  c.height = Math.max(1, Math.ceil((h + pad * 2) * SPR))
  const g = c.getContext('2d')
  if (!g) { sprites.set(key, null); return null }
  g.scale(SPR, SPR)
  // the shape far off to the left, its shadow thrown back into view (shadow offsets and blur are in pixels)
  g.shadowColor = color
  g.shadowBlur = blur * SPR
  g.shadowOffsetX = FAR * SPR
  g.translate(pad - FAR, pad)
  shape(g)
  sp = { c, ox: pad, oy: pad, w: w + pad * 2, h: h + pad * 2 }
  sprites.set(key, sp)
  return sp
}

const putSprite = (ctx: CanvasRenderingContext2D, sp: Sprite | null, x: number, y: number, alpha = 1) => {
  if (!sp || alpha <= 0.01) return
  const a = ctx.globalAlpha
  ctx.globalAlpha = a * Math.min(1, alpha)
  ctx.drawImage(sp.c, x - sp.ox, y - sp.oy, sp.w, sp.h)
  ctx.globalAlpha = a
}

/** a team name's outline (under its fill), when the style has one */
function outlineText(ctx: CanvasRenderingContext2D, st: BracketLayer['style'], text: string, x: number, y: number, won: boolean, alpha = 1) {
  const w = st.outlineW ?? 0
  if (w <= 0 || !text) return
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.lineJoin = 'round'
  ctx.miterLimit = 2
  // twice as wide: the fill drawn over it covers the inner half
  ctx.lineWidth = w * 2
  ctx.strokeStyle = won ? st.winOutlineC : st.outlineC
  ctx.strokeText(text, x, y)
  ctx.restore()
}

/** the glow behind a text at (x, y), with the context's current font and alignment (baseline: middle) */
function glowText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, blur: number, alpha: number) {
  if (!text || alpha <= 0.01) return
  // as tall as the font really is (the bracket's text size scales it past `size`)
  const font = ctx.font, px = parseFloat(/([\d.]+)px/.exec(font)?.[1] ?? '')
  const tw = ctx.measureText(text).width, h = (px > 0 ? px : size) * 1.4
  const sp = blurSprite(`t|${font}|${color}|${blur}|${text}`, tw, h, blur, color, g => {
    g.font = font
    g.textBaseline = 'middle'
    g.fillStyle = '#000'
    g.fillText(text, 0, h / 2)
  })
  const ax = ctx.textAlign === 'center' ? tw / 2 : ctx.textAlign === 'right' || ctx.textAlign === 'end' ? tw : 0
  putSprite(ctx, sp, x - ax, y - h / 2, alpha)
  // just after winning (alpha > 1): brighter
  if (alpha > 1) putSprite(ctx, sp, x - ax, y - h / 2, alpha - 1)
}

/** the glow around a logo drawn in the box (x, y, w, h) */
function glowLogo(ctx: CanvasRenderingContext2D, a: Asset | undefined, x: number, y: number, w: number, h: number, color: string, blur: number, alpha: number) {
  // (a picture still loading is not cached as an empty glow)
  if (!a || alpha <= 0.01 || !a.img.naturalWidth) return
  const sp = blurSprite(`l|${a.id}|${w}x${h}|${color}|${blur}`, w, h, blur, color, g => drawLogo(g, still(a), 0, 0, w, h))
  putSprite(ctx, sp, x, y, alpha)
  if (alpha > 1) putSprite(ctx, sp, x, y, alpha - 1)
}

/** the logo's still picture (a video / GIF logo's first frame) */
const still = (a: Asset): Asset => (a.media ? { ...a, media: undefined } : a)

/** a logo in grey (the loser's), drawn once */
function greyLogo(a: Asset, w: number, h: number): Sprite | null {
  const key = `g|${a.id}|${w}x${h}`
  if (!a.img.naturalWidth) return null
  let sp = sprites.get(key)
  if (sp !== undefined) return sp
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w * SPR * 1.5)); c.height = Math.max(1, Math.ceil(h * SPR * 1.5))
  const g = c.getContext('2d')
  if (!g) { sprites.set(key, null); return null }
  g.filter = 'grayscale(1)'
  g.scale(c.width / w, c.height / h)
  drawLogo(g, still(a), 0, 0, w, h)
  sp = { c, ox: 0, oy: 0, w, h }
  sprites.set(key, sp)
  return sp
}

/** a team logo, turning grey as it dims (`grey` 0..1) without a per-frame filter */
function drawLogoDim(ctx: CanvasRenderingContext2D, a: Asset | undefined, x: number, y: number, w: number, h: number, grey: number) {
  if (!a) return false
  const gs = grey > 0 ? greyLogo(a, w, h) : null
  if (!gs) return drawLogo(ctx, a, x, y, w, h)
  const base = ctx.globalAlpha
  if (grey < 1) { ctx.globalAlpha = base * (1 - grey); drawLogo(ctx, a, x, y, w, h); ctx.globalAlpha = base }
  putSprite(ctx, gs, x, y, grey)
  return true
}

/**
 * The match card's fill over the rectangle (x, y, w, h): its colour, or its gradient (lifted by `lift`,
 * -1..1, for the esports name panels). One gradient spans a whole card, so its panels read as one piece.
 */
function cardFill(ctx: CanvasRenderingContext2D, st: BracketLayer['style'], x: number, y: number, w: number, h: number, lift = 0): string | CanvasGradient {
  const c1 = lift ? shade(st.card, lift) : st.card
  if (st.cardFill !== 'gradient') return c1
  const a = (st.cardAngle ?? 90) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a)
  // the gradient line through the centre, long enough to reach the far corners
  const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2, cx = x + w / 2, cy = y + h / 2
  const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half)
  g.addColorStop(0, c1)
  g.addColorStop(1, lift ? shade(st.card2, lift) : st.card2)
  return g
}

/* ---------- styled team names ----------
 * With a custom name style, the team names are drawn like text boxes (the same renderer, its cached bitmaps and
 * looping effects): measured and placed with the card, then drawn in pixels once the cards are down, so they
 * stay as sharp as any text on the overlay.
 */

interface NameJob { key: string; text: string; x: number; cy: number; w: number; a: number; look: TextLook }
interface NameEnv { id: string; look: TextLook; size: number; base: number; win: string; lose: string; jobs: NameJob[] }
/** the bracket being drawn, when it has a name style (drawing is synchronous: one at a time) */
let names: NameEnv | null = null

/** the look recoloured for a winner / loser (a solid fill takes their colour; a gradient stays) */
const variants = new WeakMap<TextLook, Map<string, TextLook>>()
function lookFor(env: NameEnv, state: 'plain' | 'won' | 'lost') {
  const lk = env.look
  if (state === 'plain' || lk.fill !== 'solid') return lk
  let m = variants.get(lk)
  if (!m) { m = new Map(); variants.set(lk, m) }
  const c1 = state === 'won' ? env.win : env.lose, key = state + c1
  let v = m.get(key)
  if (!v) { v = { ...lk, c1 }; m.set(key, v) }
  return v
}

/**
 * A team name in the bracket's name style at (x, cy) within `maxW`: its winner's glow pulse drawn now, the
 * name itself queued. Returns how wide it is, or null without a name style (the design draws its own).
 */
function styledName(ctx: CanvasRenderingContext2D, key: string, text: string, x: number, cy: number, maxW: number,
  o: { won: boolean; lost: boolean; fade: number; glow: number; glowC: string; blur: number }): number | null {
  const env = names
  if (!env) return null
  const lk = env.look
  ctx.font = lookFont(lk, env.size)
  const t = lk.upper ? text.toUpperCase() : text
  const shown = fit(ctx, t, Math.max(0, maxW - lk.track * [...t].length))
  const width = ctx.measureText(shown).width + lk.track * [...shown].length
  if (o.won) glowText(ctx, shown, x, cy, env.size, o.glowC, o.blur, o.glow)
  env.jobs.push({ key: `${env.id}:${key}`, text: shown, x, cy, w: width, a: (ctx.globalAlpha / env.base) * (o.lost ? o.fade : 1), look: lookFor(env, o.won ? 'won' : o.lost ? 'lost' : 'plain') })
  return width
}

const LH = 1.2
/** text boxes kept while nothing about them changes, so their cached bitmaps are reused frame after frame */
const boxes = new Map<string, TextLayer>()

/** Draw the queued names in pixels: the bracket's design unit (0, 0) is at (X0, Y0), `k` px per unit. */
function flushNames(ctx: CanvasRenderingContext2D, env: NameEnv, X0: number, Y0: number, k: number, clock: number, text?: NameRenderer) {
  const size = Math.round(Math.max(1, env.size * k) * 10) / 10
  for (const j of env.jobs) {
    if (j.a <= 0.01 || !j.text) continue
    const lk = j.look
    // the box: a little wider than the text (it never wraps), centred on the row
    const x = Math.round(X0 + j.x * k), y = Math.round(Y0 + j.cy * k - (size * LH) / 2), w = Math.ceil(j.w * k + size)
    ctx.save()
    ctx.globalAlpha *= Math.min(1, j.a)
    if (text) {
      // the box sits at (0, 0) and is moved there: dragging the bracket keeps the very same box (no new
      // objects, its bitmaps reused); whole pixels, so they stay sharp
      const prev = boxes.get(j.key)
      const tl: TextLayer = prev && prev.text === j.text && prev.w === w && prev.size === size && boxLook.get(prev) === lk ? prev : {
        id: j.key, kind: 'text', name: '', x: 0, y: 0, w, visible: true, locked: false, dot: '#fff', group: null, anim: null,
        text: j.text, font: lk.font, weight: lk.weight, bold: lk.bold, size, lh: LH, track: Math.round(lk.track * k * 10) / 10,
        align: 'left', fill: lk.fill, c1: lk.c1, c2: lk.c2,
        glow: lk.glow, glowC: lk.glowC, glowB: Math.round(lk.glowB * k), stroke: lk.stroke, strokeC: lk.strokeC, strokeW: Math.round(lk.strokeW * k * 10) / 10,
        fx: lk.fx, fxSpeed: lk.fxSpeed, fxC: lk.fxC,
      }
      if (tl !== prev) {
        boxes.delete(j.key)
        if (boxes.size > 3000) boxes.delete(boxes.keys().next().value!)
        boxes.set(j.key, tl)
        boxLook.set(tl, lk)
      }
      ctx.translate(x, y)
      text(ctx, tl, clock)
    } else {
      // thumbnails: the font and the colour
      ctx.font = lookFont(lk, size)
      ctx.textBaseline = 'middle'
      ctx.fillStyle = lk.c1
      ctx.fillText(j.text, x, Y0 + j.cy * k)
    }
    ctx.restore()
  }
}
const boxLook = new WeakMap<TextLayer, TextLook>()

/** draws a text box (the overlay's own text renderer) */
export type NameRenderer = (ctx: CanvasRenderingContext2D, l: TextLayer, clock: number) => void

/** A bracket's looping effects (its names', its winner's path's): the longest cycle in seconds (0 = none). */
export const bracketNameFx = (l: BracketLayer) => {
  if (!l.visible) return 0
  const pk = pathLookOf(l)
  const path = pk && pk.ifx !== 'none' && pathFxOk(pk.ifx) ? pk.ifxSpeed : 0
  return Math.max(l.nameLook && l.nameLook.fx !== 'none' ? l.nameLook.fxSpeed : 0, path)
}

/** Draw a bracket layer at its place on the overlay. */
const VIEW_ORDER = { all: 0, upper: 1, lower: 2 } as const

/**
 * A bracket layer, its view switching (Both / Upper only / Lower only) animated: the one left goes as the
 * new one comes (fading, sliding the way the lower bracket lies, zooming or flipping over), each in its own box.
 */
export function drawBracketLayer(ctx: CanvasRenderingContext2D, l: BracketLayer, W: number, H: number, assets: Record<string, Asset> = {}, instant = false, clock = 0, text?: NameRenderer) {
  const sw = viewSwitchOf(l, instant)
  if (!sw) return drawBracketBody(ctx, l, W, H, assets, instant, clock, text)
  const e = easeInOut(sw.p), fx = l.switchFx
  const part = (b: BracketLayer, coming: boolean) => {
    // 0 → 1: how much of it shows
    let q = coming ? e : 1 - e
    const cx = layerX(b, W) + b.w / 2, cy = layerY(b, H) + b.h / 2
    ctx.save()
    if (fx === 'slide') {
      // to the lower bracket: up and away, the lower one rising from under it (the other way back)
      const d = Math.min(H * 0.12, b.h * 0.3) * (VIEW_ORDER[l.view] > VIEW_ORDER[sw.from.view] ? 1 : -1)
      ctx.translate(0, coming ? d * (1 - e) : -d * e)
    } else if (fx === 'zoom') {
      const k = coming ? 1.06 - 0.06 * e : 1 - 0.06 * e
      ctx.translate(cx, cy); ctx.scale(k, k); ctx.translate(-cx, -cy)
    } else if (fx === 'flip') {
      // folds shut over the first half, the other one opens over the second
      const t = coming ? Math.max(0, e * 2 - 1) : Math.max(0, 1 - e * 2)
      if (t < 0.002) { ctx.restore(); return }
      ctx.translate(cx, cy); ctx.scale(1, t); ctx.translate(-cx, -cy)
      q = 0.35 + 0.65 * t
    }
    ctx.globalAlpha *= q
    drawBracketBody(ctx, b, W, H, assets, instant, clock, text)
    ctx.restore()
  }
  part(sw.from, false)
  part(l, true)
}

function drawBracketBody(ctx: CanvasRenderingContext2D, l: BracketLayer, W: number, H: number, assets: Record<string, Asset> = {}, instant = false, clock = 0, text?: NameRenderer) {
  const lay = layoutOf(l)
  const X = layerX(l, W), Y = layerY(l, H)
  const k = Math.min(l.w / lay.w, l.h / lay.h)
  const st = l.style
  const design = lay.mx.design
  const esports = design === 'esports'
  const f: Font = (size, weight = 500, family = st.font) => `${weight} ${size}px "${family}", Inter, system-ui, sans-serif`
  const X0 = X + (l.w - lay.w * k) / 2, Y0 = Y + (l.h - lay.h * k) / 2
  // the cards' text (and the winners travelling between them) at the bracket's text size
  const ts = textScale(l)
  const fc: Font = (size, weight, family) => f(Math.round(size * ts * 10) / 10, weight, family)
  names = l.nameLook ? { id: l.id, look: l.nameLook, size: NAME_SIZE[design] * ts, base: ctx.globalAlpha || 1, win: design === 'classic' ? l.nameLook.c1 : st.win, lose: st.lose, jobs: [] } : null
  ctx.save()
  ctx.translate(X0, Y0)
  ctx.scale(k, k)
  ctx.textBaseline = 'middle'

  const trip = tripOf(l)
  // seconds since each match got its winner (Infinity = settled, negative = not yet, in a replay); drives every animation below
  const ages = l.loop ? loopAges(l, lay, clock) : new Map(lay.cards.map(c => [c.m.id, sinceChange(`${l.id}:${c.m.id}`, String(c.m.winner ?? ''), instant, animTotal(trip))]))
  const glowC = l.pathC || (esports ? st.win : st.accent)
  const neutral = esports ? rgba(st.line, 0.45) : st.line
  // broadcast and neon: square corners, like the graphics they come from
  const radius = esports ? 3 : design === 'classic' ? 8 : 0

  // broadcast: the banner and the note strip, under everything
  if (lay.banner) drawBanner(ctx, l, lay, lay.banner, assets, f)
  if (lay.footer) drawFooter(ctx, l, lay, lay.footer, f)

  // lines first, under the cards
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  // the winner travelling as a picture (dragging sparks behind it), else as a pill with its name
  const travelImg = l.travel === 'image' && l.travelImage ? assets[l.travelImage] : undefined
  const tokens: { link: Link; pts: Pt[]; u: number; age: number }[] = []
  // the lit paths, drawn after the plain lines (with the path's look on them, when it has one)
  const lits: Pt[][] = []
  for (const link of lay.links) {
    const m = link.from.m
    const age = ages.get(m.id) ?? Infinity
    const decided = typeof m.winner === 'number' && !m.unused && age >= 0
    const wr = decided ? (m.winner === m.p1 ? 0 : 1) : null
    const pts = linkPath(lay, link, wr)
    const u = !decided ? 0 : age < trip ? easeInOut(age / trip) : 1
    // the plain line (all of it until the winner has travelled it)
    const lw = st.lineW ?? 2
    if (u < 1) stroke(ctx, pts, neutral, lw, radius)
    if (decided) {
      // the winner's way, lit, growing behind the travelling token
      lits.push(pathUpTo(pts, u))
      // (a picture's last sparks still fly a moment after it has arrived)
      if (u < 1 || (travelImg && age < trip + SPARK_LIFE)) tokens.push({ link, pts, u, age })
      // the loser's way: a stub out of its row that dims away as the result comes in (none left after)
      const gone = clamp01(age / DIM)
      if (!lay.vertical && gone < 1) {
        const [x0] = pts[0], mid = pts[1][0]
        const y = rowMid(lay, link.from, wr === 0 ? 1 : 0)
        stroke(ctx, [[x0, y], [x0 + (mid - x0) * 0.55, y]], rgba(st.line, (esports ? 0.45 : 1) * (1 - gone)), lw, 0)
      }
    }
  }

  if (lits.length) drawLitPaths(ctx, l, lay, lits, glowC, radius, X0, Y0, k, W, H, clock, instant)

  for (const lb of lay.labels) {
    if (lb.kind === 'title') { ctx.font = f(30, 800); ctx.fillStyle = st.text }
    else if (lb.kind === 'section') { ctx.font = f(13, 800); ctx.fillStyle = st.accent }
    else { ctx.font = f(12, 700); ctx.fillStyle = design === 'broadcast' ? st.accent : st.muted }
    ctx.fillText(lb.kind === 'round' ? lb.text.toUpperCase() : lb.text, lb.x, lb.y)
  }

  for (const c of lay.cards) {
    const crowned = c.m.id === lay.finalId && (ages.get(c.m.id) ?? Infinity) >= 0 ? lay.champion : null
    if (esports) drawEsportsCard(ctx, l, lay, c, crowned, assets, fc, ages)
    else if (design === 'broadcast') drawBroadcastCard(ctx, l, lay, c, crowned, assets, fc, ages)
    else if (design === 'neon') drawNeonCard(ctx, l, lay, c, crowned, assets, fc, ages)
    else drawClassicCard(ctx, l, lay, c, crowned, assets, fc, ages)
  }
  // styled names: drawn in pixels, over the cards and under the travelling winners
  const env = names
  names = null
  if (env?.jobs.length) {
    ctx.restore()
    flushNames(ctx, env, X0, Y0, k, clock, text)
    ctx.save()
    ctx.translate(X0, Y0)
    ctx.scale(k, k)
    ctx.textBaseline = 'middle'
  }
  // winners on their way to the next match, over everything
  for (const t of tokens) {
    const m = t.link.from.m
    if (travelImg) {
      const h = Math.round((esports ? 100 : 72) * (l.travelSize ?? 1))
      drawSparks(ctx, t.pts, t.age, trip, seedOf(`${l.id}:${m.id}`), h)
      if (t.u < 1) drawTravelImage(ctx, travelImg, pointAlong(t.pts, t.u), t.u, h)
      continue
    }
    const team = typeof m.winner === 'number' ? l.players[m.winner] : undefined
    if (team) drawToken(ctx, l, team, assets[logoOf(l, team) ?? ''], pointAlong(t.pts, t.u), t.u, esports, glowC, fc)
  }
  ctx.restore()
}

type Pt = [number, number]

/** effects that move or circle the whole picture: they make no sense on a path spread over the bracket */
const NOT_ON_PATH: ReadonlySet<ImageFx> = new Set(['heartbeat', 'float', 'shake', 'swing', 'spin', 'bounce', 'holy', 'ripple'])
export const pathFxOk = (fx: ImageFx) => !NOT_ON_PATH.has(fx)

/** the path's look, when it shows anything */
const pathLookOf = (l: BracketLayer) => {
  const k = l.pathLook
  return k && ((k.glow && k.glowB > 0) || (k.stroke && k.strokeW > 0) || (k.ifx !== 'none' && pathFxOk(k.ifx))) ? k : null
}

/**
 * The winners' lit paths: a soft glow (wide, faint strokes under it, no per-frame blur) and the line,
 * in the path's colour. With a look (glow, outline, effect like a picture's), the paths are drawn as one
 * picture over the bracket's box, through the pictures' look renderer.
 */
function drawLitPaths(ctx: CanvasRenderingContext2D, l: BracketLayer, lay: BracketLayout, lits: Pt[][], color: string, radius: number,
  X0: number, Y0: number, k: number, W: number, H: number, clock: number, instant: boolean) {
  const pw = l.style.pathW ?? 2.6, g = l.pathGlow ?? 1
  const paint = (c: CanvasRenderingContext2D, wide = 0) => {
    for (const lit of lits) {
      if (g > 0 && !wide) {
        stroke(c, lit, rgba(color, Math.min(1, 0.12 * g)), pw + 7.4 * g, radius)
        stroke(c, lit, rgba(color, Math.min(1, 0.22 * g)), pw + 3.4 * g, radius)
      }
      stroke(c, lit, color, Math.max(pw, wide), radius)
    }
  }
  const look = pathLookOf(l)
  if (!look) { paint(ctx); return }
  // out of the bracket's design units, onto the canvas (the look renderer works there)
  ctx.restore()
  const inDesign = (c: CanvasRenderingContext2D, wide = 0) => {
    c.save()
    c.translate(X0, Y0)
    c.scale(k, k)
    c.lineJoin = 'round'
    c.lineCap = 'round'
    paint(c, wide)
    c.restore()
  }
  const box = { x: X0, y: Y0, w: Math.max(1, lay.w * k), h: Math.max(1, lay.h * k) }
  const ver = `${lay.w}x${lay.h}|${k.toFixed(4)}|${pw}|${g}|${color}|${lits.map(p => p.map(q => `${Math.round(q[0])},${Math.round(q[1])}`).join(' ')).join(';')}`
  drawWithLook(ctx, pathLayer(l.id, look, box), W, H, clock, ver, false, instant, c => inDesign(c), {
    // effects sized to a card, not to the whole bracket; edges read from thicker lines, finely
    unit: lay.mx.ch * k * 1.2,
    cells: 160,
    probe: (c, cell) => inDesign(c, cell * 1.6 / k),
  })
  ctx.save()
  ctx.translate(X0, Y0)
  ctx.scale(k, k)
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
}

/** the picture-like layer the lit paths are drawn as (kept while its box and look stay, so its cached look is reused) */
const pathLayers = new Map<string, ImageLayer>()
function pathLayer(id: string, k: SlotLook, box: { x: number; y: number; w: number; h: number }): ImageLayer {
  const key = `${id}~path`
  const prev = pathLayers.get(key)
  if (prev && prev.x === box.x && prev.y === box.y && prev.w === box.w && prev.h === box.h && pathLookUsed.get(prev) === k) return prev
  const l: ImageLayer = {
    id: key, kind: 'image', name: '', x: box.x, y: box.y, w: box.w, h: box.h, visible: true, locked: false, dot: '#fff', group: null, anim: null,
    assetId: '', opacity: 1, lockAspect: true, key: null, ...k, ifx: pathFxOk(k.ifx) ? k.ifx : 'none', rotation: 0,
  }
  if (pathLayers.size > 200) pathLayers.clear()
  pathLayers.set(key, l)
  pathLookUsed.set(l, k)
  return l
}
const pathLookUsed = new WeakMap<ImageLayer, SlotLook>()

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
  // a pill around its text: as much bigger as the text is
  const ts = textScale(l), base = esports ? 42 : 26, h = Math.round(base * ts)
  const label = esports ? team.toUpperCase() : team
  ctx.save()
  ctx.font = esports ? f(Math.round(base * 0.62), 400, l.style.nameFont) : f(13, 800)
  const tw = Math.min(ctx.measureText(label).width, (esports ? 170 : 130) * ts)
  const w = h * 0.9 + tw + h * 0.5
  ctx.translate(x, y)
  ctx.scale(s, s)
  ctx.globalAlpha *= Math.min(1, s * 1.4)
  // a glowing pill
  const pw = Math.round(w)
  putSprite(ctx, blurSprite(`p|${pw}x${h}|${glow}`, pw, h, 18, rgba(glow, 0.9), g => { g.beginPath(); g.roundRect(0, 0, pw, h, h / 2); g.fill() }), -pw / 2, -h / 2)
  ctx.fillStyle = rgba(l.style.card, 0.96)
  ctx.beginPath()
  ctx.roundRect(-w / 2, -h / 2, w, h, h / 2)
  ctx.fill()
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
  const shown = fit(ctx, label, tw), tx = lx + d + h * 0.25, ty = esports ? 2 : 0.5
  glowText(ctx, shown, tx, ty, esports ? Math.round(h * 0.62) : 13, rgba(glow, 0.8), 8, 1)
  ctx.fillText(shown, tx, ty)
  ctx.restore()
}

/* ---------- the winner as a picture, dragging sparks ---------- */

/** seconds a spark flies (the longest; within the result's animation time, so the canvas keeps redrawing) */
const SPARK_LIFE = 0.5
/** sparks are thrown this often while the picture moves (s) */
const SPARK_TICK = 1 / 60

/** a number 0..1 from an integer, always the same (the sparks are a function of time, like the replay) */
function rand(n: number) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b)
  x ^= x >>> 13
  x = Math.imul(x, 0xc2b2ae35)
  x ^= x >>> 16
  return (x >>> 0) / 4294967296
}
const seedOf = (key: string) => { let h = 7; for (let i = 0; i < key.length; i++) h = Math.imul(h, 31) + key.charCodeAt(i) | 0; return h }

/** The travelling picture, upright, resting on the line (grows out of the row, lands in the next one, like the pill). */
function drawTravelImage(ctx: CanvasRenderingContext2D, a: Asset, [x, y]: Pt, u: number, h: number) {
  const s = u < 0.14 ? 1 - (1 - u / 0.14) ** 3 : u > 0.86 ? 1 - 0.4 * ((u - 0.86) / 0.14) : 1
  const w = h * (a.img.naturalWidth || 1) / (a.img.naturalHeight || 1)
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(s, s)
  ctx.globalAlpha *= Math.min(1, s * 1.4)
  drawLogo(ctx, a, -w / 2, -h * 0.92, w, h)
  ctx.restore()
}

/**
 * Sparks thrown where the picture scrapes along the line, like metal dragged on the ground: backwards
 * from the way it goes and up, falling and cooling (white, yellow, orange, red) as they fly. More while
 * it moves fast. Each spark is fixed by its tick and number, so every renderer draws the very same ones.
 */
function drawSparks(ctx: CanvasRenderingContext2D, pts: Pt[], age: number, trip: number, seed: number, h: number) {
  if (age < 0) return
  const base = ctx.globalAlpha
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  const g = h * 16
  const last = Math.min(age, trip)
  for (let i = Math.max(0, Math.floor((age - SPARK_LIFE) / SPARK_TICK)); i * SPARK_TICK <= last; i++) {
    const te = i * SPARK_TICK, p = te / trip
    // how fast the picture goes then (easeInOut's slope, 0..1)
    const speed = (p < 0.5 ? 12 * p * p : 3 * (2 - 2 * p) ** 2) / 3
    const n = Math.round(0.4 + speed * 3)
    if (!n) continue
    const ue = easeInOut(p)
    const [ex, ey] = pointAlong(pts, ue)
    const [ax, ay] = pointAlong(pts, Math.max(0, ue - 0.01)), [bx, by] = pointAlong(pts, Math.min(1, ue + 0.01))
    const dl = Math.hypot(bx - ax, by - ay) || 1
    const dx = (bx - ax) / dl, dy = (by - ay) / dl
    for (let j = 0; j < n; j++) {
      const r = (k: number) => rand(seed + i * 7919 + j * 131 + k * 17)
      const life = SPARK_LIFE * (0.45 + 0.55 * r(1))
      const t = age - te
      if (t > life) continue
      // backwards, spread ±40°, kicked up
      const ang = (r(2) - 0.5) * 1.4, c = Math.cos(ang), sn = Math.sin(ang)
      const sp = h * (1.8 + 3 * r(3))
      const vx = sp * (-dx * c + dy * sn), vy = sp * (-dy * c - dx * sn) - h * (1 + 1.6 * r(4))
      const px = ex + vx * t, py = ey + vy * t + 0.5 * g * t * t
      const cvy = vy + g * t
      const k = t / life, a = (1 - k) ** 0.8
      const lw = Math.max(0.5, h * 0.02 * (1 - k * 0.5))
      ctx.strokeStyle = k < 0.2 ? '#fffbe8' : k < 0.45 ? '#ffd45a' : k < 0.75 ? '#ff8a1f' : '#e0401a'
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(px - vx * 0.04, py - cvy * 0.04)
      // a soft halo, then the hot streak
      ctx.globalAlpha = base * a * 0.18
      ctx.lineWidth = lw * 3
      ctx.stroke()
      ctx.globalAlpha = base * a
      ctx.lineWidth = lw
      ctx.stroke()
    }
  }
  // the hot spot where it scrapes the line
  if (age < trip) {
    const p = age / trip, [x, y] = pointAlong(pts, easeInOut(p))
    const r = h * 0.22
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, 'rgba(255,240,200,0.9)')
    grad.addColorStop(0.4, 'rgba(255,150,40,0.45)')
    grad.addColorStop(1, 'rgba(255,90,20,0)')
    ctx.globalAlpha = base * Math.min(1, p * 8, (1 - p) * 8)
    ctx.fillStyle = grad
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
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
function rowState(m: Match, slot: 'a' | 'b', p: Who, ages: Map<string, number>, trip: number) {
  const age = ages.get(m.id) ?? Infinity
  // replay: this result has not come in yet
  const pending = age < 0
  const won = !pending && m.winner !== null && m.winner === p && typeof p === 'number'
  const lost = !pending && m.winner !== null && !won
  const dim = lost ? clamp01(age / DIM) : 0
  const glow = won ? 1 + (age < 1.4 ? 0.9 * (1 - age / 1.4) : 0) : 0
  const src = m[slot]
  const from = 'win' in src ? src.win : 'lose' in src ? src.lose : null
  const srcAge = from ? ages.get(from) ?? Infinity : Infinity
  // a winner arrives at the end of its trip; a loser dropping to the lower bracket once it has dimmed
  const reveal = typeof p === 'number' && from ? clamp01((srcAge - ('win' in src ? trip : DIM)) / REVEAL) : 1
  return { won, lost, dim, glow, reveal, pending }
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
  putSprite(ctx, blurSprite(`c|${CW}x${CH}`, CW, CH, 10, 'rgba(0,0,0,.35)', g => { g.beginPath(); g.roundRect(0, 0, CW, CH, 7); g.fill() }), x, y + 3)
  ctx.fillStyle = cardFill(ctx, st, x, y, CW, CH)
  ctx.beginPath()
  ctx.roundRect(x, y, CW, CH, 7)
  ctx.fill()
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
    const { won, lost, dim, glow, reveal, pending } = rowState(m, slot, p, ages, tripOf(l))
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
      if (lost) ctx.globalAlpha *= 1 - 0.6 * dim
      if (won) glowLogo(ctx, a, nx, ry + 4, ROW - 8, ROW - 8, rgba(st.accent, 0.8), 8, glow)
      drawLogoDim(ctx, a, nx, ry + 4, ROW - 8, ROW - 8, lost ? dim : 0)
      ctx.restore()
      nx += ROW - 2
    }
    // name
    const known = typeof p === 'number' || p === 'bye'
    ctx.font = known ? f(13.5, won ? 800 : 600) : f(12, 500)
    ctx.fillStyle = !known || p === 'bye' ? rgba(st.muted, 0.8) : lost ? rgba(st.lose, 0.9 * fade) : st.text
    const label = known ? name(l, p) : fromText(c, slot, lay.nums)
    const crown = won && p === crowned
    const sw = typeof p === 'number' ? styledName(ctx, `${m.id}:${slot}`, label, nx, cy + 0.5, x + CW - 36 - nx - (crown ? 18 : 0), { won, lost, fade: 0.9 * fade, glow, glowC: rgba(st.accent, 0.7), blur: 6 }) : null
    if (sw != null) {
      if (crown) drawCrown(ctx, nx + sw + 12, cy, st.accent)
    } else {
      const shownName = fit(ctx, label, x + CW - 36 - nx - (crown ? 18 : 0))
      if (won) glowText(ctx, shownName, nx, cy + 0.5, 13.5, rgba(st.accent, 0.7), 6, glow)
      if (typeof p === 'number') outlineText(ctx, st, shownName, nx, cy + 0.5, won, lost ? 0.9 * fade : 1)
      ctx.fillText(shownName, nx, cy + 0.5)
      // the champion's crown, in the deciding final
      if (crown) drawCrown(ctx, nx + ctx.measureText(shownName).width + 12, cy, st.accent)
    }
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
    if (!pending && (score != null || m.winner !== null)) {
      ctx.font = f(13.5, 800)
      ctx.textAlign = 'center'
      ctx.fillStyle = won ? '#ffffff' : lost ? rgba(st.lose, 0.9 * fade) : st.text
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

  const panel = cardFill(ctx, st, x0, y0, mx.cw, mx.ch), panelHi = cardFill(ctx, st, x0, y0, mx.cw, mx.ch, 0.06)
  for (const [row, p, score, slot] of [[0, m.p1, m.res.s1, 'a'], [1, m.p2, m.res.s2, 'b']] as const) {
    const ry = y0 + row * (mx.rowH + mx.rowGap)
    const H = mx.rowH
    const { won, lost, dim, glow, reveal, pending } = rowState(m, slot, p, ages, tripOf(l))
    const fade = 1 - 0.7 * dim
    const known = typeof p === 'number' || p === 'bye'
    // logo panel: the loser's logo greys out and dims, the winner's glows
    ctx.fillStyle = panel
    ctx.fillRect(x0, ry, mx.logo, H)
    const team = typeof p === 'number' ? l.players[p] : undefined
    ctx.save()
    ctx.globalAlpha *= reveal * (lost ? 1 - 0.65 * dim : 1)
    const logo = assets[logoOf(l, team) ?? '']
    if (won) glowLogo(ctx, logo, x0 + 6, ry + 6, mx.logo - 12, H - 12, rgba(st.win, 0.75), 12, glow)
    const drew = drawLogoDim(ctx, logo, x0 + 6, ry + 6, mx.logo - 12, H - 12, lost ? dim : 0)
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
      ctx.font = f(Math.round(mx.textRow * 0.68), 400, st.nameFont)
      ctx.fillStyle = p === 'bye' ? rgba(st.muted, 0.8) : won ? st.win : lost ? rgba(st.lose, fade) : st.text
    } else {
      ctx.font = f(14, 600)
      ctx.fillStyle = rgba(st.muted, 0.9)
    }
    const sw = typeof p === 'number' ? styledName(ctx, `${m.id}:${slot}`, name(l, p), nx + 12, ry + H / 2, mx.nameW - 24 - (crown ? 20 : 0), { won, lost, fade, glow, glowC: rgba(st.win, 0.85), blur: 12 }) : null
    if (sw != null) {
      if (crown) drawCrown(ctx, nx + 12 + sw + 14, ry + H / 2, st.win)
    } else {
      const text = known ? name(l, p).toUpperCase() : fromText(c, slot, lay.nums)
      const shownName = fit(ctx, text, mx.nameW - 24 - (crown ? 20 : 0))
      if (won && known) glowText(ctx, shownName, nx + 12, ry + H / 2 + 2, Math.round(mx.textRow * 0.68), rgba(st.win, 0.85), 12, glow)
      if (typeof p === 'number') outlineText(ctx, st, shownName, nx + 12, ry + H / 2 + 2, won, lost ? fade : 1)
      ctx.fillText(shownName, nx + 12, ry + H / 2 + (known ? 2 : 0))
      if (crown) drawCrown(ctx, nx + 12 + ctx.measureText(shownName).width + 14, ry + H / 2, st.win)
    }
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
    if (!pending && (score != null || m.winner !== null)) {
      ctx.save()
      ctx.font = f(Math.round(mx.textRow * 0.72), 400, st.nameFont)
      ctx.fillStyle = lost ? rgba(st.lose, fade) : st.text
      ctx.textAlign = 'center'
      const sc = score != null ? String(score) : won ? 'W' : '–'
      if (won) glowText(ctx, sc, sx + mx.scoreW / 2, ry + H / 2 + 2, Math.round(mx.textRow * 0.72), rgba(st.win, 0.6), 8, glow)
      ctx.fillText(sc, sx + mx.scoreW / 2, ry + H / 2 + 2)
      ctx.restore()
    }
  }
  ctx.restore()
}

/** a team's initials, for a team without a logo */
const initials = (team: string) => team.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase()

/* ---------- broadcast ---------- */

/** the title banner: the event logo in a square box, the tag left, the title in the middle, the dates right */
function drawBanner(ctx: CanvasRenderingContext2D, l: BracketLayer, lay: BracketLayout, b: { y: number; h: number }, assets: Record<string, Asset>, f: Font) {
  const st = l.style
  const logo = l.eventLogo ? assets[l.eventLogo] : undefined
  const x = PAD, w = lay.w - PAD * 2
  const box = logo ? b.h + 8 : 0
  const bx = x + (box ? box * 0.55 : 0), by = b.y + 6, bw = x + w - bx, bh = b.h - 6
  // the bar, with a soft shadow, and its accent end
  putSprite(ctx, blurSprite(`bn|${Math.round(bw)}x${bh}`, bw, bh, 14, 'rgba(0,0,0,.45)', g => g.fillRect(0, 0, bw, bh)), bx, by + 4)
  ctx.fillStyle = st.card
  ctx.fillRect(bx, by, bw, bh)
  ctx.fillStyle = rgba(st.text, 0.06)
  ctx.fillRect(bx, by, bw, 1.5)
  ctx.fillStyle = st.accent
  ctx.fillRect(bx + bw - 7, by, 7, bh)
  // the logo box, a little taller than the bar
  if (box) {
    ctx.fillStyle = shade(st.card, -0.25)
    ctx.fillRect(x, b.y, box, box)
    ctx.strokeStyle = rgba(st.text, 0.14)
    ctx.lineWidth = 1
    ctx.strokeRect(x + 0.5, b.y + 0.5, box - 1, box - 1)
    drawLogo(ctx, logo, x + 10, b.y + 10, box - 20, box - 20)
  }
  const cy = by + bh / 2
  const left = bx + (box ? box * 0.45 + 22 : 26), right = bx + bw - 30
  // the title, big and condensed, in the middle of the bar
  const title = l.title.trim().toUpperCase()
  ctx.font = f(Math.round(bh * 0.6), 700, st.nameFont)
  const tw = Math.min(ctx.measureText(title).width, bw * 0.5)
  const mid = Math.max(left + tw / 2, Math.min(right - tw / 2, bx + bw / 2))
  ctx.fillStyle = st.text
  ctx.textAlign = 'center'
  if (title) ctx.fillText(fit(ctx, title, bw * 0.5), mid, cy + 2)
  // the small texts either side, as long as they fit next to it
  ctx.font = f(Math.round(bh * 0.24), 700)
  ctx.fillStyle = st.accent
  const tag = (l.tag ?? '').trim().toUpperCase(), dates = (l.dates ?? '').trim().toUpperCase()
  ctx.textAlign = 'left'
  if (tag) ctx.fillText(fit(ctx, tag, Math.max(0, mid - tw / 2 - 24 - left)), left, cy + 1)
  ctx.textAlign = 'right'
  if (dates) ctx.fillText(fit(ctx, dates, Math.max(0, right - (mid + tw / 2 + 24))), right, cy + 1)
  ctx.textAlign = 'left'
}

/** the note strip under the bracket, across its whole width */
function drawFooter(ctx: CanvasRenderingContext2D, l: BracketLayer, lay: BracketLayout, b: { y: number; h: number }, f: Font) {
  const st = l.style, x = PAD, w = lay.w - PAD * 2
  ctx.fillStyle = rgba(st.card, 0.94)
  ctx.fillRect(x, b.y, w, b.h)
  ctx.fillStyle = st.accent
  ctx.fillRect(x, b.y, w, 2)
  ctx.font = f(15, 700)
  ctx.fillStyle = st.text
  ctx.textAlign = 'center'
  ctx.fillText(fit(ctx, (l.note ?? '').trim().toUpperCase(), w - 40), x + w / 2, b.y + b.h / 2 + 1)
  ctx.textAlign = 'left'
}

function drawBroadcastCard(ctx: CanvasRenderingContext2D, l: BracketLayer, lay: BracketLayout, c: Card, crowned: number | null, assets: Record<string, Asset>, f: Font, ages: Map<string, number>) {
  const st = l.style, m = c.m, mx = lay.mx
  const CW = mx.cw, CH = mx.ch, ROW = mx.rowH, BAR = 6
  const x = c.x, y = c.y + mx.head
  const event = l.eventLogo ? assets[l.eventLogo] : undefined
  ctx.save()
  if (m.unused) ctx.globalAlpha *= 0.35
  if (mx.head) {
    const { label, date, time } = headerTexts(l, m)
    ctx.font = f(10.5, 700)
    ctx.fillStyle = st.muted
    ctx.fillText(label, x + 2, c.y + 8)
    ctx.textAlign = 'right'
    ctx.fillText([date, time].filter(Boolean).join(' · '), x + CW - 2, c.y + 8)
    ctx.textAlign = 'left'
  }
  putSprite(ctx, blurSprite(`bc|${CW}x${CH}`, CW, CH, 10, 'rgba(0,0,0,.4)', g => g.fillRect(0, 0, CW, CH)), x, y + 3)
  ctx.fillStyle = cardFill(ctx, st, x, y, CW, CH)
  ctx.fillRect(x, y, CW, CH)
  // the accent edge; brighter (with a glow) while the match is being played
  if (m.ready) putSprite(ctx, blurSprite(`bb|${CH}|${st.accent}`, BAR, CH, 8, rgba(st.accent, 0.9), g => g.fillRect(0, 0, BAR, CH)), x + CW - BAR, y)
  ctx.fillStyle = st.accent
  ctx.fillRect(x + CW - BAR, y, BAR, CH)
  // the divider between the rows
  ctx.fillStyle = rgba(st.text, 0.14)
  ctx.fillRect(x + 10, y + ROW - 0.5, CW - BAR - 20, 1)

  for (const [row, p, score, slot] of [[0, m.p1, m.res.s1, 'a'], [1, m.p2, m.res.s2, 'b']] as const) {
    const ry = y + row * ROW, cy = ry + ROW / 2
    const { won, lost, dim, glow, reveal, pending } = rowState(m, slot, p, ages, tripOf(l))
    const fade = 1 - 0.6 * dim
    const known = typeof p === 'number' || p === 'bye'
    const team = typeof p === 'number' ? l.players[p] : undefined
    if (won) {
      // the winner's row, lit from the left
      const g = ctx.createLinearGradient(x, 0, x + CW, 0)
      g.addColorStop(0, rgba(st.accent, 0.2 + 0.1 * glow))
      g.addColorStop(1, rgba(st.accent, 0))
      ctx.fillStyle = g
      ctx.fillRect(x, ry + 1, CW - BAR, ROW - 2)
    }
    ctx.save()
    ctx.globalAlpha *= reveal
    // logo: the team's, else its initials; a slot still to be decided shows the event logo, dim
    const L = mx.logo - 4, lx = x + 10, ly = ry + (ROW - L) / 2
    const logo = team ? assets[logoOf(l, team) ?? ''] : undefined
    ctx.save()
    if (lost) ctx.globalAlpha *= 1 - 0.55 * dim
    if (won) glowLogo(ctx, logo, lx, ly, L, L, rgba(st.accent, 0.8), 8, glow)
    if (!drawLogoDim(ctx, logo, lx, ly, L, L, lost ? dim : 0)) {
      if (team) {
        ctx.font = f(10, 800)
        ctx.fillStyle = rgba(st.text, 0.55)
        ctx.textAlign = 'center'
        ctx.fillText(initials(team), lx + L / 2, cy + 0.5)
        ctx.textAlign = 'left'
      } else if (!known && event) {
        ctx.globalAlpha *= 0.55
        drawLogo(ctx, event, lx, ly, L, L)
      }
    }
    ctx.restore()
    // name
    const nx = x + 10 + mx.logo + 6
    const crown = won && p === crowned
    ctx.font = known ? f(14, 800) : f(14, 700)
    ctx.fillStyle = !known ? rgba(st.muted, 0.9) : p === 'bye' ? rgba(st.muted, 0.8) : won ? st.win : lost ? rgba(st.lose, fade) : st.text
    const sw = typeof p === 'number' ? styledName(ctx, `${m.id}:${slot}`, name(l, p), nx, cy + 0.5, x + CW - BAR - 44 - nx - (crown ? 18 : 0), { won, lost, fade, glow, glowC: rgba(st.accent, 0.7), blur: 8 }) : null
    if (sw != null) {
      if (crown) drawCrown(ctx, nx + sw + 13, cy, st.accent)
    } else {
      const label = known ? name(l, p).toUpperCase() : '-'
      const shown = fit(ctx, label, x + CW - BAR - 44 - nx - (crown ? 18 : 0))
      if (won) glowText(ctx, shown, nx, cy + 0.5, 14, rgba(st.accent, 0.7), 8, glow)
      if (typeof p === 'number') outlineText(ctx, st, shown, nx, cy + 0.5, won, lost ? fade : 1)
      ctx.fillText(shown, nx, cy + 0.5)
      if (crown) drawCrown(ctx, nx + ctx.measureText(shown).width + 13, cy, st.accent)
    }
    ctx.restore()
    // still on its way here: where it comes from, fading out
    if (known && reveal < 1) {
      ctx.font = f(12, 600)
      ctx.fillStyle = rgba(st.muted, 0.9 * (1 - reveal))
      ctx.fillText(fromText(c, slot, lay.nums), nx, cy + 0.5)
    }
    // score, right-aligned before the accent edge
    if (!pending && typeof p === 'number') {
      ctx.save()
      ctx.globalAlpha *= reveal
      ctx.font = f(15, 800)
      ctx.textAlign = 'right'
      ctx.fillStyle = won ? st.win : lost ? rgba(st.lose, fade) : st.text
      ctx.fillText(score != null ? String(score) : m.winner !== null ? (won ? 'W' : '–') : '0', x + CW - BAR - 16, cy + 0.5)
      ctx.restore()
    }
  }
  ctx.restore()
}

/* ---------- neon ---------- */

/** a plate with pointed ends: `inL` / `inR` how far the points reach in */
function plate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, inL: number, inR: number) {
  ctx.beginPath()
  ctx.moveTo(x, y + h / 2)
  ctx.lineTo(x + inL, y)
  ctx.lineTo(x + w - inR, y)
  ctx.lineTo(x + w, y + h / 2)
  ctx.lineTo(x + w - inR, y + h)
  ctx.lineTo(x + inL, y + h)
  ctx.closePath()
}

function drawNeonCard(ctx: CanvasRenderingContext2D, l: BracketLayer, lay: BracketLayout, c: Card, crowned: number | null, assets: Record<string, Asset>, f: Font, ages: Map<string, number>) {
  const st = l.style, m = c.m, mx = lay.mx
  const x = c.x, y0 = c.y + mx.head, H = mx.rowH, P = Math.round(H * 0.36)
  const NW = mx.cw - mx.scoreW // the name plate (its right point reaches into the score plate)
  ctx.save()
  if (m.unused) ctx.globalAlpha *= 0.35
  // date on the left, time on the right, over the match
  if (mx.head) {
    const { label, date, time } = headerTexts(l, m)
    ctx.font = f(12, 600)
    ctx.fillStyle = st.muted
    ctx.fillText(date || label, x + P, c.y + mx.head / 2 - 1)
    if (time) {
      ctx.textAlign = 'right'
      ctx.fillText(time, x + NW, c.y + mx.head / 2 - 1)
      ctx.textAlign = 'left'
    }
  }
  // one gradient across the card's name plates, one dark tone for the score plates
  const grad = cardFill(ctx, st, x, y0, NW + P, mx.ch)
  const dark = shade(st.card, -0.74)
  for (const [row, p, score, slot] of [[0, m.p1, m.res.s1, 'a'], [1, m.p2, m.res.s2, 'b']] as const) {
    const ry = y0 + row * (H + mx.rowGap), cy = ry + H / 2
    const { won, lost, dim, glow, reveal, pending } = rowState(m, slot, p, ages, tripOf(l))
    const known = typeof p === 'number' || p === 'bye'
    const team = typeof p === 'number' ? l.players[p] : undefined
    const fade = 1 - 0.55 * dim
    // score plate under the name plate's point
    ctx.fillStyle = dark
    plate(ctx, x + NW - P, ry, mx.scoreW + P, H, 0, P)
    ctx.fill()
    if (won) {
      ctx.strokeStyle = rgba(st.accent, 0.55 + 0.35 * Math.min(1, glow - 1 + 0.5))
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
    // name plate: dimmer for a slot still to be decided and for the loser
    ctx.save()
    ctx.globalAlpha *= (known ? 1 : 0.4) * (lost ? 1 - 0.5 * dim : 1)
    if (won && glow > 1) putSprite(ctx, blurSprite(`np|${NW}x${H}|${st.accent}`, NW + P, H, 12, rgba(st.accent, 0.9), g => { plate(g, 0, 0, NW + P, H, P, P); g.fill() }), x, ry, glow - 1)
    ctx.fillStyle = grad
    plate(ctx, x, ry, NW + P, H, P, P)
    ctx.fill()
    // a thin light along the top edge
    ctx.strokeStyle = 'rgba(255,255,255,.18)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x + P + 1, ry + 0.5)
    ctx.lineTo(x + NW - 1, ry + 0.5)
    ctx.stroke()
    ctx.restore()
    ctx.save()
    ctx.globalAlpha *= reveal
    // logo
    const L = H - 12, lx = x + P + 2, ly = ry + 6
    const logo = team ? assets[logoOf(l, team) ?? ''] : undefined
    ctx.save()
    if (lost) ctx.globalAlpha *= 1 - 0.5 * dim
    if (won) glowLogo(ctx, logo, lx, ly, L, L, 'rgba(255,255,255,.75)', 8, glow)
    if (!drawLogoDim(ctx, logo, lx, ly, L, L, lost ? dim : 0) && team) {
      ctx.font = f(11, 800)
      ctx.fillStyle = 'rgba(255,255,255,.7)'
      ctx.textAlign = 'center'
      ctx.fillText(initials(team), lx + L / 2, cy + 0.5)
      ctx.textAlign = 'left'
    }
    ctx.restore()
    // name
    const nx = lx + L + 9
    const crown = won && p === crowned
    ctx.font = known ? f(17, 700) : f(13, 600)
    ctx.fillStyle = !known ? 'rgba(255,255,255,.75)' : p === 'bye' ? rgba(st.muted, 0.9) : won ? st.win : lost ? rgba(st.lose, fade) : st.text
    const label = known ? name(l, p) : fromText(c, slot, lay.nums)
    const sw = typeof p === 'number' ? styledName(ctx, `${m.id}:${slot}`, label, nx, cy + 0.5, x + NW - 4 - nx - (crown ? 18 : 0), { won, lost, fade, glow, glowC: rgba(st.accent, 0.8), blur: 9 }) : null
    if (sw != null) {
      if (crown) drawCrown(ctx, nx + sw + 13, cy, st.win)
    } else {
      const shown = fit(ctx, label, x + NW - 4 - nx - (crown ? 18 : 0))
      if (won) glowText(ctx, shown, nx, cy + 0.5, 17, rgba(st.accent, 0.8), 9, glow)
      if (typeof p === 'number') outlineText(ctx, st, shown, nx, cy + 0.5, won, lost ? fade : 1)
      ctx.fillText(shown, nx, cy + 0.5)
      if (crown) drawCrown(ctx, nx + ctx.measureText(shown).width + 13, cy, st.win)
    }
    ctx.restore()
    if (known && reveal < 1) {
      ctx.font = f(13, 600)
      ctx.fillStyle = `rgba(255,255,255,${0.75 * (1 - reveal)})`
      ctx.fillText(fromText(c, slot, lay.nums), nx, cy + 0.5)
    }
    // score, in the middle of the score plate's visible part
    if (!pending && typeof p === 'number') {
      ctx.save()
      ctx.globalAlpha *= reveal
      ctx.font = f(17, 700)
      ctx.textAlign = 'center'
      ctx.fillStyle = won ? st.win : lost ? rgba(st.lose, fade) : st.text
      ctx.fillText(score != null ? String(score) : m.winner !== null ? (won ? 'W' : '–') : '0', x + NW + P + (mx.scoreW - 2 * P) / 2, cy + 0.5)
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
