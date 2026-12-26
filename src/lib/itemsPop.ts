import type { ItemsLayer } from '../types'
import { layerHeight, layerX, layerY } from './geometry'

/**
 * Player's Item showing: off screen until Show is pressed, then it flies in from its side, stays its
 * hold time (or until Hide), and sinks back out the way it came.
 *
 * Timed locally, like the ad break and the eliminated marks: a Show (or Hide) press is a count that
 * goes up; each renderer (editor, OBS) plays it when it sees the count rise, so a slow publish never
 * cuts it short. A count seen first (loading, switching slides) or going down (undo) plays nothing.
 */

interface St { cue: number; hide: number; start: number; exit: number; sp: number }
const states = new Map<string, St>()

/**
 * While it stays on screen nothing needs redrawing; when its time is up it must start leaving. A timer
 * wakes the renderers (editor, OBS) then, instead of them redrawing every frame through the hold.
 */
const wakers = new Set<() => void>()
export function onPopWake(f: () => void) { wakers.add(f); return () => { wakers.delete(f) } }
const timers = new Map<string, ReturnType<typeof setTimeout>>()
function wakeAt(id: string, at: number) {
  clearTimeout(timers.get(id))
  if (!Number.isFinite(at)) { timers.delete(id); return }
  timers.set(id, setTimeout(() => { timers.delete(id); for (const f of wakers) f() }, Math.max(0, at - performance.now())))
}

const easeOut = (x: number) => 1 - (1 - x) ** 3
const easeIn = (x: number) => x ** 3

/** 0..1 how far it is on screen now (0 = off) */
function progress(l: ItemsLayer, now: number): number {
  const p = l.pop
  const sp = Math.max(0.05, p.speed) * 1000
  let s = states.get(l.id)
  if (!s) {
    if (states.size > 500) states.clear()
    s = { cue: p.cue, hide: p.hideCue, start: -Infinity, exit: -Infinity, sp }
    states.set(l.id, s)
  }
  const at = (t: number) => (t < s!.start ? 0 : t < s!.exit ? easeOut(Math.min(1, (t - s!.start) / sp)) : 1 - easeIn(Math.min(1, (t - s!.exit) / sp)))
  if (p.cue > s.cue) {
    // Show: from where it is now (still leaving, it turns round smoothly)
    const from = at(now)
    s.start = now - (from > 0 ? (1 - Math.cbrt(1 - from)) * sp : 0)
    s.exit = p.hold > 0 ? s.start + sp + p.hold * 1000 : Infinity
    s.sp = sp
    wakeAt(l.id, s.exit)
  }
  if (p.hideCue > s.hide && now < s.exit + sp && now >= s.start) {
    // Hide: leave now, from where it is (still coming in, it turns round smoothly)
    const k = at(now)
    s.exit = Math.min(s.exit, now - Math.cbrt(1 - k) * sp)
    s.sp = sp
    wakeAt(l.id, -Infinity)
  }
  s.cue = p.cue
  s.hide = p.hideCue
  return at(now)
}

export interface PopFrame { p: number; dx: number; dy: number }

/** Where it is now. `instant` (exports, thumbnails): fully shown, without touching the timing. */
export function popFrame(l: ItemsLayer, W: number, H: number, instant: boolean): PopFrame {
  if (instant) return { p: 1, dx: 0, dy: 0 }
  const p = progress(l, performance.now())
  if (p >= 1) return { p, dx: 0, dy: 0 }
  // all the way off its side of the canvas
  const x = layerX(l, W), y = layerY(l, H), h = layerHeight(l), gap = 8
  const off = l.pop.from === 'bottom' ? [0, H - y + gap] : l.pop.from === 'top' ? [0, -(y + h + gap)] : l.pop.from === 'left' ? [-(x + l.w + gap), 0] : [W - x + gap, 0]
  return { p, dx: off[0] * (1 - p), dy: off[1] * (1 - p) }
}

/** true while one is flying in or out (the editor and OBS keep redrawing until it settles; not while it stays) */
export function popAnimating() {
  const now = performance.now()
  for (const s of states.values()) {
    if (now >= s.start && now < s.start + s.sp + 50) return true
    if (now >= s.exit && now < s.exit + s.sp + 50) return true
  }
  return false
}
