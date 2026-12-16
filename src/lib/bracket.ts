import type { BracketLayer, BracketResult, BracketStyle, MatchInfo } from '../types'

/**
 * Tournament brackets: single and double elimination, any number of players (2…128).
 *
 * The matches are never stored: they follow from the player count and the format (`matchesOf`),
 * and who plays in each one follows from the seeds and the results (`resolve`). Only the results
 * are kept, keyed by match id, so renaming a player never breaks anything and a bracket in a saved
 * project or a live OBS scene is just a little data.
 *
 *  - seeding: the standard order (1 v 16, 8 v 9, 5 v 12…), padded to a power of two with byes; a
 *    player facing a bye goes through on their own, and byes never drop into the lower bracket
 *  - single elimination: rounds W1…Wk, optionally a match for 3rd place (P3)
 *  - double elimination: the upper bracket W1…Wk, the lower bracket L1…L(2k-2) (odd rounds pair
 *    the lower bracket's winners, even rounds take the players dropping from the upper bracket,
 *    every other round in reverse order to avoid quick rematches), the grand final GF1, and GF2
 *    when the lower-bracket player wins GF1 (if `reset` is on)
 */

export const MAX_PLAYERS = 128

export const DEFAULT_STYLE: BracketStyle = {
  font: 'Inter', card: '#1b1f27', text: '#f2f4f8', muted: '#7d8696', accent: '#ff5a36', line: '#3a414e', nameFont: 'Bebas Neue', win: '#9be8b0',
  cardFill: 'solid', card2: '#3a2350', cardAngle: 90,
  lose: '#f2f4f8', outlineW: 0, outlineC: '#000000', winOutlineC: '#000000', lineW: 2, pathW: 2.6,
}

/** the esports look of the sample: dark panels, mint winners, condensed names */
export const ESPORTS_STYLE: Omit<BracketStyle, 'font' | 'nameFont' | 'cardFill' | 'card2' | 'cardAngle' | 'outlineW' | 'outlineC' | 'winOutlineC' | 'lineW' | 'pathW'> = {
  card: '#15181d', text: '#f4f6f8', muted: '#6c727c', accent: '#9be8b0', line: '#c9ced6', win: '#9be8b0', lose: '#f4f6f8',
}

/** the look of a design: colours, card fill and fonts (switching the design applies it) */
export type DesignLook = Omit<BracketStyle, 'outlineW' | 'outlineC' | 'winOutlineC' | 'lineW' | 'pathW'> & Partial<Pick<BracketStyle, 'lineW' | 'pathW'>>

/** a sports-broadcast graphic: navy cards with a cyan edge, thin white lines, a title banner and a footer strip */
export const BROADCAST_STYLE: DesignLook = {
  font: 'Montserrat', nameFont: 'Oswald', card: '#121a3e', card2: '#1d2a5c', cardFill: 'solid', cardAngle: 0,
  text: '#ffffff', muted: '#8f9bc6', accent: '#2ed3f6', line: '#e9edf7', win: '#2ed3f6', lose: '#8f9bc6', lineW: 1.5, pathW: 2.6,
}

/** neon chevrons: blue → magenta name plates, dark score plates, cyan lines, date and time over each match */
export const NEON_STYLE: DesignLook = {
  font: 'Montserrat', nameFont: 'Montserrat', card: '#2c64b4', card2: '#e04de6', cardFill: 'gradient', cardAngle: 0,
  text: '#ffffff', muted: '#8d94a6', accent: '#22d3f2', line: '#1ab8e2', win: '#ffffff', lose: '#c3c9da', lineW: 2, pathW: 3,
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** "2026-11-04" → "4 NOV 2026" */
export function formatMatchDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return ''
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`
}

export const EMPTY_INFO: MatchInfo = { date: '', time: '', bo: null }
export const matchInfo = (l: Pick<BracketLayer, 'info'>, id: string): MatchInfo => l.info[id] ?? EMPTY_INFO
/** best of N for a match (its own, else the bracket's default); 0 = not shown */
export const matchBo = (l: Pick<BracketLayer, 'info' | 'bestOf'>, id: string) => matchInfo(l, id).bo ?? l.bestOf

/** the logo of a player, if one was imported */
export const logoOf = (l: Pick<BracketLayer, 'logos'>, name: string | undefined) => (name ? l.logos[name.trim()] : undefined)

/* ---------- matches ---------- */

export type Side = 'W' | 'L' | 'GF' | 'P3'
export type Slot = { seed: number } | { win: string } | { lose: string }

export interface MatchDef {
  id: string
  side: Side
  /** round within its side, from 1 */
  round: number
  /** position within its round, from 0 */
  index: number
  a: Slot
  b: Slot
  /** the match number shown on the card (from 1) */
  num: number
}

/** 1, 16, 8, 9, 4, 13, 5, 12… : who meets whom in round 1 (for `size` a power of two) */
export function seedOrder(size: number): number[] {
  let cur = [1]
  while (cur.length < size) {
    const n = cur.length * 2
    cur = cur.flatMap(s => [s, n + 1 - s])
  }
  return cur
}

export const bracketSize = (n: number) => Math.max(2, 2 ** Math.ceil(Math.log2(Math.max(2, n))))

export interface BracketShape { format: BracketLayer['format']; players: number; third: boolean; reset: boolean }

/** All matches of a bracket, in an order where every match comes after the ones it depends on. */
export function matchesOf(b: BracketShape): MatchDef[] {
  const P = bracketSize(b.players), k = Math.log2(P)
  const out: Omit<MatchDef, 'num'>[] = []
  const W = (r: number, i: number) => `W${r}-${i}`, L = (r: number, i: number) => `L${r}-${i}`
  const order = seedOrder(P)
  for (let r = 1; r <= k; r++) {
    const n = P >> r
    for (let i = 0; i < n; i++) {
      out.push(r === 1
        ? { id: W(1, i), side: 'W', round: 1, index: i, a: { seed: order[2 * i] }, b: { seed: order[2 * i + 1] } }
        : { id: W(r, i), side: 'W', round: r, index: i, a: { win: W(r - 1, 2 * i) }, b: { win: W(r - 1, 2 * i + 1) } })
    }
  }
  const double = b.format === 'double' && k >= 2
  if (!double) {
    if (b.third && k >= 2) out.push({ id: 'P3', side: 'P3', round: 1, index: 0, a: { lose: W(k - 1, 0) }, b: { lose: W(k - 1, 1) } })
  } else {
    // L1: the losers of the upper bracket's first round, in pairs
    for (let i = 0; i < P / 4; i++) out.push({ id: L(1, i), side: 'L', round: 1, index: i, a: { lose: W(1, 2 * i) }, b: { lose: W(1, 2 * i + 1) } })
    for (let m = 1; m <= k - 1; m++) {
      // L(2m): the lower bracket's winners against the players dropping from upper round m+1
      const n = P >> (m + 1)
      for (let i = 0; i < n; i++) {
        const drop = m % 2 === 1 ? n - 1 - i : i
        out.push({ id: L(2 * m, i), side: 'L', round: 2 * m, index: i, a: { win: L(2 * m - 1, i) }, b: { lose: W(m + 1, drop) } })
      }
      // L(2m+1): those winners in pairs
      if (m < k - 1) {
        for (let i = 0; i < n / 2; i++) out.push({ id: L(2 * m + 1, i), side: 'L', round: 2 * m + 1, index: i, a: { win: L(2 * m, 2 * i) }, b: { win: L(2 * m, 2 * i + 1) } })
      }
    }
    out.push({ id: 'GF1', side: 'GF', round: 1, index: 0, a: { win: W(k, 0) }, b: { win: L(2 * k - 2, 0) } })
    if (b.reset) out.push({ id: 'GF2', side: 'GF', round: 2, index: 0, a: { win: 'GF1' }, b: { lose: 'GF1' } })
  }
  // numbered the way they are played: upper and lower rounds interleaved, finals last
  const when = (d: Omit<MatchDef, 'num'>) => d.side === 'W' ? d.round * 2 - 1 : d.side === 'L' ? d.round + 0.5 : d.side === 'P3' ? 999 : 1000 + d.round
  const nums = new Map([...out].sort((x, y) => when(x) - when(y) || x.index - y.index).map((d, i) => [d.id, i + 1]))
  return out.map(d => ({ ...d, num: nums.get(d.id)! }))
}

/* ---------- who plays, who won ---------- */

/** a player (index into `players`), a bye, or not known yet */
export type Who = number | 'bye' | null

export interface Match extends MatchDef {
  p1: Who
  p2: Who
  res: BracketResult
  winner: Who
  loser: Who
  /** both players known, no winner yet */
  ready: boolean
  /** decided without being played (a bye) */
  walkover: boolean
  /** not played at all (the second grand final when the upper-bracket player won the first) */
  unused: boolean
}

const EMPTY: BracketResult = { s1: null, s2: null, win: null }

export function resolve(b: Pick<BracketLayer, 'format' | 'players' | 'third' | 'reset' | 'results'>): Match[] {
  const n = b.players.length
  const defs = matchesOf({ format: b.format, players: n, third: b.third, reset: b.reset })
  const byId = new Map<string, Match>()
  const who = (s: Slot): Who => 'seed' in s ? (s.seed <= n ? s.seed - 1 : 'bye') : 'win' in s ? byId.get(s.win)?.winner ?? null : byId.get(s.lose)?.loser ?? null
  for (const d of defs) {
    const p1 = who(d.a), p2 = who(d.b)
    const res = b.results[d.id] ?? EMPTY
    let winner: Who = null, loser: Who = null, walkover = false, unused = false
    if (d.id === 'GF2') {
      // only played when the lower-bracket player won the first grand final
      const gf1 = byId.get('GF1')
      unused = !gf1 || gf1.winner === null || gf1.winner === gf1.p1
    }
    if (p1 === 'bye' && p2 === 'bye') { winner = 'bye'; loser = 'bye'; walkover = true }
    else if (p1 === 'bye' && typeof p2 === 'number') { winner = p2; loser = 'bye'; walkover = true }
    else if (p2 === 'bye' && typeof p1 === 'number') { winner = p1; loser = 'bye'; walkover = true }
    else if (typeof p1 === 'number' && typeof p2 === 'number' && res.win && !unused) {
      winner = res.win === 1 ? p1 : p2
      loser = res.win === 1 ? p2 : p1
    }
    const ready = typeof p1 === 'number' && typeof p2 === 'number' && winner === null && !unused
    const m: Match = { ...d, p1, p2, res, winner, loser, ready, walkover, unused }
    byId.set(d.id, m)
  }
  return [...byId.values()]
}

/**
 * How many matches are really played (byes left out, a reset final not counted). Every match gives
 * one player a loss: in single elimination everyone but the champion loses once (n - 1, plus the
 * match for 3rd place when there are two real semi-final losers); in double elimination everyone
 * but the champion loses twice (2n - 2), the champion none when the grand final is not reset.
 */
export function matchCount(b: Pick<BracketLayer, 'format' | 'players' | 'third'>): number {
  const n = b.players.length
  if (n < 2) return 0
  if (b.format === 'double' && n >= 3) return 2 * n - 2
  return n - 1 + (b.format === 'single' && b.third && n >= 4 ? 1 : 0)
}

/** The tournament's winner, once decided. */
export function championOf(ms: Match[]): number | null {
  const last = (id: string) => ms.find(m => m.id === id)
  const gf2 = last('GF2'), gf1 = last('GF1')
  const final = gf2 && !gf2.unused ? gf2 : gf1 ?? ms.filter(m => m.side === 'W').at(-1)
  return typeof final?.winner === 'number' ? final.winner : null
}

/** Results that no longer fit (a match whose players changed) are dropped, keeping the rest. */
export function setResult(b: BracketLayer, id: string, r: BracketResult): Record<string, BracketResult> {
  const results = { ...b.results }
  if (r.win == null && r.s1 == null && r.s2 == null) delete results[id]
  else results[id] = r
  // a different winner upstream can change who plays downstream: clear the results that depended on it
  for (let pass = 0; pass < 8; pass++) {
    const ms = resolve({ ...b, results })
    let changed = false
    for (const m of ms) {
      const kept = results[m.id]
      if (!kept) continue
      if (typeof m.p1 !== 'number' || typeof m.p2 !== 'number' || m.unused) { delete results[m.id]; changed = true }
    }
    if (!changed) break
  }
  return results
}

/* ---------- names of rounds ---------- */

export function roundTitle(side: Side, round: number, rounds: number, double: boolean): string {
  if (side === 'GF') return round === 1 ? 'Grand Final' : 'Grand Final Reset'
  if (side === 'P3') return '3rd Place'
  if (side === 'L') return round === rounds ? 'Lower Final' : `Lower Round ${round}`
  const left = rounds - round
  if (left === 0) return double ? 'Upper Final' : 'Final'
  if (left === 1) return double ? 'Upper Semifinals' : 'Semifinals'
  if (left === 2) return double ? 'Upper Quarterfinals' : 'Quarterfinals'
  return double ? `Upper Round ${round}` : `Round ${round}`
}
