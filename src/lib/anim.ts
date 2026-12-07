import type { AnimAfter, AnimEasing, AnimType, Doc, Layer, LayerAnim } from '../types'
import { layerHeight, layerX, layerY } from './geometry'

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

const EASE: Record<AnimEasing, (p: number) => number> = {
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

/** How long the whole overlay's animation takes; 0 = nothing animates. Entrances get a short rest at the end. */
export function timelineLength(doc: Doc): number {
  let end = 0
  for (const l of doc.layers) if (l.anim && l.visible) end = Math.max(end, animLength(l.anim) + (l.anim.after === 'stay' ? 1 : 0))
  return Math.round(end * 100) / 100
}

export const hasAnimations = (doc: Doc) => doc.layers.some(l => l.visible && !!l.anim)
/** true while some layer still changes after `t` (an entrance/exit not finished yet, or a loop) */
export const animatingAt = (doc: Doc, t: number) =>
  doc.layers.some(l => l.visible && l.anim && (l.anim.after === 'loop' || t < animLength(l.anim)))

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

/** The layer's animated look at time t; `t` undefined = the finished, still look (editing, PNG). */
export function animState(l: Layer, t: number | undefined, W: number, H: number): AnimState | null {
  const a = l.anim
  if (!a || t === undefined) return null
  const p = clamp01(progress(a, t))
  if (p >= 1) return SHOWN
  if (p <= 0) return { ...SHOWN, alpha: 0 }
  const e = EASE[a.easing](p)
  const X = layerX(l, W), Y = layerY(l, H), h = layerHeight(l)
  const s = { ...SHOWN }
  switch (a.type) {
    case 'fade': s.alpha = e; break
    // fly from just outside the canvas edge
    case 'fly-left': s.dx = -(X + l.w) * (1 - e); break
    case 'fly-right': s.dx = (W - X) * (1 - e); break
    case 'fly-up': s.dy = (H - Y) * (1 - e); break
    case 'fly-down': s.dy = -(Y + h) * (1 - e); break
    case 'zoom': s.scale = 0.3 + 0.7 * e; s.alpha = clamp01(p * 2); break
    case 'pop': s.scale = Math.max(0.001, e); s.alpha = clamp01(p * 4); break
    case 'bounce': s.dy = -(Y + h) * (1 - bounceOut(p)); break
    case 'wipe': s.reveal = clamp01(e); break
    case 'typewriter': if (l.kind === 'text') s.chars = p; else s.reveal = p; break
  }
  return s
}
