import type { AnimAfter, AnimEasing, AnimType, Doc, Layer, LayerAnim } from '../types'
import { boundsOf, layerRect, type Rect } from './geometry'
import { rowIntroLength } from './tableDraw'
import { chainOf, depthOf, inGroup, layerChain } from './groups'

/**
 * Layer animations (PowerPoint-style entrances). A layer's look at time `t` (seconds since the
 * overlay started) comes from `animState`; the shared renderer applies it, so the editor preview,
 * GIF/MP4 export and the live OBS page all play the same thing.
 */

export const ANIM_TYPES: { type: AnimType; label: string }[] = [
  { type: 'fade', label: 'Fade' },
  { type: 'fly-left', label: 'Fly in from left' },
  { type: 'fly-right', label: 'Fly in from right' },
  { type: 'fly-up', label: 'Fly in from bottom' },
  { type: 'fly-down', label: 'Fly in from top' },
  { type: 'zoom', label: 'Zoom' },
  { type: 'pop', label: 'Pop' },
  { type: 'bounce', label: 'Bounce' },
  { type: 'wipe', label: 'Wipe' },
  { type: 'typewriter', label: 'Typewriter' },
]

export const EASINGS: { easing: AnimEasing; label: string }[] = [
  { easing: 'ease-out', label: 'Smooth stop' },
  { easing: 'ease-in-out', label: 'Smooth' },
  { easing: 'back', label: 'Overshoot' },
  { easing: 'linear', label: 'Linear' },
]

export const AFTERS: { after: AnimAfter; label: string }[] = [
  { after: 'stay', label: 'Stay' },
  { after: 'exit', label: 'Leave' },
  { after: 'loop', label: 'Loop' },
]

export function defaultAnim(type: AnimType = 'fade'): LayerAnim {
  return {
    type,
    duration: type === 'typewriter' ? 1.5 : type === 'bounce' ? 0.9 : 0.6,
    delay: 0,
    easing: type === 'pop' ? 'back' : 'ease-out',
    after: 'stay',
    hold: 3,
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

export const EASE: Record<AnimEasing, (p: number) => number> = {
  linear: p => p,
  'ease-out': p => 1 - (1 - p) ** 3,
  'ease-in-out': p => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
  back: p => { const c = 1.70158; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2 },
}

function bounceOut(p: number) {
  const n = 7.5625, d = 2.75
  if (p < 1 / d) return n * p * p
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375
  return n * (p -= 2.625 / d) * p + 0.984375
}

/** Length of one run (or one loop cycle) of an animation. */
export const animLength = (a: LayerAnim) => a.delay + a.duration + (a.after === 'stay' ? 0 : a.hold + a.duration)

/** a group's visible layers, in its sub-groups too */
const visibleMembers = (doc: Doc, g: string) => doc.layers.filter(l => l.visible && inGroup(doc, l, g))
/** the groups inside `g` (any depth) with an animation of their own */
const innerFx = (doc: Doc, g: string) => Object.keys(doc.groupFx ?? {}).filter(x => x !== g && chainOf(doc, x).includes(g))
/** groups with an animation or loop that still have something visible */
const activeGroups = (doc: Doc) => Object.keys(doc.groupFx ?? {}).filter(g => visibleMembers(doc, g).length)

/**
 * One cycle of a looping group: the longest of its own animation and its elements' (one cycle each),
 * plus the pause. null = the group does not loop.
 */
export function groupPeriod(doc: Doc, g: string): number | null {
  const fx = doc.groupFx?.[g]
  if (!fx || fx.loop == null) return null
  let base = fx.anim ? animLength(fx.anim) : 0
  for (const l of visibleMembers(doc, g)) if (l.anim) base = Math.max(base, animLength(l.anim))
  // a sub-group's own entrance plays inside each cycle too
  for (const x of innerFx(doc, g)) { const a = doc.groupFx[x].anim; if (a) base = Math.max(base, animLength(a)) }
  const p = base + fx.loop
  return p > 0 ? p : null
}

/** time inside a group: looping groups restart every cycle, so everything in them stays in sync */
export function groupTime(doc: Doc, g: string | null, t: number) {
  const p = g ? groupPeriod(doc, g) : null
  // rounded so the same moment in every cycle draws exactly the same frame
  return p ? Math.round((t % p) * 1e4) / 1e4 : t
}

/** How long the whole overlay's animation takes; 0 = nothing animates. Entrances get a short rest at the end. */
export function timelineLength(doc: Doc): number {
  let end = 0
  const looping = new Set(activeGroups(doc).filter(g => groupPeriod(doc, g)))
  // inside a looping group everything is covered by its cycle
  const inLoop = (chain: string[]) => chain.some(g => looping.has(g))
  for (const l of doc.layers) {
    if (!l.anim || !l.visible || inLoop(layerChain(doc, l))) continue
    end = Math.max(end, animLength(l.anim) + (l.anim.after === 'stay' ? 1 : 0))
  }
  // a table's rows coming in one after another
  for (const l of doc.layers) if (l.kind === 'table' && l.visible && l.rowIntro) end = Math.max(end, rowIntroLength(l) + 0.5)
  for (const g of activeGroups(doc)) {
    if (inLoop(chainOf(doc, g).slice(1))) continue
    const fx = doc.groupFx[g], p = groupPeriod(doc, g)
    if (p) end = Math.max(end, p) // exactly one cycle, so an exported GIF loops seamlessly
    else if (fx.anim) end = Math.max(end, animLength(fx.anim) + (fx.anim.after === 'stay' ? 1 : 0))
  }
  return Math.round(end * 100) / 100
}

export const hasAnimations = (doc: Doc) => doc.layers.some(l => l.visible && !!l.anim) || activeGroups(doc).length > 0

/** true while something still changes after `t` (an entrance/exit not finished yet, or a loop) */
export function animatingAt(doc: Doc, t: number) {
  for (const g of activeGroups(doc)) {
    const fx = doc.groupFx[g]
    if (groupPeriod(doc, g) || (fx.anim && t < animLength(fx.anim))) return true
  }
  return doc.layers.some(l => l.visible && ((l.anim && (l.anim.after === 'loop' || t < animLength(l.anim))) || (l.kind === 'table' && !!l.rowIntro && t < rowIntroLength(l))))
}

/** 0 = not shown yet / gone, 1 = fully in: where the animation is at time t. */
function progress(a: LayerAnim, t: number): number {
  const cycle = animLength(a)
  const tt = a.after === 'loop' && cycle > 0 ? t % cycle : t
  if (tt < a.delay) return 0
  const inEnd = a.delay + a.duration
  if (tt < inEnd) return a.duration > 0 ? (tt - a.delay) / a.duration : 1
  if (a.after === 'stay' || tt < inEnd + a.hold) return 1
  const outEnd = inEnd + a.hold + a.duration
  if (tt < outEnd) return a.duration > 0 ? 1 - (tt - inEnd - a.hold) / a.duration : 0
  return 0
}

export interface AnimState {
  alpha: number
  dx: number
  dy: number
  scale: number
  /** 0..1: how much of the layer is revealed from the left (wipe) */
  reveal: number
  /** 0..1: share of the characters shown (typewriter on text) */
  chars: number
}

const SHOWN: AnimState = { alpha: 1, dx: 0, dy: 0, scale: 1, reveal: 1, chars: 1 }

/**
 * Look of an animated box at time t. `text`: typewriter reveals characters instead of wiping.
 * `t` undefined = the finished, still look (editing, PNG).
 */
export function boxState(a: LayerAnim | null, t: number | undefined, box: Rect, W: number, H: number, text: boolean): AnimState | null {
  if (!a || t === undefined) return null
  const p = clamp01(progress(a, t))
  if (p >= 1) return SHOWN
  if (p <= 0) return { ...SHOWN, alpha: 0 }
  const e = EASE[a.easing](p)
  const { x: X, y: Y, w, h } = box
  const s = { ...SHOWN }
  switch (a.type) {
    case 'fade': s.alpha = e; break
    // fly from just outside the canvas edge
    case 'fly-left': s.dx = -(X + w) * (1 - e); break
    case 'fly-right': s.dx = (W - X) * (1 - e); break
    case 'fly-up': s.dy = (H - Y) * (1 - e); break
    case 'fly-down': s.dy = -(Y + h) * (1 - e); break
    case 'zoom': s.scale = 0.3 + 0.7 * e; s.alpha = clamp01(p * 2); break
    case 'pop': s.scale = Math.max(0.001, e); s.alpha = clamp01(p * 4); break
    case 'bounce': s.dy = -(Y + h) * (1 - bounceOut(p)); break
    case 'wipe': s.reveal = clamp01(e); break
    case 'typewriter': if (text) s.chars = p; else s.reveal = p; break
  }
  return s
}

/** A layer's animated look at time t (already in its group's time). */
export const animState = (l: Layer, t: number | undefined, W: number, H: number) =>
  boxState(l.anim, t, layerRect(l, W, H), W, H, l.kind === 'text')

export interface GroupFrame {
  /** time inside the group (looping groups wrap) */
  t: number
  /** the group's own animated look (null = none) */
  state: AnimState | null
  box: Rect
}

/**
 * Per-group timing and block animation, for the renderer. `t` is the overlay clock; `groupT` holds
 * groups whose own clock was restarted (replay): their animations run from that moment instead.
 * A group inside another runs on its parent's time (a looping parent restarts it every cycle).
 */
export function groupFrames(doc: Doc, t: number | undefined, groupT: Record<string, number> = {}): Map<string, GroupFrame> {
  const out = new Map<string, GroupFrame>()
  const ids = [...new Set([...activeGroups(doc), ...Object.keys(groupT).filter(g => doc.groups[g])])]
  // parents first, so their time is known when their sub-groups are worked out
  ids.sort((a, b) => depthOf(doc, a) - depthOf(doc, b))
  for (const g of ids) {
    const up = chainOf(doc, g).slice(1).find(p => out.has(p))
    const base = groupT[g] ?? (up ? out.get(up)!.t : t)
    if (base === undefined) continue
    const gt = groupTime(doc, g, base)
    const box = boundsOf(visibleMembers(doc, g), doc.width, doc.height)
    out.set(g, { t: gt, state: boxState(doc.groupFx?.[g]?.anim ?? null, gt, box, doc.width, doc.height, false), box })
  }
  return out
}

/**
 * The frames of the groups a layer is in, outer first (only groups that animate or replay), and the
 * time its own animation runs on: the innermost such group's, else the overlay's.
 */
export function layerFrames(doc: Doc, frames: Map<string, GroupFrame>, l: Layer, t: number | undefined) {
  if (!l.group || !frames.size) return { list: [] as GroupFrame[], t }
  const list = layerChain(doc, l).map(g => frames.get(g)).filter((f): f is GroupFrame => !!f).reverse()
  return { list, t: list.length ? list[list.length - 1].t : t }
}

/** true while a group (its block or any element) still changes after its own time t */
export function groupAnimatingAt(doc: Doc, g: string, t: number) {
  const fx = doc.groupFx?.[g]
  if (groupPeriod(doc, g) || (fx?.anim && t < animLength(fx.anim))) return true
  return visibleMembers(doc, g).some(l => l.anim && (l.anim.after === 'loop' || t < animLength(l.anim)))
}

/** one full run of a group: its loop cycle, or until its last animation ends */
export function groupPassLength(doc: Doc, g: string) {
  const p = groupPeriod(doc, g)
  if (p) return p
  const fx = doc.groupFx?.[g]
  let end = fx?.anim ? animLength(fx.anim) : 0
  for (const l of visibleMembers(doc, g)) if (l.anim) end = Math.max(end, animLength(l.anim))
  return end
}

/** groups with something to replay */
export const groupHasAnimation = (doc: Doc, g: string) => !!doc.groupFx?.[g] || visibleMembers(doc, g).some(l => l.anim)
