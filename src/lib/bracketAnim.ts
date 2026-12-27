/**
 * Bracket result animations. When a match gets its winner, the winner's logo and name travel along
 * the bracket line into their row of the next match (which then reveals them), the line lights up
 * behind them, and the loser dims. Each renderer (editor, OBS) notices the change itself, like the
 * eliminated marks: nothing is timed in the scene, a page that just loaded shows everything settled,
 * and exports draw the end state.
 */

import type { BracketLayer } from '../types'

/** seconds: the trip along the line, the arrival reveal, the loser dimming */
export const TRAVEL = 1.15
export const REVEAL = 0.35
export const DIM = 0.5
/** how long a result animates, its trip taking `trip` seconds */
export const animTotal = (trip = TRAVEL) => trip + REVEAL + 0.2

const states = new Map<string, { v: string; at: number; total: number }>()

/**
 * Seconds since `key` (a bracket's match) got its current value (its winner), or Infinity when it
 * has been like this since the page loaded. `instant` (exports, thumbnails) never animates. `total`: how
 * long its animation runs (the canvas keeps redrawing that long).
 */
export function sinceChange(key: string, value: string, instant: boolean, total = animTotal()): number {
  if (instant) return Infinity
  const now = performance.now()
  const s = states.get(key)
  if (!s) {
    if (states.size > 5000) states.clear()
    // first seen: settled (a page that just loaded, or a match that just appeared)
    states.set(key, { v: value, at: -Infinity, total })
    return Infinity
  }
  s.total = total
  if (s.v !== value) { s.v = value; s.at = now }
  return (now - s.at) / 1000
}

/**
 * A bracket's view switching (Both / Upper only / Lower only), noticed by each renderer like the results:
 * the bracket as it was drawn last (`from`, with its own box) and how far the switch is (`p`, 0..1); null
 * when there is none (a page that just loaded shows the view as it is; exports never animate it).
 */
const switches = new Map<string, { view: string; last: BracketLayer; from: BracketLayer | null; at: number; dur: number }>()
export function viewSwitchOf(l: BracketLayer, instant: boolean): { from: BracketLayer; p: number } | null {
  if (instant) return null
  const s = switches.get(l.id)
  if (!s) {
    if (switches.size > 500) switches.clear()
    switches.set(l.id, { view: l.view, last: l, from: null, at: -Infinity, dur: 0 })
    return null
  }
  if (s.view !== l.view) {
    s.view = l.view
    if (l.switchFx !== 'none') { s.from = s.last; s.at = performance.now(); s.dur = l.switchDur }
    else s.from = null
  }
  s.last = l
  if (!s.from) return null
  const p = (performance.now() - s.at) / 1000 / Math.max(0.05, s.dur)
  if (p >= 1) { s.from = null; return null }
  return { from: s.from, p }
}

/** true while any bracket is still animating (the editor and OBS keep redrawing until it settles) */
export function bracketsAnimating() {
  const now = performance.now()
  for (const s of states.values()) if ((now - s.at) / 1000 < s.total) return true
  for (const s of switches.values()) if (s.from && (now - s.at) / 1000 < s.dur) return true
  return false
}

export const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2)
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

type Pt = [number, number]

const segLengths = (pts: Pt[]) => pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]))

/** the point `u` (0..1) of the way along a polyline */
export function pointAlong(pts: Pt[], u: number): Pt {
  const lens = segLengths(pts)
  let d = clamp01(u) * lens.reduce((a, b) => a + b, 0)
  for (let i = 0; i < lens.length; i++) {
    if (d <= lens[i] || i === lens.length - 1) {
      const k = lens[i] ? Math.min(1, d / lens[i]) : 0
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]
    }
    d -= lens[i]
  }
  return pts[pts.length - 1]
}

/** the first `u` (0..1) of a polyline */
export function pathUpTo(pts: Pt[], u: number): Pt[] {
  if (u >= 1) return pts
  const lens = segLengths(pts)
  let d = clamp01(u) * lens.reduce((a, b) => a + b, 0)
  const out: Pt[] = [pts[0]]
  for (let i = 0; i < lens.length; i++) {
    if (d <= lens[i]) { out.push(pointAlong([pts[i], pts[i + 1]], lens[i] ? d / lens[i] : 0)); return out }
    out.push(pts[i + 1])
    d -= lens[i]
  }
  return out
}
