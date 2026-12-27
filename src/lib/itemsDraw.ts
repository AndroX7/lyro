import type { Asset, ImageLayer, ItemsLayer, SlotAdj, SlotLook, TextLayer, TextLook } from '../types'
import { layerX, layerY } from './geometry'
import { drawWithLook } from './imagefx'
import { auraPeriod, drawCardAura } from './cardAura'

/**
 * Drawing the Player's Item card: a dark panel with glowing edges (and flames up its sides), one
 * column per player: their picture on top, their name on a bar, the item they carry below.
 *
 * The layout is worked out from the layer's own box, so the card fits any size (wide for a landscape
 * overlay, or taller); pictures fill their slots (players: cover, items: fit inside). The whole card is
 * painted once into a bitmap of its own and reused until something in it changes, like shapes: moving,
 * dragging and animating it cost one drawImage a frame. Only what has a look of its own is drawn over it
 * live: a picture with a glow / outline / effect (the picture layers' renderer, with its cached halo) and
 * names with a text style (the text boxes' renderer, with its cached bitmaps and looping effects).
 */

export interface Rect { x: number; y: number; w: number; h: number }

export interface ItemsLayout {
  panel: Rect
  /** the flames' width on each side (0 without flames) */
  flame: number
  pics: Rect[]
  bars: Rect[]
  gear: Rect[]
}

/** where everything goes, in the layer's own box (0, 0, w, h) */
export function itemsLayout(l: Pick<ItemsLayer, 'w' | 'h' | 'slots' | 'flames' | 'layout'>): ItemsLayout {
  const { w, h } = l
  if (l.layout === 'bar') return barLayout(l)
  const m = Math.min(w, h)
  const flame = l.flames ? m * 0.1 : 0
  const top = l.flames ? h * 0.08 : h * 0.02
  const panel = { x: flame, y: top, w: w - flame * 2, h: h - top - h * 0.02 }
  const pad = m * 0.035
  const inner = { x: panel.x + pad, y: panel.y + pad * 1.35, w: panel.w - pad * 2, h: panel.h - pad * 2.35 }
  const n = Math.max(1, l.slots)
  const gap = inner.w * 0.016
  const cw = (inner.w - gap * (n - 1)) / n
  const g2 = inner.h * 0.025
  const picH = inner.h * 0.55, barH = inner.h * 0.1
  const gearH = inner.h - picH - barH - g2 * 2
  const col = (i: number) => inner.x + i * (cw + gap)
  const range = Array.from({ length: n }, (_, i) => i)
  return {
    panel, flame,
    pics: range.map(i => ({ x: col(i), y: inner.y, w: cw, h: picH })),
    bars: range.map(i => ({ x: col(i), y: inner.y + picH + g2, w: cw, h: barH })),
    gear: range.map(i => ({ x: col(i), y: inner.y + picH + barH + g2 * 2, w: cw, h: gearH })),
  }
}

/** The bar: one strip; each player a picture with their name under it, and their item beside both. */
function barLayout(l: Pick<ItemsLayer, 'w' | 'h' | 'slots' | 'flames'>): ItemsLayout {
  const { w, h } = l
  const flame = l.flames ? h * 0.42 : 0
  const top = l.flames ? h * 0.16 : h * 0.03
  const panel = { x: flame * 0.85, y: top, w: w - flame * 1.7, h: h - top - h * 0.03 }
  const pad = panel.h * 0.09
  const inner = { x: panel.x + pad * 1.2, y: panel.y + pad, w: panel.w - pad * 2.4, h: panel.h - pad * 2 }
  const n = Math.max(1, l.slots)
  const gap = inner.w * 0.012
  const gw = (inner.w - gap * (n - 1)) / n
  const iw = Math.min(gw * 0.26, inner.h * 0.82), gap2 = gw * 0.025
  const picW = gw - iw - gap2
  const range = Array.from({ length: n }, (_, i) => i)
  const gx = (i: number) => inner.x + i * (gw + gap)
  return {
    panel, flame,
    pics: range.map(i => ({ x: gx(i), y: inner.y, w: picW, h: inner.h * 0.66 })),
    bars: range.map(i => ({ x: gx(i), y: inner.y + inner.h * 0.75, w: picW, h: inner.h * 0.25 })),
    gear: range.map(i => ({ x: gx(i) + picW + gap2, y: inner.y, w: iw, h: inner.h })),
  }
}

/** Which slot is at (px, py) in the layer's own box: a player's picture, their name bar or their item. */
export function itemsSlotAt(l: ItemsLayer, px: number, py: number): { part: 'pic' | 'bar' | 'gear'; i: number } | null {
  const lay = itemsLayout(l)
  const inside = (r: Rect) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h
  for (const [part, rects] of [['pic', lay.pics], ['bar', lay.bars], ['gear', lay.gear]] as const) {
    const i = rects.findIndex(inside)
    if (i >= 0) return { part, i }
  }
  return null
}

/* ---------- colour helpers ---------- */

const hex = (c: string) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
/** mix towards white (t > 0) or black (t < 0) */
function shade(c: string, t: number) {
  const [r, g, b] = hex(c)
  const f = (v: number) => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t))
  return `rgb(${f(r)},${f(g)},${f(b)})`
}
const alpha = (c: string, a: number) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})` }

/** a rectangle with its corners cut off by `c` */
function chamfer(ctx: CanvasRenderingContext2D, r: Rect, c: number) {
  ctx.beginPath()
  ctx.moveTo(r.x + c, r.y)
  ctx.lineTo(r.x + r.w - c, r.y)
  ctx.lineTo(r.x + r.w, r.y + c)
  ctx.lineTo(r.x + r.w, r.y + r.h - c)
  ctx.lineTo(r.x + r.w - c, r.y + r.h)
  ctx.lineTo(r.x + c, r.y + r.h)
  ctx.lineTo(r.x, r.y + r.h - c)
  ctx.lineTo(r.x, r.y + c)
  ctx.closePath()
}

/* ---------- the parts ---------- */

/** the panel: a dip in the middle of its top edge, cut corners, a dark gradient and two glowing edge lines */
function panelPart(ctx: CanvasRenderingContext2D, l: ItemsLayer, p: Rect, m: number) {
  const c = m * 0.03, dip = m * 0.025
  const bar = l.layout === 'bar'
  // the top edge: the card dips in the middle; the bar is low with two raised tabs, like the reference
  const edgeTop = bar
    ? [[0.35, 0.64], [0.79, 0.985]].flatMap(([a, b]) => [[a - 0.008, dip], [a, 0], [b, 0], [b + 0.008, dip]])
    : [[0.38, 0], [0.4, dip], [0.6, dip], [0.62, 0]]
  const path = () => {
    ctx.beginPath()
    ctx.moveTo(p.x + c, p.y + (bar ? dip : 0))
    for (const [fx, dy] of edgeTop) ctx.lineTo(p.x + p.w * fx, p.y + dy)
    ctx.lineTo(p.x + p.w - c, p.y + (bar ? dip : 0))
    ctx.lineTo(p.x + p.w, p.y + c)
    ctx.lineTo(p.x + p.w, p.y + p.h - c)
    ctx.lineTo(p.x + p.w - c, p.y + p.h)
    ctx.lineTo(p.x + c, p.y + p.h)
    ctx.lineTo(p.x, p.y + p.h - c)
    ctx.lineTo(p.x, p.y + c)
    ctx.closePath()
  }
  path()
  const g = ctx.createLinearGradient(0, p.y, 0, p.y + p.h)
  g.addColorStop(0, shade(l.panelC, 0.12))
  g.addColorStop(1, shade(l.panelC, -0.45))
  ctx.fillStyle = g
  ctx.fill()
  ctx.lineJoin = 'round'
  ctx.lineWidth = m * 0.012
  ctx.strokeStyle = shade(l.panelC, -0.6)
  ctx.stroke()
  ctx.lineWidth = m * 0.0045
  ctx.strokeStyle = alpha(l.edgeC, 0.85)
  ctx.stroke()
}

const NO_ADJ: SlotAdj = { z: 1, x: 0, y: 0 }
/** a slot's zoom / offset */
export const adjAt = (l: ItemsLayer, part: 'pic' | 'gear', i: number): SlotAdj => (part === 'pic' ? l.picAdj : l.gearAdj)?.[i] ?? NO_ADJ

/**
 * Where a picture goes in its slot: fitted (`cover`: filling it, else inside it; out of the card it is
 * always whole), then sized (width and height apart) and moved.
 */
function placed(r: Rect, iw: number, ih: number, cover: boolean, a: SlotAdj, inset = 0) {
  const bw = r.w - inset * 2, bh = r.h - inset * 2
  const k = cover && !a.out ? Math.max(bw / iw, bh / ih) : Math.min(bw / iw, bh / ih)
  const w = iw * k * (a.w ?? a.z), h = ih * k * (a.h ?? a.z)
  return { x: r.x + (r.w - w) / 2 + a.x * r.w, y: r.y + (r.h - h) / 2 + a.y * r.h, w, h }
}

/** a player's slot: glowing edge, dark glass with a diagonal sheen, the picture covering it */
function picPart(ctx: CanvasRenderingContext2D, l: ItemsLayer, r: Rect, m: number, pic: HTMLImageElement | undefined, a: SlotAdj, live: boolean) {
  const lw = m * 0.006
  ctx.save()
  ctx.beginPath()
  ctx.rect(r.x, r.y, r.w, r.h)
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h)
  g.addColorStop(0, shade(l.panelC, -0.55))
  g.addColorStop(1, shade(l.panelC, 0.05))
  ctx.fillStyle = g
  ctx.fill()
  ctx.clip()
  if (pic?.naturalWidth && !a.out) {
    if (!live) { const d = placed(r, pic.naturalWidth, pic.naturalHeight, true, a); ctx.drawImage(pic, d.x, d.y, d.w, d.h) }
  } else if (!pic?.naturalWidth) {
    // the empty slot's glass: a soft diagonal band
    ctx.beginPath()
    ctx.moveTo(r.x + r.w * 0.15, r.y + r.h)
    ctx.lineTo(r.x + r.w, r.y + r.h * 0.12)
    ctx.lineTo(r.x + r.w, r.y + r.h * 0.32)
    ctx.lineTo(r.x + r.w * 0.38, r.y + r.h)
    ctx.closePath()
    ctx.fillStyle = alpha(shade(l.panelC, 0.5), 0.18)
    ctx.fill()
  }
  ctx.restore()
  ctx.lineWidth = lw
  ctx.strokeStyle = l.edgeC
  ctx.strokeRect(r.x + lw / 2, r.y + lw / 2, r.w - lw, r.h - lw)
}

/** a name bar: cut corners, a light gradient with an accent rim underneath, the name centred (shrunk to fit) */
function barPart(ctx: CanvasRenderingContext2D, l: ItemsLayer, r: Rect, name: string) {
  const c = r.h * 0.32
  // the accent rim, a little below and wider
  chamfer(ctx, { x: r.x - r.h * 0.04, y: r.y + r.h * 0.08, w: r.w + r.h * 0.08, h: r.h }, c)
  ctx.fillStyle = l.accentC
  ctx.fill()
  chamfer(ctx, r, c)
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h)
  g.addColorStop(0, shade(l.barC, 0.55))
  g.addColorStop(0.55, l.barC)
  g.addColorStop(1, shade(l.barC, -0.25))
  ctx.fillStyle = g
  ctx.fill()
  ctx.lineWidth = Math.max(1, r.h * 0.06)
  ctx.strokeStyle = shade(l.panelC, -0.3)
  ctx.stroke()
  if (!name.trim()) return
  let size = r.h * 0.58
  ctx.font = `700 ${size}px "${l.font}"`
  const room = r.w - r.h * 0.6
  const tw = ctx.measureText(name).width
  if (tw > room) { size *= room / tw; ctx.font = `700 ${size}px "${l.font}"` }
  ctx.fillStyle = l.inkC
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, r.x + r.w / 2, r.y + r.h * 0.53)
}

/** an item's slot: cut corners with accent tips at the bottom, the picture fitted inside */
function gearPart(ctx: CanvasRenderingContext2D, l: ItemsLayer, r: Rect, m: number, pic: HTMLImageElement | undefined, a: SlotAdj, live: boolean) {
  const c = Math.min(r.w, r.h) * 0.12
  const lw = m * 0.006
  chamfer(ctx, r, c)
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h)
  g.addColorStop(0, shade(l.panelC, -0.55))
  g.addColorStop(1, shade(l.panelC, 0.08))
  ctx.fillStyle = g
  ctx.fill()
  ctx.lineWidth = lw
  ctx.strokeStyle = l.edgeC
  ctx.stroke()
  // accent tips on the bottom corners
  ctx.fillStyle = l.accentC
  for (const s of [-1, 1]) {
    const x = s < 0 ? r.x : r.x + r.w
    ctx.beginPath()
    ctx.moveTo(x, r.y + r.h - c * 2.2)
    ctx.lineTo(x, r.y + r.h - c)
    ctx.lineTo(x - s * c, r.y + r.h)
    ctx.lineTo(x - s * c * 2.2, r.y + r.h)
    ctx.lineTo(x - s * c * 1.9, r.y + r.h - lw * 1.6)
    ctx.lineTo(x - s * lw * 1.6, r.y + r.h - c * 1.9)
    ctx.closePath()
    ctx.fill()
  }
  if (pic?.naturalWidth && !a.out && !live) {
    const d = placed(r, pic.naturalWidth, pic.naturalHeight, false, a, Math.min(r.w, r.h) * 0.12)
    ctx.save()
    chamfer(ctx, r, c)
    ctx.clip()
    ctx.drawImage(pic, d.x, d.y, d.w, d.h)
    ctx.restore()
  }
}

/** flames licking up one side of the panel (side -1 = left, 1 = right), with a horn curling up at the top */
function flamePart(ctx: CanvasRenderingContext2D, l: ItemsLayer, lay: ItemsLayout, side: -1 | 1) {
  const f = lay.flame, p = lay.panel
  const edge = side < 0 ? p.x : p.x + p.w
  // `d` px out from the panel's side (negative: in over it)
  const X = (d: number) => (side < 0 ? edge - d : edge + d)
  const dark = shade(l.accentC, -0.6)
  const fillOf = (light: number) => {
    const g = ctx.createLinearGradient(X(f), 0, X(-f * 0.2), 0)
    g.addColorStop(0, shade(l.accentC, 0.25 + light))
    g.addColorStop(0.5, shade(l.accentC, light))
    g.addColorStop(1, shade(l.edgeC, -0.3 + light))
    return g
  }
  ctx.lineJoin = 'round'
  // the horn: a thick crescent from the top corner, curling up and in
  const bar = l.layout === 'bar'
  // the card's horns curl in over its top corners; the bar's stay at its ends
  const hx = bar ? X(-f * 0.9) : side < 0 ? p.x + p.w * 0.12 : p.x + p.w * 0.88
  ctx.beginPath()
  ctx.moveTo(X(f * 0.15), p.y + p.h * 0.22)
  ctx.bezierCurveTo(X(f * 1.15), p.y + p.h * 0.02, X(f * 0.7), 0, hx, 0)
  ctx.bezierCurveTo(X(f * 0.2), p.y * 0.75, X(-f * 0.1), p.y * 0.9, X(-f * 0.45), p.y + p.h * 0.03)
  ctx.closePath()
  ctx.fillStyle = fillOf(0)
  ctx.fill()
  ctx.lineWidth = Math.max(1, f * 0.07)
  ctx.strokeStyle = dark
  ctx.stroke()
  // tongues up the side, top to bottom so the lower ones overlap; each bulges out and ends in a tip
  // pointing up and out; a lighter lick inside each
  const tongues = bar ? 3 : 5
  const y0 = p.y + p.h * (bar ? 0.22 : 0.16), y1 = p.y + p.h * 0.98
  const seg = (y1 - y0) / tongues
  for (const [k, light] of [[1, 0], [0.55, 0.35]] as const) {
    for (let i = 0; i < tongues; i++) {
      // (the lowest one ends at the panel's bottom, inside the card's box)
      const yt = y0 + seg * i, yb = Math.min(yt + seg * 1.45, p.y + p.h)
      // alternating long and short tongues, flicking up and out like fire
      // (the bar's end flames stay inside its box)
      const reach = f * k * (i % 2 ? 0.78 : 1.05) * (bar ? 0.78 : 1)
      const tipY = yt - seg * 0.75 * k
      ctx.beginPath()
      ctx.moveTo(X(-f * 0.2), yb)
      ctx.bezierCurveTo(X(reach * 0.75), yb - seg * 0.05, X(reach * 0.55), yt + seg * 0.35, X(reach * 0.85), yt + seg * 0.05)
      ctx.quadraticCurveTo(X(reach * 1.1), yt - seg * 0.25, X(reach), tipY)
      ctx.bezierCurveTo(X(reach * 0.35), yt - seg * 0.1, X(f * 0.1), yt + seg * 0.15, X(-f * 0.2), yt + seg * 0.3)
      ctx.closePath()
      ctx.fillStyle = fillOf(light)
      ctx.fill()
      if (light === 0) { ctx.lineWidth = Math.max(1, f * 0.06); ctx.strokeStyle = dark; ctx.stroke() }
    }
  }
}

/* ---------- the card, cached ---------- */

interface Cached { sig: string; canvas: HTMLCanvasElement; res: number }
const cache = new Map<string, Cached>()

/** a slot's picture look, when it has anything on */
export const slotLookOf = (l: ItemsLayer, part: 'pic' | 'gear', i: number): SlotLook | null => {
  const k = (part === 'pic' ? l.picLook : l.gearLook)?.[i]
  return k && ((k.glow && k.glowB > 0) || (k.stroke && k.strokeW > 0) || k.ifx !== 'none') ? k : null
}

function picsOf(l: ItemsLayer, assets: Record<string, Asset> | undefined) {
  const get = (id: string) => (id ? assets?.[id]?.img : undefined)
  const pics = l.pics.map(get), gear = l.gear.map(get)
  // pictures with a look are drawn live, over the bitmap
  return { pics, gear, livePic: pics.map((p, i) => !!p && !!slotLookOf(l, 'pic', i)), liveGear: gear.map((p, i) => !!p && !!slotLookOf(l, 'gear', i)) }
}

/** A looping effect on a card's pictures or names: its slowest cycle in seconds (0 = none). */
export function itemsLoopLength(l: ItemsLayer): number {
  if (!l.visible) return 0
  let m = l.nameLook && l.nameLook.fx !== 'none' ? l.nameLook.fxSpeed : 0
  if (l.aura) m = Math.max(m, auraPeriod(l.aura))
  for (const part of ['pic', 'gear'] as const) {
    const ids = part === 'pic' ? l.pics : l.gear
    for (let i = 0; i < l.slots; i++) { const k = slotLookOf(l, part, i); if (ids[i] && k && k.ifx !== 'none') m = Math.max(m, k.ifxSpeed) }
  }
  return m
}

function sigOf(l: ItemsLayer, res: number, p: ReturnType<typeof picsOf>) {
  const ready = (i: HTMLImageElement | undefined) => (i ? `${i.src.slice(-12)}:${i.naturalWidth}` : '')
  const fonts = typeof document !== 'undefined' && document.fonts ? +document.fonts.check(`700 20px "${l.font}"`) : 1
  return [l.layout, l.w, l.h, l.slots, l.flames, l.panelC, l.edgeC, l.accentC, l.barC, l.inkC, l.font, fonts, res, l.tags.join('\u0001'), p.pics.map(ready).join(), p.gear.map(ready).join(), JSON.stringify(l.picAdj ?? ''), JSON.stringify(l.gearAdj ?? ''), p.livePic.map(Number).join(''), p.liveGear.map(Number).join(''), !!l.nameLook].join('|')
}

function render(l: ItemsLayer, res: number, p: ReturnType<typeof picsOf>): Cached {
  const canvas = cache.get(l.id)?.canvas ?? document.createElement('canvas')
  canvas.width = Math.max(1, Math.min(8192, Math.ceil(l.w * res)))
  canvas.height = Math.max(1, Math.min(8192, Math.ceil(l.h * res)))
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(res, 0, 0, res, 0, 0)
  ctx.clearRect(0, 0, l.w, l.h)
  ctx.imageSmoothingQuality = 'high'
  const lay = itemsLayout(l)
  const m = Math.min(l.w, l.h)
  if (l.flames) { flamePart(ctx, l, lay, -1); flamePart(ctx, l, lay, 1) }
  panelPart(ctx, l, lay.panel, m)
  lay.pics.forEach((r, i) => picPart(ctx, l, r, m, p.pics[i], adjAt(l, 'pic', i), p.livePic[i]))
  // styled names are drawn live, over the bars
  lay.bars.forEach((r, i) => barPart(ctx, l, r, l.nameLook ? '' : l.tags[i] ?? ''))
  lay.gear.forEach((r, i) => gearPart(ctx, l, r, m, p.gear[i], adjAt(l, 'gear', i), p.liveGear[i]))
  return { sig: sigOf(l, res, p), canvas, res }
}

/* ---------- drawn live over the card: pictures with a look, styled names ---------- */

/** the picture layer each looked picture is drawn as (kept per slot, so its halo stays cached) */
const lookLayers = new Map<string, ImageLayer>()
function lookLayer(key: string, k: SlotLook, box: Rect): ImageLayer {
  const prev = lookLayers.get(key)
  if (prev && prev.x === box.x && prev.y === box.y && prev.w === box.w && prev.h === box.h && lookOf.get(prev) === k) return prev
  const l: ImageLayer = {
    id: key, kind: 'image', name: '', x: box.x, y: box.y, w: box.w, h: box.h, visible: true, locked: false, dot: '#fff', group: null, anim: null,
    assetId: '', opacity: 1, lockAspect: true, key: null, ...k, rotation: 0,
  }
  if (lookLayers.size > 600) lookLayers.clear()
  lookLayers.set(key, l)
  lookOf.set(l, k)
  return l
}
const lookOf = new WeakMap<ImageLayer, SlotLook>()

/** draws a text box (the overlay's own text renderer) */
export type ItemsTextRenderer = (ctx: CanvasRenderingContext2D, l: TextLayer, clock: number) => void

const LH = 1.2
const lookFont = (k: TextLook, size: number) => `${k.bold ? Math.max(k.weight, 700) : k.weight} ${size}px "${k.font}", Inter, system-ui, sans-serif`
let measurer: CanvasRenderingContext2D | null = null
/** the text boxes the names are drawn as, kept while nothing about them changes (their bitmaps are reused) */
const nameBoxes = new Map<string, TextLayer>()
const boxLook = new WeakMap<TextLayer, TextLook>()

/** A name in the card's name style, centred on its bar (shrunk to fit it), drawn like a text box. */
function styledName(ctx: CanvasRenderingContext2D, l: ItemsLayer, lk: TextLook, r: Rect, i: number, X: number, Y: number, clock: number, text: ItemsTextRenderer) {
  const raw = (l.tags[i] ?? '').trim()
  if (!raw) return
  const t = lk.upper ? raw.toUpperCase() : raw
  measurer ??= document.createElement('canvas').getContext('2d')
  let size = lk.size
  if (measurer) {
    measurer.font = lookFont(lk, size)
    const tw = measurer.measureText(t).width + lk.track * [...t].length
    const room = r.w - r.h * 0.6
    if (tw > room && tw > 0) size = Math.max(4, Math.floor(size * room / tw * 2) / 2)
  }
  const w = Math.ceil(r.w), key = `${l.id}:name:${i}`
  const prev = nameBoxes.get(key)
  const tl: TextLayer = prev && prev.text === t && prev.w === w && prev.size === size && boxLook.get(prev) === lk ? prev : {
    id: key, kind: 'text', name: '', x: 0, y: 0, w, visible: true, locked: false, dot: '#fff', group: null, anim: null,
    text: t, font: lk.font, weight: lk.weight, bold: lk.bold, size, lh: LH, track: lk.track, align: 'center',
    fill: lk.fill, c1: lk.c1, c2: lk.c2, glow: lk.glow, glowC: lk.glowC, glowB: lk.glowB,
    stroke: lk.stroke, strokeC: lk.strokeC, strokeW: lk.strokeW, fx: lk.fx, fxSpeed: lk.fxSpeed, fxC: lk.fxC,
  }
  if (tl !== prev) {
    if (nameBoxes.size > 600) nameBoxes.clear()
    nameBoxes.set(key, tl)
    boxLook.set(tl, lk)
  }
  ctx.save()
  // whole pixels, so the cached bitmap stays sharp
  ctx.translate(Math.round(X + r.x), Math.round(Y + r.y + r.h * 0.53 - (size * LH) / 2))
  text(ctx, tl, clock)
  ctx.restore()
}

/** The names' style to begin with: the card's own (its font and name colour, the size its bars fit). */
export function defaultItemsNameLook(l: ItemsLayer): TextLook {
  const bar = itemsLayout(l).bars[0]
  return {
    font: l.font, weight: 700, bold: false, size: Math.max(6, Math.round((bar?.h ?? 30) * 0.58)), track: 0, upper: false,
    fill: 'solid', c1: l.inkC, c2: l.edgeC, glow: false, glowC: l.edgeC, glowB: 10,
    stroke: false, strokeC: '#000000', strokeW: 2, fx: 'none', fxSpeed: 2, fxC: l.accentC,
  }
}

/**
 * Draw the card at its place (its animation, if any, is applied by the caller). `clock` and `text` (the
 * overlay's text renderer) draw the pictures' effects and the styled names; without them (thumbnails)
 * styled names are left out and pictures drawn plain.
 */
export function drawItemsLayer(ctx: CanvasRenderingContext2D, l: ItemsLayer, W: number, H: number, assets?: Record<string, Asset>, clock = 0, text?: ItemsTextRenderer) {
  if (l.opacity <= 0 || l.w < 2 || l.h < 2) return
  // the resolution it is shown at (editor zoom, exports, a scaling animation), in steps
  const t = ctx.getTransform()
  const res = Math.min(3, Math.max(0.25, Math.ceil(Math.hypot(t.a, t.b) * 4) / 4))
  const p = picsOf(l, assets)
  let e = cache.get(l.id)
  if (!e || e.sig !== sigOf(l, res, p)) {
    e = render(l, res, p)
    cache.delete(l.id)
    if (cache.size >= 100) cache.delete(cache.keys().next().value!)
    cache.set(l.id, e)
  }
  const X = layerX(l, W), Y = layerY(l, H)
  ctx.save()
  ctx.globalAlpha *= l.opacity
  // the card's effect, under it (the overlay's own drawing only, not thumbnails)
  if (l.aura && text) drawCardAura(ctx, l, X, Y, clock, res)
  ctx.drawImage(e.canvas, X, Y, l.w, l.h)
  // pictures standing out of the card (over it, not cut to their slot) and pictures with a look of their
  // own (glow, outline, effect: cut to their slot unless out of it), one drawImage each, plus their halo
  const anyLive = p.livePic.some(Boolean) || p.liveGear.some(Boolean)
  if (anyLive || l.picAdj?.some(a => a.out) || l.gearAdj?.some(a => a.out) || (l.nameLook && text)) {
    const lay = itemsLayout(l)
    ctx.imageSmoothingQuality = 'high'
    for (const [part, rects, imgs, live] of [['pic', lay.pics, p.pics, p.livePic], ['gear', lay.gear, p.gear, p.liveGear]] as const) {
      rects.forEach((r, i) => {
        const a = adjAt(l, part, i), img = imgs[i]
        if ((!a.out && !live[i]) || !img?.naturalWidth) return
        const d = placed(r, img.naturalWidth, img.naturalHeight, part === 'pic', a, part === 'gear' ? Math.min(r.w, r.h) * 0.12 : 0)
        const slot = { x: X + r.x, y: Y + r.y, w: r.w, h: r.h }
        const pic = (c: CanvasRenderingContext2D) => {
          if (a.out) { c.drawImage(img, X + d.x, Y + d.y, d.w, d.h); return }
          // in the card: cut to its slot, like the picture in the bitmap
          c.save()
          if (part === 'gear') chamfer(c, slot, Math.min(r.w, r.h) * 0.12)
          else { c.beginPath(); c.rect(slot.x, slot.y, slot.w, slot.h) }
          c.clip()
          c.drawImage(img, X + d.x, Y + d.y, d.w, d.h)
          c.restore()
        }
        const k = live[i] ? slotLookOf(l, part, i) : null
        if (!k) { pic(ctx); return }
        // its box: the slot (in the card) or the picture itself (out of it); the halo is rebuilt only when
        // the picture, its place in the card or the look changes, not when the card moves
        const box = a.out ? { x: X + d.x, y: Y + d.y, w: d.w, h: d.h } : slot
        const ver = `${img.src.slice(-24)}|${Math.round(d.x - r.x)},${Math.round(d.y - r.y)},${Math.round(d.w)},${Math.round(d.h)},${Math.round(r.w)},${Math.round(r.h)},${a.out ? 1 : 0}`
        drawWithLook(ctx, lookLayer(`${l.id}:${part}:${i}`, k, box), W, H, clock, ver, false, false, c => pic(c))
      })
    }
    const lk = l.nameLook
    if (lk && text) lay.bars.forEach((r, i) => styledName(ctx, l, lk, r, i, X, Y, clock, text))
  }
  ctx.restore()
}
