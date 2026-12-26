import type { Doc, Layer } from '../types'
import { chainOf, inGroup, layerChain } from './groups'
import { boundsOf, layerRect, type Rect } from './geometry'
import { clawsAnimating } from './fxart'
import { elimFxBusy } from './elimFx'

/**
 * "Eliminated" marks: a marked layer (picture, frame, text) or a whole group / template turns grey
 * and nearly black, and a skull pops up over it, in front of everything. Meant for scoreboards and
 * player cards: tick a player off and OBS shows it within a second.
 *
 * Switching a mark on or off animates (darken + skull pop) for MARK_MS. Each renderer (editor, OBS)
 * notices the change itself, so no timestamps travel in the scene; exports draw the end state.
 */

export const MARK_MS = 650

/** a group counts as marked when every one of its (visible) members is */
export const isMarked = (l: Layer) => !!l.dead

/* ---------- transitions ---------- */

const states = new Map<string, { on: boolean; at: number }>()
const bootAt = typeof performance !== 'undefined' ? performance.now() : 0

/**
 * 0..1 how far `key` is into its marked look. A key first seen while the page is still loading starts
 * settled (no animation on load); one first seen later (a group just marked) animates in.
 */
export function markProgress(key: string, on: boolean, instant: boolean): number {
  if (instant) return on ? 1 : 0
  const now = performance.now()
  let s = states.get(key)
  if (!s) {
    if (states.size > 2000) states.clear()
    s = { on, at: on && now - bootAt > 1500 ? now : -Infinity }
    states.set(key, s)
  } else if (s.on !== on) {
    // reversing halfway continues from where it was
    const done = Math.min(1, (now - s.at) / MARK_MS)
    s.at = now - (1 - done) * MARK_MS
    s.on = on
  }
  const k = Math.min(1, Math.max(0, (now - s.at) / MARK_MS))
  return on ? k : 1 - k
}

/** true while any mark is still animating (the editor and OBS keep redrawing until it settles) */
export const marksAnimating = () => {
  const now = performance.now()
  for (const s of states.values()) if (now - s.at < MARK_MS) return true
  // the hook counter's claw marks slashing in, and an eliminated effect playing, count as marks too
  return clawsAnimating() || elimFxBusy()
}

/** when `key` was last marked (performance.now ms); -Infinity when it is not, or was already at load */
export function markStart(key: string) {
  const s = states.get(key)
  return s?.on ? s.at : -Infinity
}

export const docHasMarks = (doc: Doc) => doc.layers.some(l => l.dead)

/* ---------- where the skulls go ---------- */

export interface SkullSpot { key: string; on: boolean; box: Rect }

/**
 * One skull per fully marked group (centred on the group), and one per marked layer that is not part
 * of such a group. Unmarked groups / layers are listed too (on: false) so a removed mark animates out.
 */
export function skullSpots(doc: Doc): SkullSpot[] {
  const { width: W, height: H } = doc
  const out: SkullSpot[] = []
  // a group of several layers, all marked, gets one skull; inside a marked group, only the outer one does
  const info = Object.keys(doc.groups).map(g => {
    const members = doc.layers.filter(l => l.visible && inGroup(doc, l, g))
    return { g, members, on: members.length > 1 && members.every(l => l.dead) }
  }).filter(x => x.members.length > 1)
  const wholeGroups = new Set(info.filter(x => x.on).map(x => x.g))
  for (const { g, members, on } of info) out.push({ key: 'g:' + g, on: on && !chainOf(doc, g).slice(1).some(p => wholeGroups.has(p)), box: boundsOf(members, W, H) })
  for (const l of doc.layers) {
    if (!l.visible) continue
    out.push({ key: 'l:' + l.id, on: !!l.dead && !layerChain(doc, l).some(g => wholeGroups.has(g)), box: layerRect(l, W, H) })
  }
  return out
}

/* ---------- drawing ---------- */

let skull: HTMLCanvasElement | null = null

/** the skull, drawn once at 256 px with its glow (vector, so it looks the same on every OS, unlike an emoji) */
function skullSprite() {
  if (skull) return skull
  skull = Object.assign(document.createElement('canvas'), { width: 256, height: 256 })
  const x = skull.getContext('2d')!
  const shape = () => {
    x.beginPath()
    x.ellipse(128, 108, 84, 80, 0, 0, Math.PI * 2)
    x.roundRect(80, 136, 96, 76, 20)
  }
  // dark-red glow behind, then the bone shape with an outline
  x.save()
  x.shadowColor = 'rgba(255,32,32,.75)'
  x.shadowBlur = 26
  x.fillStyle = '#f3efe6'
  shape()
  x.fill()
  x.restore()
  x.lineWidth = 7
  x.strokeStyle = '#141414'
  shape()
  x.stroke()
  x.fillStyle = '#f3efe6'
  shape()
  x.fill()
  x.fillStyle = '#121212'
  // eye sockets, nose, teeth
  x.beginPath(); x.ellipse(94, 116, 24, 27, 0.15, 0, Math.PI * 2); x.fill()
  x.beginPath(); x.ellipse(162, 116, 24, 27, -0.15, 0, Math.PI * 2); x.fill()
  x.beginPath(); x.moveTo(128, 146); x.lineTo(115, 170); x.lineTo(141, 170); x.closePath(); x.fill()
  x.lineWidth = 5
  x.strokeStyle = '#141414'
  x.beginPath()
  x.moveTo(90, 190); x.lineTo(166, 190)
  for (let tx = 100; tx <= 156; tx += 14) { x.moveTo(tx, 180); x.lineTo(tx, 208) }
  x.stroke()
  return skull
}

const backOut = (p: number) => { const c = 1.9; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2 }

/** a skull centred on `box`, popping in with `p` (0..1) */
export function drawSkull(ctx: CanvasRenderingContext2D, box: Rect, p: number) {
  if (p <= 0) return
  const size = Math.max(28, Math.min(420, Math.min(box.w, box.h) * 0.78))
  const k = size * backOut(Math.min(1, p))
  ctx.save()
  ctx.globalAlpha *= Math.min(1, p * 1.8)
  ctx.drawImage(skullSprite(), box.x + box.w / 2 - k / 2, box.y + box.h / 2 - k / 2, k, k)
  ctx.restore()
}

/* ---------- darkened layers ---------- */

/** scratch canvases sized to the area being darkened (they only grow, so no reallocation per layer) */
let scratchA: HTMLCanvasElement | null = null
let scratchB: HTMLCanvasElement | null = null
const atLeast = (c: HTMLCanvasElement | null, w: number, h: number) => {
  c ??= document.createElement('canvas')
  if (c.width < w) c.width = w
  if (c.height < h) c.height = h
  return c
}

/** darkened bitmaps of layers that do not move, keyed by the (immutable) layer object */
const cache = new WeakMap<object, { stamp: string; canvas: HTMLCanvasElement }>()

/**
 * Draw a layer greyed out and nearly black. `paint` draws the layer (with its animation) onto the
 * given context; `area` is where it can land. Uses canvas blend modes, not ctx.filter, which Safari lacks.
 *
 * Cost: the work happens on a canvas the size of `area` only, and for a still layer (`still` = the layer
 * object, plus a `stamp` of anything else it depends on) the result is kept and just copied on later
 * frames. Measured at 1080p: ~1 ms per layer per frame without these, ~0.02 ms with.
 */
export function drawMarked(ctx: CanvasRenderingContext2D, W: number, H: number, area: Rect, p: number,
  paint: (c: CanvasRenderingContext2D) => void, still?: object, stamp = '') {
  const x = Math.max(0, Math.floor(area.x)), y = Math.max(0, Math.floor(area.y))
  const w = Math.min(W, Math.ceil(area.x + area.w)) - x, h = Math.min(H, Math.ceil(area.y + area.h)) - y
  if (p < 1) paint(ctx) // fading in / out: the normal layer under the darkened one
  if (w <= 0 || h <= 0) return
  const key = `${stamp}|${x},${y},${w},${h}`
  let out = still ? cache.get(still) : undefined
  if (!out || out.stamp !== key) {
    const target = still ? (out?.canvas ?? document.createElement('canvas')) : (scratchB = atLeast(scratchB, w, h))
    if (still) { target.width = w; target.height = h }
    scratchA = atLeast(scratchA, w, h)
    const a = scratchA.getContext('2d')!, b = target.getContext('2d')!
    a.setTransform(1, 0, 0, 1, 0, 0)
    a.clearRect(0, 0, w, h)
    a.translate(-x, -y)
    paint(a)
    a.setTransform(1, 0, 0, 1, 0, 0)
    b.globalCompositeOperation = 'source-over'
    b.clearRect(0, 0, target.width, target.height)
    b.drawImage(scratchA, 0, 0, w, h, 0, 0, w, h)
    // remove the colour (saturation of black = none); this fills the empty area too…
    b.globalCompositeOperation = 'saturation'
    b.fillStyle = '#000'
    b.fillRect(0, 0, w, h)
    // …so cut it back to the layer's own shape, then sink it to near black (a hint of it stays)
    b.globalCompositeOperation = 'destination-in'
    b.drawImage(scratchA, 0, 0, w, h, 0, 0, w, h)
    b.globalCompositeOperation = 'source-atop'
    b.fillStyle = 'rgba(14,14,18,.78)'
    b.fillRect(0, 0, w, h)
    b.globalCompositeOperation = 'source-over'
    out = { stamp: key, canvas: target }
    if (still) cache.set(still, out)
  }
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = p
  ctx.drawImage(out.canvas, 0, 0, w, h, x, y, w, h)
  ctx.restore()
}
