import type { Doc, Layer } from '../types'
import { boundsOf, layerRect, type Rect } from './geometry'
import { skullSprite3d } from './gl3d'
import { clawsAnimating } from './fxart'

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
  // the hook counter's claw marks slashing in count as marks too
  return clawsAnimating()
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
  const wholeGroups = new Set<string>()
  for (const g of Object.keys(doc.groups)) {
    const members = doc.layers.filter(l => l.group === g && l.visible)
    if (!members.length) continue
    const on = members.every(l => l.dead)
    if (on) wholeGroups.add(g)
    if (members.length > 1) out.push({ key: 'g:' + g, on, box: boundsOf(members, W, H) })
    else if (on) wholeGroups.delete(g) // a one-layer group is just that layer
  }
  for (const l of doc.layers) {
    if (!l.visible) continue
    out.push({ key: 'l:' + l.id, on: !!l.dead && !(l.group && wholeGroups.has(l.group)), box: layerRect(l, W, H) })
  }
  return out
}

/* ---------- drawing ---------- */

let skull: HTMLCanvasElement | null = null
let skullDark: HTMLCanvasElement | null = null

/** the skull in black (same shape), laid over it while it is turned edge-on */
function skullShade() {
  if (skullDark) return skullDark
  skullDark = Object.assign(document.createElement('canvas'), { width: 256, height: 256 })
  const x = skullDark.getContext('2d')!
  x.drawImage(skullSprite(), 0, 0)
  x.globalCompositeOperation = 'source-in'
  x.fillStyle = '#000'
  x.fillRect(0, 0, 256, 256)
  return skullDark
}

/**
 * The skull, drawn once at 256 px (vector, so it looks the same on every OS, unlike an emoji).
 * Semi-3D: bone shaded as if lit from the top-left (a rounded cranium, cheekbones, a shadow under the
 * cranium onto the jaw), sockets with depth, teeth shaded one by one, a cast shadow and the red glow.
 * Being drawn once, it can afford shadowBlur.
 */
function skullSprite() {
  if (skull) return skull
  skull = Object.assign(document.createElement('canvas'), { width: 256, height: 256 })
  const x = skull.getContext('2d')!
  const shape = (dx = 0, dy = 0) => {
    x.beginPath()
    x.ellipse(128 + dx, 106 + dy, 82, 78, 0, 0, Math.PI * 2)
    x.roundRect(82 + dx, 134 + dy, 92, 76, 20)
  }
  const eye = (cx: number, tilt: number) => { x.beginPath(); x.ellipse(cx, 114, 23, 26, tilt, 0, Math.PI * 2) }

  // red glow behind, and a soft shadow cast down-right
  x.save()
  x.shadowColor = 'rgba(255,32,32,.75)'
  x.shadowBlur = 26
  x.fillStyle = '#3a0a0a'
  shape()
  x.fill()
  x.restore()
  x.save()
  x.shadowColor = 'rgba(0,0,0,.6)'
  x.shadowBlur = 12
  x.shadowOffsetX = 6
  x.shadowOffsetY = 9
  x.fillStyle = '#000'
  shape()
  x.fill()
  x.restore()

  // the bone: lit top-left, falling off to a warm grey at the far side
  const bone = x.createRadialGradient(96, 62, 6, 128, 120, 150)
  bone.addColorStop(0, '#fffdf6')
  bone.addColorStop(0.35, '#efe8d8')
  bone.addColorStop(0.7, '#c9bfa9')
  bone.addColorStop(1, '#8f846f')
  x.fillStyle = bone
  shape()
  x.fill()
  // shading painted onto the bone only
  x.save()
  shape()
  x.clip()
  // the jaw sits back under the cranium
  const jaw = x.createLinearGradient(0, 138, 0, 212)
  jaw.addColorStop(0, 'rgba(60,45,30,.55)')
  jaw.addColorStop(0.25, 'rgba(60,45,30,.12)')
  jaw.addColorStop(1, 'rgba(60,45,30,.35)')
  x.fillStyle = jaw
  x.fillRect(70, 134, 120, 80)
  // the far (right) side turns away from the light
  const side = x.createLinearGradient(130, 0, 214, 0)
  side.addColorStop(0, 'rgba(70,55,40,0)')
  side.addColorStop(1, 'rgba(70,55,40,.45)')
  x.fillStyle = side
  x.fillRect(130, 20, 90, 200)
  // temples and cheekbones
  for (const [cx, cy, r, a] of [[62, 120, 26, 0.28], [194, 120, 26, 0.4], [96, 150, 16, 0.18], [160, 150, 16, 0.25]] as const) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r)
    g.addColorStop(0, `rgba(70,55,40,${a})`)
    g.addColorStop(1, 'rgba(70,55,40,0)')
    x.fillStyle = g
    x.fillRect(cx - r, cy - r, r * 2, r * 2)
  }
  // a broad soft highlight on the dome (a gradient: Safari has no ctx.filter)
  x.save()
  x.translate(98, 64)
  x.rotate(-0.5)
  x.scale(1, 0.55)
  const hl = x.createRadialGradient(0, 0, 0, 0, 0, 40)
  hl.addColorStop(0, 'rgba(255,255,255,.6)')
  hl.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = hl
  x.fillRect(-40, -40, 80, 80)
  x.restore()
  x.restore()

  x.lineWidth = 6
  x.strokeStyle = '#141414'
  shape()
  x.stroke()

  // eye sockets: a lit lower rim, darkness inside, deepest at the top where the brow overhangs
  for (const [cx, tilt] of [[94, 0.15], [162, -0.15]] as const) {
    x.save()
    x.translate(2, 3)
    x.fillStyle = 'rgba(255,250,235,.7)'
    eye(cx, tilt)
    x.fill()
    x.restore()
    const g = x.createRadialGradient(cx + 3, 122, 2, cx, 112, 30)
    g.addColorStop(0, '#2a2420')
    g.addColorStop(0.55, '#121010')
    g.addColorStop(1, '#050505')
    x.fillStyle = g
    eye(cx, tilt)
    x.fill()
    x.save()
    eye(cx, tilt)
    x.clip()
    x.fillStyle = 'rgba(0,0,0,.55)'
    x.beginPath()
    x.ellipse(cx, 94, 30, 16, tilt, 0, Math.PI * 2)
    x.fill()
    x.restore()
  }
  // nose
  const nose = x.createLinearGradient(115, 146, 141, 170)
  nose.addColorStop(0, '#050505')
  nose.addColorStop(1, '#2a2420')
  x.fillStyle = 'rgba(255,250,235,.55)'
  x.beginPath(); x.moveTo(129, 148); x.lineTo(117, 172); x.lineTo(143, 172); x.closePath(); x.fill()
  x.fillStyle = nose
  x.beginPath(); x.moveTo(128, 146); x.lineTo(115, 170); x.lineTo(141, 170); x.closePath(); x.fill()

  // teeth: each one rounded, lit at the top, with dark gaps between
  x.fillStyle = '#141414'
  x.beginPath()
  x.roundRect(92, 180, 72, 30, 6)
  x.fill()
  for (let i = 0; i < 5; i++) {
    const tx = 94 + i * 14
    for (const [ty, th] of [[181, 12], [195, 13]] as const) {
      const g = x.createLinearGradient(0, ty, 0, ty + th)
      g.addColorStop(0, i < 2 ? '#fbf6ea' : '#efe7d6')
      g.addColorStop(1, i < 3 ? '#b9ae97' : '#9d927c')
      x.fillStyle = g
      x.beginPath()
      x.roundRect(tx, ty, 12, th, 3)
      x.fill()
    }
  }
  x.lineWidth = 4
  x.strokeStyle = '#141414'
  x.beginPath()
  x.roundRect(92, 180, 72, 30, 6)
  x.stroke()
  return skull
}

const backOut = (p: number) => { const c = 1.9; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2 }

/**
 * A skull centred on `box`, popping in with `p` (0..1). On its way in it also swings round from
 * the side like a coin turning (a squeezed width, slightly darker while edge-on), for a 3D feel.
 */
export function drawSkull(ctx: CanvasRenderingContext2D, box: Rect, p: number) {
  if (p <= 0) return
  const size = Math.max(28, Math.min(420, Math.min(box.w, box.h) * 0.78))
  const k = size * backOut(Math.min(1, p))
  const turn = (1 - Math.min(1, p * 1.25)) ** 2 * 1.35 // radians from facing front
  ctx.save()
  ctx.globalAlpha *= Math.min(1, p * 1.8)
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2)
  // real 3D (WebGL): the model itself turns round
  const real = skullSprite3d(turn)
  if (real) {
    ctx.drawImage(real, -k / 2, -k / 2, k, k)
    ctx.restore()
    return
  }
  const sx = Math.max(0.08, Math.cos(turn))
  ctx.scale(sx, 1)
  ctx.drawImage(skullSprite(), -k / 2, -k / 2, k, k)
  if (sx < 0.98) {
    ctx.globalAlpha *= (1 - sx) * 0.6
    ctx.drawImage(skullShade(), -k / 2, -k / 2, k, k)
  }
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
