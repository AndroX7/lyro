import type { Asset, Doc, FrameLayer, FrameShape, ImageLayer, Layer, TextLayer } from '../types'
import { layerHeight, layerLines, layerX, layerY, rotationOf } from './geometry'
import { applyKey } from './chroma'
import { drawScreens, screensMove } from './screens'
import { animState, groupFrames, layerFrames, type AnimState } from './anim'
import { assetFrame } from './media'
import { drawTextFx, hasFx, type Sprite } from './textfx'
import { drawWeather } from './weatherDraw'
import { hasWeather } from './weather'
import { fireworksSoundTick } from './fireworksSound'
import { weatherNow } from './weatherRun'
import { drawGenFx, genFxFrame } from './genFx'
import { realBoldWeight } from './fontList'
import { drawWithLook, hasImageFx, hasLook, lookPad } from './imagefx'
import { docHasMarks, drawMarked, drawSkull, markProgress, markStart, marksAnimating, skullSpots } from './marks'
import { drawElimFx, elimCueLive, warmElimFx } from './elimFx'
import { SHADOW, drop3d, mixHex, tones } from './blood3d'
import { bracketNameFx, drawBracketLayer } from './bracketDraw'
import { drawChatLayer } from './chatDraw'
import { drawTableLayer } from './tableDraw'
import { drawShapeLayer, traceForm } from './shapeDraw'
import { drawItemsLayer, itemsLoopLength } from './itemsDraw'
import { popFrame } from './itemsPop'
import { coverLayer, drawCarousel, isCarousel, keysOf, pinnedItem, shownAt } from './carousel'
import { clawCount, drawHookClaws, type ClawBox } from './fxart'
import { BG_ASSET, isBaseLayer, isBgLayer } from './layers'
import { adBreakOf, adFrame } from './ads'
import { anchorX, canvasAlign, lineStart, spreadWords, spreads } from './textAlign'

/**
 * The single renderer used by BOTH the editor canvas and the exported image,
 * so what you see while editing is exactly what you get.
 */

type Ctx = CanvasRenderingContext2D & { letterSpacing?: string }

const nativeLetterSpacing =
  typeof CanvasRenderingContext2D !== 'undefined' && 'letterSpacing' in CanvasRenderingContext2D.prototype

/** weight actually used: bold picks the font's real bold weight if it has one */
const textWeight = (l: Pick<TextLayer, 'weight' | 'font'> & { bold?: boolean }) => {
  if (!l.bold) return l.weight
  const real = realBoldWeight(l.font)
  return real ? Math.max(l.weight, real) : l.weight
}
/** bold on a font without a bold weight: thicken the letters with an outline in the fill colour */
const fauxBold = (l: TextLayer) => l.bold && !realBoldWeight(l.font)

export const fontSpec = (l: Pick<TextLayer, 'weight' | 'size' | 'font'> & { bold?: boolean }) => `${textWeight(l)} ${l.size}px "${l.font}"`

/** width of a run of text in the context's font, letter spacing included */
const runWidth = (ctx: Ctx, t: string, l: TextLayer) => ctx.measureText(t).width + (nativeLetterSpacing ? 0 : l.track * [...t].length)

/**
 * One line at anchor x (for the text's alignment). `full`: a justified line spread to the box's width;
 * `text` is then the part of it shown (a typewriter), laid out where the whole line puts it.
 */
function paintLine(ctx: Ctx, mode: 'fill' | 'stroke', text: string, x: number, y: number, l: TextLayer, full?: string) {
  const words = full ? spreadWords(full, l.w, t => runWidth(ctx, t, l)) : null
  if (!words) return paintRun(ctx, mode, text, x, y, l)
  for (const w of words) {
    const shown = w.t.slice(0, Math.max(0, text.length - w.at))
    if (shown) paintRun(ctx, mode, shown, x + w.x, y, l)
  }
}

function paintRun(ctx: Ctx, mode: 'fill' | 'stroke', text: string, x: number, y: number, l: TextLayer) {
  if (nativeLetterSpacing || !l.track) {
    if (mode === 'fill') ctx.fillText(text, x, y)
    else ctx.strokeText(text, x, y)
    return
  }
  // Fallback for engines without ctx.letterSpacing: place glyphs manually.
  const chars = [...text]
  const widths = chars.map(c => ctx.measureText(c).width)
  const total = widths.reduce((a, b) => a + b, 0) + l.track * chars.length
  let cx = l.align === 'right' ? x - total : l.align === 'center' ? x - total / 2 : x
  const prev = ctx.textAlign
  ctx.textAlign = 'left'
  chars.forEach((c, i) => {
    if (mode === 'fill') ctx.fillText(c, cx, y)
    else ctx.strokeText(c, cx, y)
    cx += widths[i] + l.track
  })
  ctx.textAlign = prev
}

/** `chars`: 0..1 share of the characters to show (typewriter); the layout stays that of the full text. */
export function drawTextLayer(ctx: Ctx, l: TextLayer, W: number, H: number, chars = 1) {
  const X = layerX(l, W), Y = layerY(l, H), h = layerHeight(l), lineH = l.size * l.lh
  ctx.save()
  ctx.font = fontSpec(l)
  if (nativeLetterSpacing) ctx.letterSpacing = `${l.track}px`
  ctx.textAlign = canvasAlign(l.align)
  ctx.textBaseline = 'middle'
  const ax = anchorX(l.align, X, l.w)

  let fill: string | CanvasGradient = l.c1
  if (l.fill === 'gradient') {
    const g = ctx.createLinearGradient(0, Y, 0, Y + Math.max(1, h))
    g.addColorStop(0, l.c1)
    g.addColorStop(1, l.c2)
    fill = g
  }

  // faux bold: an outline in the fill colour, about 4.5% of the font size thick
  const bw = fauxBold(l) ? Math.max(1, l.size * 0.045) : 0
  const thicken = (t: string, ty: number, full?: string) => {
    if (!bw) return
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    ctx.lineWidth = bw
    ctx.strokeStyle = fill
    paintLine(ctx, 'stroke', t, ax, ty, l, full)
  }

  // claw mode: the marks replace the letters, inside the very same box (nothing moves)
  if (l.claw && l.text.trim()) { drawClaws(ctx, l, X, Y, h); ctx.restore(); return }

  let budget = chars >= 1 ? Infinity : Math.round(l.text.replace(/\n/g, '').length * chars)
  const lines = layerLines(l)
  lines.forEach((full, i) => {
    const t = budget >= full.length ? full : full.slice(0, Math.max(0, budget))
    budget -= full.length
    if (!t) return
    const ty = Y + lineH * (i + 0.5)
    const spread = spreads(l.align, lines, i) ? full : undefined
    if (l.glow && l.glowB > 0) {
      ctx.save()
      ctx.shadowColor = l.glowC
      ctx.shadowBlur = l.glowB
      ctx.fillStyle = fill
      paintLine(ctx, 'fill', t, ax, ty, l, spread)
      paintLine(ctx, 'fill', t, ax, ty, l, spread)
      thicken(t, ty, spread)
      ctx.restore()
    }
    if (l.stroke && l.strokeW > 0) {
      ctx.lineJoin = 'round'
      ctx.miterLimit = 2
      ctx.lineWidth = l.strokeW * 2 + bw // the outline wraps the thickened letters
      ctx.strokeStyle = l.strokeC
      paintLine(ctx, 'stroke', t, ax, ty, l, spread)
    }
    thicken(t, ty, spread)
    ctx.fillStyle = fill
    paintLine(ctx, 'fill', t, ax, ty, l, spread)
  })
  ctx.restore()
}

const hash01 = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) }

/**
 * Three claw marks in blood red (a hook counter at III): tapered, slightly ragged upright scratches, darker towards their tips, with a dark edge and a couple of drops. They span the
 * letters' own width (at least a claw's) inside the text box, so the layer's box and position stay
 * exactly the same. Same shape every frame (seeded by the text); cached with the text bitmap.
 */
function drawClaws(ctx: Ctx, l: TextLayer, X: number, Y: number, h: number) {
  let x0 = Infinity, x1 = -Infinity
  layerLines(l).forEach((line, i, lines) => {
    const w = spreads(l.align, lines, i) ? l.w : runWidth(ctx, line, l)
    const left = lineStart(l.align, X, l.w, w)
    x0 = Math.min(x0, left); x1 = Math.max(x1, left + w)
  })
  if (!Number.isFinite(x0)) return
  const spread = Math.max(x1 - x0, l.size * 0.8)
  const left = l.align === 'right' ? x1 - spread : l.align === 'center' ? (x0 + x1 - spread) / 2 : x0
  // span the letters' real ink (ascent / descent of the first and last line), not the line-height box:
  // the glyphs sit high in that box, and claws filling it looked like the text dropped
  const lines = layerLines(l), lineH = l.size * l.lh
  const m0 = ctx.measureText(lines[0] || 'I'), m1 = ctx.measureText(lines[lines.length - 1] || 'I')
  const inkTop = Y + lineH * 0.5 - (m0.actualBoundingBoxAscent || l.size * 0.36)
  const inkBot = Y + lineH * (lines.length - 0.5) + (m1.actualBoundingBoxDescent || l.size * 0.36)
  // a little longer than the letters, reaching above and below them
  const pad = (inkBot - inkTop) * 0.14
  const top = inkTop - pad, bottom = inkBot + pad, tall = bottom - top
  void h
  const lean = 0 // upright
  const color = l.clawC ?? '#a3000f'
  let seed = 0
  for (const c of l.text + l.id) seed = (seed * 31 + c.charCodeAt(0)) % 9973
  ctx.save()
  ctx.letterSpacing = '0px'
  ctx.lineJoin = 'round'
  for (let k = 0; k < 3; k++) {
    // the middle claw is the longest, the outer ones start a little lower / end a little higher
    const cx = left + spread * (0.18 + 0.32 * k) + (hash01(seed + k * 7) - 0.5) * spread * 0.05
    const t0 = top + tall * (k === 1 ? 0 : 0.07 + 0.05 * hash01(seed + k)), t1 = bottom - tall * (k === 1 ? 0 : 0.05 * hash01(seed + k * 3))
    const ax = cx + lean / 2, bx = cx - lean / 2
    const len = Math.hypot(bx - ax, t1 - t0) || 1
    const nx = (t1 - t0) / len, ny = -(bx - ax) / len
    const width = Math.max(3, l.size * 0.13)
    const side1: [number, number][] = [], side2: [number, number][] = []
    const n = 14
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const px = ax + (bx - ax) * t, py = t0 + (t1 - t0) * t
      // pointed at both ends, widest a third of the way down, ragged edges
      const w = width * Math.sin(Math.PI * t ** 0.75) ** 0.8 * (0.82 + 0.36 * hash01(seed + k * 31 + i))
      const j = (hash01(seed + k * 17 + i * 3.1) - 0.5) * width * 0.18
      side1.push([px + nx * (w / 2 + j), py + ny * (w / 2 + j)])
      side2.push([px - nx * (w / 2 - j), py - ny * (w / 2 - j)])
    }
    const outline = [...side1, ...[...side2].reverse()]
    const trace = (dx = 0, dy = 0) => {
      ctx.beginPath()
      outline.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)))
      ctx.closePath()
    }
    const tone = tones(color)
    // semi-3D: a gouge cut into the surface, lit from the top-left. Shadow cast down-right first…
    ctx.fillStyle = SHADOW
    trace(width * 0.16, width * 0.2)
    ctx.fill()
    trace()
    ctx.lineWidth = l.stroke ? Math.max(1.5, l.strokeW * 1.2) : Math.max(1.5, width * 0.18)
    ctx.strokeStyle = l.stroke ? l.strokeC : 'rgba(0,0,0,.6)'
    ctx.stroke()
    // …then the cut itself: its left wall in shadow, the right wall catching the light
    const g = ctx.createLinearGradient(cx - width / 2, 0, cx + width / 2, 0)
    g.addColorStop(0, tone.deep)
    g.addColorStop(0.35, tone.dark)
    g.addColorStop(0.62, color)
    g.addColorStop(0.85, tone.lit)
    g.addColorStop(1, tone.dark)
    ctx.save()
    if (l.glow && l.glowB > 0) { ctx.shadowColor = l.glowC; ctx.shadowBlur = l.glowB }
    ctx.fillStyle = g
    ctx.fill()
    ctx.restore()
    // darker towards the tip, where the cut is deepest
    const v = ctx.createLinearGradient(0, t0, 0, t1)
    v.addColorStop(0, 'rgba(20,0,2,.35)')
    v.addColorStop(0.45, 'rgba(20,0,2,0)')
    v.addColorStop(0.75, 'rgba(20,0,2,0)')
    v.addColorStop(1, 'rgba(20,0,2,.6)')
    ctx.fillStyle = v
    ctx.fill()
    // the deep groove, a little left of centre, and the lit lip along the right edge
    ctx.save()
    ctx.lineCap = 'round'
    ctx.globalAlpha *= 0.75
    ctx.strokeStyle = tone.deep
    ctx.lineWidth = Math.max(1, width * 0.16)
    ctx.beginPath()
    ctx.moveTo(ax + (bx - ax) * 0.15 - width * 0.08, t0 + (t1 - t0) * 0.15)
    ctx.lineTo(ax + (bx - ax) * 0.8 - width * 0.05, t0 + (t1 - t0) * 0.8)
    ctx.stroke()
    ctx.globalAlpha = 0.7
    ctx.strokeStyle = mixHex(tone.lit, '#ffffff', 0.35)
    ctx.lineWidth = Math.max(0.8, width * 0.07)
    ctx.beginPath()
    side1.slice(2, -3).forEach(([x, y], i) => (i ? ctx.lineTo(x - width * 0.06, y) : ctx.moveTo(x - width * 0.06, y)))
    ctx.stroke()
    // a wet glint high on the cut
    ctx.globalAlpha = 0.55
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = Math.max(0.8, width * 0.08)
    ctx.beginPath()
    ctx.moveTo(cx + width * 0.12, t0 + tall * 0.18)
    ctx.lineTo(cx + width * 0.1, t0 + tall * 0.36)
    ctx.stroke()
    ctx.restore()
    // a glossy drop under two of the claws
    if (k !== 1) drop3d(ctx, bx - lean * 0.04, t1 + width * 0.6, width * (0.22 + 0.1 * hash01(seed + k * 5)), color, 1.15)
  }
  ctx.restore()
}

/**
 * Where a hook counter's claw marks stand: centred where the numeral is (by the text's alignment),
 * from a little above to a little below the letters' ink, so the box and position stay the same.
 */
function clawBox(ctx: Ctx, l: TextLayer, W: number, H: number): ClawBox {
  const X = layerX(l, W), Y = layerY(l, H), lines = layerLines(l), lineH = l.size * l.lh
  ctx.save()
  ctx.font = fontSpec(l)
  const last = lines[lines.length - 1] || 'I'
  const m = ctx.measureText(last)
  const w = spreads(l.align, lines, lines.length - 1) ? l.w : m.width + (nativeLetterSpacing ? 0 : l.track * [...last].length)
  ctx.restore()
  const cx = l.align === 'right' ? X + l.w - w / 2 : l.align === 'center' ? X + l.w / 2 : X + w / 2
  const mid = Y + lineH * (lines.length - 0.5)
  const up = m.actualBoundingBoxAscent || l.size * 0.36, down = m.actualBoundingBoxDescent || l.size * 0.04
  const pad = (up + down) * 0.16
  return { cx, top: mid - up - pad, bottom: mid + down + pad }
}

/** The outline an eliminated effect is cut to on one layer: a frame's / shape's own shape (round avatars, rounded cards). */
function spotClip(doc: Doc, key: string): ((ctx: CanvasRenderingContext2D) => void) | undefined {
  if (!key.startsWith('l:')) return undefined
  const l = doc.layers.find(x => x.id === key.slice(2))
  if (!l) return undefined
  const x = layerX(l, doc.width), y = layerY(l, doc.height)
  if (l.kind === 'frame') return ctx => traceShape(ctx, l.shape, x, y, l.w, l.h, l.radius)
  if (l.kind === 'shape' && !l.rotation && l.form !== 'line') return ctx => { ctx.translate(x, y); traceForm(ctx, l, l.w, l.h); ctx.translate(-x, -y) }
  return undefined
}

/** `src`: the asset's frame to draw (video / animation frame), default its live frame */
export function drawImageLayer(ctx: CanvasRenderingContext2D, l: ImageLayer, W: number, H: number, asset: Asset | undefined, src = asset && assetFrame(asset), assets?: Record<string, Asset>, frames?: Record<string, CanvasImageSource>) {
  if (!asset || !src || l.opacity <= 0) return
  ctx.save()
  ctx.globalAlpha *= l.opacity
  ctx.imageSmoothingQuality = 'high'
  // what its green screens show goes under the keyed picture, so things in front stay in front
  if (l.key?.screens && assets) drawScreens(ctx, l.key, layerX(l, W), layerY(l, H), l.w, l.h, assets, frames)
  ctx.drawImage(l.key ? applyKey(src, l.key, l.w, l.h) : src, layerX(l, W), layerY(l, H), l.w, l.h)
  ctx.restore()
}

/** Trace a frame shape filling the box (x, y, w, h). */
export function traceShape(ctx: CanvasRenderingContext2D, shape: FrameShape, x: number, y: number, w: number, h: number, radius: number) {
  ctx.beginPath()
  if (shape === 'circle') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
  else if (shape === 'rounded') ctx.roundRect(x, y, w, h, Math.max(0, Math.min(radius, w / 2, h / 2)))
  else if (shape === 'rect') ctx.rect(x, y, w, h)
  else {
    const pts = shape === 'hexagon'
      ? [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]
      : [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * w, y + py * h) : ctx.moveTo(x + px * w, y + py * h)))
    ctx.closePath()
  }
}

/** Where the frame's image lands: scaled to cover the frame × zoom, shifted by pan. */
export function frameImageRect(l: FrameLayer, x: number, y: number, iw: number, ih: number) {
  const k = Math.max(l.w / iw, l.h / ih) * l.zoom
  const dw = iw * k, dh = ih * k
  return { x: x + (l.w - dw) * (1 - l.panX) / 2, y: y + (l.h - dh) * (1 - l.panY) / 2, w: dw, h: dh }
}

export function drawFrameLayer(ctx: CanvasRenderingContext2D, l: FrameLayer, W: number, H: number, asset: Asset | undefined, placeholder: boolean, src = asset && assetFrame(asset)) {
  if (l.opacity <= 0) return
  const X = layerX(l, W), Y = layerY(l, H)
  ctx.save()
  ctx.globalAlpha *= l.opacity
  traceShape(ctx, l.shape, X, Y, l.w, l.h, l.radius)
  ctx.clip()
  if (asset && src) {
    const r = frameImageRect(l, X, Y, asset.img.naturalWidth, asset.img.naturalHeight)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(l.key ? applyKey(src, l.key, r.w, r.h) : src, r.x, r.y, r.w, r.h)
  } else if (placeholder) {
    ctx.fillStyle = 'rgba(150,156,168,.35)'
    ctx.fill()
  }
  if (l.border && l.borderW > 0) {
    // stroke is centred on the outline, the clip keeps the inner half: the border stays inside the frame
    ctx.lineWidth = l.borderW * 2
    ctx.strokeStyle = l.borderC
    ctx.stroke()
  }
  ctx.restore()
}

/* ---------- cached bitmaps of expensive text ---------- */

/**
 * Glow (shadow blur) and outline make text slow to rasterise, and the editor, animation preview,
 * exports and OBS redraw the same unchanged text every frame. Such a layer is drawn once into its
 * own bitmap, at the same pixel alignment, and copied from then on until its look changes.
 */
const sprites = new Map<string, Sprite>()
let fontEpoch = 0
if (typeof document !== 'undefined' && document.fonts) document.fonts.addEventListener('loadingdone', () => { fontEpoch++ })

const needsSprite = (l: TextLayer) => (l.glow && l.glowB > 0) || (l.stroke && l.strokeW > 0) || fauxBold(l) || !!l.claw

/** everything that changes how the text looks, but not where it sits */
const buildSpriteKey = (l: TextLayer) =>
  `${fontEpoch}|${l.text}|${l.font}|${l.weight}|${l.bold ? 'b' : ''}|${l.claw ? `c${l.clawC ?? ''}` : ''}|${l.size}|${l.lh}|${l.track}|${l.align}|${l.w}|${l.fill}|${l.c1}|${l.c2}|${l.glow ? `${l.glowC}/${l.glowB}` : ''}|${l.stroke ? `${l.strokeC}/${l.strokeW}` : ''}`

/**
 * The key is a long string; building it for every text on every frame showed up as garbage-collection
 * time while dragging. Layers are immutable (any edit makes a new object), so it is kept per object.
 */
const spriteKeys = new WeakMap<TextLayer, { epoch: number; key: string }>()
function spriteKey(l: TextLayer) {
  const hit = spriteKeys.get(l)
  if (hit?.epoch === fontEpoch) return hit.key
  const key = buildSpriteKey(l)
  spriteKeys.set(l, { epoch: fontEpoch, key })
  return key
}

function textSprite(l: TextLayer, X: number, Y: number, W: number, H: number, slot = l.id): Sprite | null {
  const key = spriteKey(l)
  const hit = sprites.get(slot)
  if (hit?.key === key) return hit
  const canvas = hit?.canvas ?? document.createElement('canvas')
  const ctx = canvas.getContext('2d') as Ctx | null
  if (!ctx) return null
  // horizontal extent of the actual lines (text may overflow its box), plus room for glow, outline and glyph overhang
  ctx.font = fontSpec(l)
  if (nativeLetterSpacing) ctx.letterSpacing = `${l.track}px`
  let x0 = X, x1 = X + l.w
  layerLines(l).forEach((line, i, lines) => {
    const w = spreads(l.align, lines, i) ? l.w : runWidth(ctx, line, l)
    const left = lineStart(l.align, X, l.w, w)
    x0 = Math.min(x0, left); x1 = Math.max(x1, left + w)
  })
  const pad = Math.ceil((l.glow ? l.glowB * 2 : 0) + (l.stroke ? l.strokeW * 2 : 0) + l.size * 0.6)
  const ox = Math.floor(x0 - X) - pad, oy = -pad
  const cw = Math.ceil(x1 - X) + pad - ox, ch = layerHeight(l) + pad * 2
  if (cw * ch > 16_000_000) return null // absurdly large: just draw it directly
  canvas.width = cw
  canvas.height = ch
  const sctx = canvas.getContext('2d') as Ctx
  sctx.translate(-(X + ox), -(Y + oy))
  drawTextLayer(sctx, l, W, H)
  // drop the oldest ones (not all at once: a table full of styled cells would rebuild every frame)
  sprites.delete(slot)
  while (sprites.size >= 800) sprites.delete(sprites.keys().next().value!)
  const s = { key, canvas, ox, oy }
  sprites.set(slot, s)
  return s
}

/* ---------- looping text effects ---------- */

/** Outline of the letters with a dash pattern (used by the neon chase effect). */
function strokeTextDashed(ctx: Ctx, l: TextLayer, W: number, H: number, offset: number, dash: number[], color: string, width: number, alpha: number) {
  const X = layerX(l, W), Y = layerY(l, H), lineH = l.size * l.lh
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.font = fontSpec(l)
  if (nativeLetterSpacing) ctx.letterSpacing = `${l.track}px`
  ctx.textAlign = canvasAlign(l.align)
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.setLineDash(dash)
  ctx.lineDashOffset = offset
  ctx.lineWidth = width
  ctx.strokeStyle = color
  const ax = anchorX(l.align, X, l.w)
  layerLines(l).forEach((line, i, lines) => paintLine(ctx, 'stroke', line, ax, Y + lineH * (i + 0.5), l, spreads(l.align, lines, i) ? line : undefined))
  ctx.restore()
}

/* ---------- running text ---------- */

const measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
/** the one line a running text shows: its lines joined */
const marqueeLine = (l: TextLayer) => l.text.split('\n').map(s => s.trim()).filter(Boolean).join('   ·   ')

/** width of one repeat (text + gap), in px */
export function marqueePeriod(l: TextLayer) {
  if (!measureCtx || !l.marquee) return 1
  measureCtx.font = fontSpec(l)
  if (nativeLetterSpacing) measureCtx.letterSpacing = `${l.track}px`
  return Math.max(1, measureCtx.measureText(marqueeLine(l)).width + l.marquee.gap)
}

/** seconds for a running text to come back to where it started (exports loop seamlessly over it) */
export const marqueeLength = (doc: Doc) => Math.max(0, ...doc.layers.map(l => (l.kind === 'text' && l.visible && l.marquee ? marqueePeriod(l) / l.marquee.speed : 0)))

const marqueeCanvas = new Map<string, HTMLCanvasElement>()

/**
 * Running text: the text on one line, repeated end to end and moving through the layer's box, cut
 * at the box's left and right edges (softly, with `fade`). Glow and outline come along.
 */
function drawMarquee(ctx: CanvasRenderingContext2D, l: TextLayer, W: number, H: number, clock: number) {
  const m = l.marquee!
  const X = layerX(l, W), Y = layerY(l, H), h = layerHeight(l)
  const line = marqueeLine(l)
  const period = marqueePeriod(l)
  const tw = period - m.gap
  // room around the letters for the glow and outline
  const pad = Math.ceil((l.glow ? l.glowB * 2 : 0) + (l.stroke ? l.strokeW * 2 : 0) + l.size * 0.4)
  let c = marqueeCanvas.get(l.id)
  if (!c) { if (marqueeCanvas.size > 50) marqueeCanvas.clear(); c = document.createElement('canvas'); marqueeCanvas.set(l.id, c) }
  const cw = Math.max(1, Math.ceil(l.w)), ch = Math.max(1, Math.ceil(h + pad * 2))
  if (c.width !== cw) c.width = cw
  if (c.height !== ch) c.height = ch
  const cx = c.getContext('2d')!
  cx.setTransform(1, 0, 0, 1, 0, 0)
  cx.clearRect(0, 0, cw, ch)
  // where the first copy starts (moving left: from 0 back by the distance travelled)
  const travelled = ((clock * m.speed) % period + period) % period
  let x = m.dir === 'left' ? -travelled : travelled - period
  const lineH = l.size * l.lh
  const copy: TextLayer = { ...l, text: line, align: 'left', marquee: null, w: Math.ceil(tw) + 2, y: Math.round(pad + (h - lineH) / 2), x: 0 }
  // drawTextLayer works in overlay coordinates: shift the copy into this small canvas
  for (; x < cw; x += period) drawTextLayer(cx as unknown as Ctx, { ...copy, x: Math.round(x) }, cw, ch)
  if (m.fade) {
    const f = Math.min(cw * 0.15, l.size * 2.2) / cw
    const g = cx.createLinearGradient(0, 0, cw, 0)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(f, '#000')
    g.addColorStop(1 - f, '#000')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    cx.globalCompositeOperation = 'destination-in'
    cx.fillStyle = g
    cx.fillRect(0, 0, cw, ch)
    cx.globalCompositeOperation = 'source-over'
  }
  ctx.drawImage(c, X, Y - pad)
}

/** Text with a looping effect: the plain and glowing letters come from cached bitmaps, textfx adds the rest. */
/** the same layer without glow, one object per layer (so its sprite key is cached too) */
const plainOf = new WeakMap<TextLayer, TextLayer>()

/**
 * A text drawn exactly like a text box on the overlay (a table's styled text): its effect, or its
 * cached bitmap when it has a glow / outline, else straight onto the canvas.
 */
function drawTextBox(ctx: CanvasRenderingContext2D, l: TextLayer, clock: number) {
  const X = l.x ?? 0, Y = l.y ?? 0
  if (hasFx(l)) return drawFxText(ctx as Ctx, l, X, Y, 0, 0, clock)
  const sp = needsSprite(l) ? textSprite(l, X, Y, 0, 0) : null
  if (sp) ctx.drawImage(sp.canvas, X + sp.ox, Y + sp.oy)
  else drawTextLayer(ctx as Ctx, l, 0, 0)
}

function drawFxText(ctx: Ctx, l: TextLayer, X: number, Y: number, W: number, H: number, clock: number) {
  const glowing = l.glow && l.glowB > 0
  let plain = plainOf.get(l)
  if (!plain) { plain = { ...l, glow: false }; plainOf.set(l, plain) }
  drawTextFx(ctx, l, clock, {
    base: textSprite(plain, X, Y, W, H, l.id + '|plain'),
    full: glowing ? textSprite(l, X, Y, W, H) : null,
    glowing,
    box: { x: X, y: Y, w: l.w, h: layerHeight(l) },
    plain: () => drawTextLayer(ctx, plain, W, H),
    plainInto: c => drawTextLayer(c as Ctx, plain, W, H),
    glow: () => drawTextLayer(ctx, l, W, H),
    dashed: (offset, dash, color, width, alpha) => strokeTextDashed(ctx, l, W, H, offset, dash, color, width, alpha),
  })
}

const hiddenBy = (a: AnimState | null | undefined) => !!a && (a.alpha <= 0 || a.reveal <= 0 || a.chars <= 0)

/** Apply an animated look (fade, move, scale around the box centre, wipe clip) to everything drawn next. */
function applyAnim(ctx: CanvasRenderingContext2D, a: AnimState, box: { x: number; y: number; w: number; h: number }, snap = false) {
  ctx.globalAlpha *= a.alpha
  // a cached bitmap moves by whole pixels so it is copied, never resampled
  if (snap) ctx.translate(Math.round(a.dx), Math.round(a.dy))
  else ctx.translate(a.dx, a.dy)
  if (a.scale !== 1) {
    ctx.translate(box.x + box.w / 2, box.y + box.h / 2)
    ctx.scale(a.scale, a.scale)
    ctx.translate(-(box.x + box.w / 2), -(box.y + box.h / 2))
  }
  if (a.reveal < 1) {
    // reveal from the left; the margin keeps glow / outline / border inside the clip
    const pad = 60
    ctx.beginPath()
    ctx.rect(box.x - pad, box.y - pad, (box.w + pad * 2) * a.reveal, box.h + pad * 2)
    ctx.clip()
  }
}

/** indices n-1 … 0 (the layers, bottom first) */
function* bottomUp(n: number) { for (let i = n - 1; i >= 0; i--) yield i }

export interface SceneOptions {
  /** layer to leave out (e.g. while it is being edited inline) */
  skipId?: string | null
  /** solid colour painted under everything (for formats without alpha) */
  matte?: string
  /** editor only: show empty frames as a grey shape */
  placeholders?: boolean
  /** animation time in seconds; undefined = every layer in its finished, still state */
  t?: number
  /** groups replaying on their own clock: group id → seconds since its replay */
  groupT?: Record<string, number>
  /** exports: frame-exact video / animation frames by asset id (default: what is playing now) */
  frames?: Record<string, CanvasImageSource>
  /** draw eliminated marks in their end state, without the switch animation (exports, thumbnails) */
  instantMarks?: boolean
  /** seconds for looping text effects (fire, glitch, glow pulse…); default the wall clock */
  clock?: number
  /** editor: carousels (layer ids) held still on the picture being placed and sized; a carousel's text picked holds it on that text's picture */
  carouselPin?: readonly string[]
}

/** the overlay layer's stand-in asset: drawImageLayer only needs one to be there (the frame is the overlay's) */
const BG_PSEUDO = { id: BG_ASSET, name: 'Background', url: '' } as Asset
/** a version per overlay picture, for the caches of glows / shadows / marks drawn around it */
const bgIds = new WeakMap<object, number>()
let bgCount = 0
function bgVer(bg: CanvasImageSource) {
  let n = bgIds.get(bg)
  if (n == null) bgIds.set(bg, (n = ++bgCount))
  return `${BG_ASSET}${n}`
}
/** a video or animation frame (not a still picture) */
const bgMoves = (bg: CanvasImageSource) => !(bg instanceof HTMLImageElement)
/** where the overlay's layer (or a picture merged from it) is, the bottom-most one; -1 if it is not a layer */
function baseIndex(doc: Doc) {
  for (let i = doc.layers.length - 1; i >= 0; i--) if (isBaseLayer(doc.layers[i])) return i
  return -1
}

export function drawScene(
  ctx: CanvasRenderingContext2D, doc: Doc, bg: CanvasImageSource | null,
  assets: Record<string, Asset>, opts: SceneOptions = {},
) {
  const { width: W, height: H } = doc
  // the editor / OBS (not exports): get the next big moments ready while idle
  if (!opts.instantMarks) warmAhead(doc, bg, assets)
  ctx.clearRect(0, 0, W, H)
  if (opts.matte) {
    ctx.fillStyle = opts.matte
    ctx.fillRect(0, 0, W, H)
  }
  // the overlay: drawn here at the bottom, unless it was turned into a layer (then it is drawn as that layer)
  const base = baseIndex(doc)
  // ad break: everything but the ad panels shrinks into the top-right corner (a transform, nothing moves)
  const ads = adFrame(doc, !!opts.instantMarks)
  const squeeze = ads && ads.k < 1 ? (c: Ctx) => { c.translate(ads.x, ads.y); c.scale(ads.k, ads.k) } : null
  if (bg && base < 0) {
    if (squeeze) { ctx.save(); squeeze(ctx) }
    if (doc.bgKey?.screens) drawScreens(ctx as CanvasRenderingContext2D, doc.bgKey, 0, 0, W, H, assets, opts.frames)
    ctx.drawImage(doc.bgKey ? applyKey(bg, doc.bgKey, W, H) : bg, 0, 0, W, H)
    if (squeeze) ctx.restore()
  }
  const groups = groupFrames(doc, opts.t, opts.groupT)
  const clock = opts.clock ?? performance.now() / 1000
  // snow falls either just over the background, or over everything (after the layers, below)
  // weather: the back pass under the layers (mist, the summer sky, far particles), the front pass over them
  // (waiting for Start in the Replace tab: nothing yet; a timed fireworks show ends by itself)
  const weather = hasWeather(doc) ? weatherNow(doc.weather!, clock, !!opts.instantMarks) : null
  // the fireworks' sound, scheduled on the clock they are drawn with (the editor and OBS; never exports or thumbnails)
  if (!opts.instantMarks) fireworksSoundTick(weather?.fireworks.on ? weather.fireworks : null, clock)
  // the back pass sits right over the overlay: over its layer when it is one, so it is never hidden under it
  let backDue = !!weather
  const drawBack = () => { backDue = false; drawWeather(ctx as CanvasRenderingContext2D, W, H, weather!, clock, 'back', !!opts.instantMarks) }
  if (backDue && base < 0) drawBack()
  // generators' repair effects (sparks and smoke, or the green glow-up), around their icons
  const gens = genFxFrame(doc, !!opts.instantMarks, clock)
  // during an ad break the ad (its blocks, their pictures, an ad's own pictures / carousels / texts) goes over
  // the shrunk slide: whatever reaches into the picture stays in front of the overlay's layers (a Player's
  // Item card, a scoreboard…). Among themselves they keep their order.
  let order: Iterable<number>
  if (ads && ads.p > 0) {
    const rest: number[] = [], late: number[] = []
    // (a panel spanning the picture, the frame round it or a backdrop, stays where it is: it would cover the slide)
    const front = (l: Layer) => ads.isPanel(l) && (!!l.ad || !(l.w > W / 2 && layerHeight(l) > H / 2))
    for (let i = doc.layers.length - 1; i >= 0; i--) (front(doc.layers[i]) ? late : rest).push(i)
    order = rest.concat(late)
  } else order = bottomUp(doc.layers.length)
  // carousels' texts (by carousel id, bottom-most first): shown with their picture only, handed over with it
  const carText = new Map<string, TextLayer[]>()
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const t = doc.layers[i]
    if (t.kind === 'text' && t.car) { const list = carText.get(t.car.id); if (list) list.push(t); else carText.set(t.car.id, [t]) }
  }
  const cars = carText.size ? new Map(doc.layers.filter(isCarousel).map(l => [l.id, l])) : null
  /** what carousel `l` shows now (held on a picture in the editor, or at the clock) */
  const carShown = (l: ImageLayer & { carousel: NonNullable<ImageLayer['carousel']> }) => shownAt(l.carousel, clock, pinnedItem(l, opts.carouselPin, carText.get(l.id) ?? []))
  /** one of a carousel's texts, made up with its picture for a hand-over (its looping effect too) */
  const paintCarText = (c: Ctx, t: TextLayer) => {
    const X = layerX(t, W), Y = layerY(t, H), rot = rotationOf(t)
    if (rot) { const cx = X + t.w / 2, cy = Y + layerHeight(t) / 2; c.translate(cx, cy); c.rotate(rot * Math.PI / 180); c.translate(-cx, -cy) }
    if (t.marquee && t.text.trim()) drawMarquee(c as CanvasRenderingContext2D, t, W, H, clock)
    else if (hasFx(t)) drawFxText(c, t, X, Y, W, H, clock)
    else drawTextLayer(c, t, W, H)
  }
  for (const i of order) {
    if (backDue && i < base) drawBack()
    const l = doc.layers[i]
    if (!l.visible || l.id === opts.skipId) continue
    // a carousel's text: only while its picture is on and still (its carousel hands it over with the picture)
    if (cars && l.kind === 'text' && l.car) {
      const home = cars.get(l.car.id), at = home ? keysOf(home.carousel).indexOf(l.car.item) : -1
      if (home && at >= 0) {
        if (!home.visible) continue
        const st = carShown(home)
        if (st.p > 0 || st.i !== at) continue
      }
    }
    // ad panels show only during the break; the rest shrinks while it is on
    const panel = !!ads && ads.isPanel(l)
    if (panel && (ads!.p <= 0 || ads!.otherAd(l))) continue
    const place = panel ? (c: Ctx) => ads!.placePanel(c, l) : squeeze
    // a group's block animation wraps its elements' own animations (an outer group's wraps an inner one's);
    // looping groups have their own clock
    const gf = layerFrames(doc, groups, l, opts.t)
    const gstates = gf.list.filter(f => f.state)
    const a = animState(l, gf.t, W, H)
    if (gstates.some(f => hiddenBy(f.state)) || hiddenBy(a)) continue
    const X = layerX(l, W), Y = layerY(l, H)
    // looping text effects (not while the typewriter is still writing the text)
    // hook counters: claw marks in place of the numeral, drawn from the 3D art every frame (they animate)
    const claws = l.kind === 'text' ? clawCount(l) : 0
    // running text: drawn on its own (no looping effect or cached bitmap; it moves every frame)
    const marq = !claws && l.kind === 'text' && !!l.marquee && !!l.text.trim()
    const fx = !marq && !claws && l.kind === 'text' && hasFx(l) && (a?.chars ?? 1) >= 1
    // the bitmap is used only where it gives the very same pixels: whole-pixel position, no scaling, all characters shown
    const sprite = !marq && !fx && !claws && l.kind === 'text' && needsSprite(l) && Number.isInteger(X) && Number.isInteger(Y)
      && (a?.chars ?? 1) >= 1 && gstates.every(f => (f.state!.scale ?? 1) === 1) && (a?.scale ?? 1) === 1
      // shrunk for an ad break: drawn as text, so it stays sharp (a scaled bitmap would blur)
      && !(squeeze && !panel)
      ? textSprite(l, X, Y, W, H) : null
    const rot = rotationOf(l)
    const paint = (c: Ctx) => {
      c.save()
      for (const f of gstates) applyAnim(c, f.state!, f.box, !!sprite)
      if (a) applyAnim(c, a, { x: X, y: Y, w: l.w, h: layerHeight(l) }, !!sprite)
      // rotated pictures / frames turn around their centre, glow, effects and repair sparks included
      if (rot) { const cx = X + l.w / 2, cy = Y + layerHeight(l) / 2; c.translate(cx, cy); c.rotate(rot * Math.PI / 180); c.translate(-cx, -cy) }
      if (claws && drawHookClaws(c, l.id, claws, clawBox(c as Ctx, l as TextLayer, W, H), (l as TextLayer).clawC ?? '#a3000f', !!opts.instantMarks,
        (l as TextLayer).glow && (l as TextLayer).glowB > 0 ? { color: (l as TextLayer).glowC, blur: (l as TextLayer).glowB } : undefined)) { /* drawn */ }
      else if (marq) drawMarquee(c as CanvasRenderingContext2D, l as TextLayer, W, H, clock)
      else if (fx) drawFxText(c, l as TextLayer, X, Y, W, H, clock)
      else if (sprite) c.drawImage(sprite.canvas, X + sprite.ox, Y + sprite.oy)
      else if (l.kind === 'image') {
        const own = l.assetId === BG_ASSET
        const asset = own ? (bg ? BG_PSEUDO : undefined) : assets[l.assetId], src = own ? bg ?? undefined : opts.frames?.[l.assetId]
        // a carousel: its pictures taking turns (the glow / outline / effects follow whichever is on)
        if (!own && isCarousel(l)) {
          const texts = carText.get(l.id) ?? []
          const pin = pinnedItem(l, opts.carouselPin, texts)
          if (!hasLook(l)) drawCarousel(c as CanvasRenderingContext2D, l, W, H, assets, clock, opts.frames, pin, texts, paintCarText)
          // (the glow's bitmap spans every picture's box)
          else drawWithLook(c, coverLayer(l, W, H), W, H, clock, l.carousel.items.join('|'), true, !!opts.frames,
            (cc, solid) => drawCarousel(cc, solid ? { ...l, opacity: 1 } : l, W, H, assets, clock, opts.frames, pin, texts, paintCarText))
        } else if (!hasLook(l)) drawImageLayer(c, l, W, H, asset, src, assets, opts.frames)
        else drawWithLook(c, l, W, H, clock, own ? (bg ? bgVer(bg) : '') : asset?.url ?? '', (own ? !!bg && bgMoves(bg) : !!asset?.media) || screensMove(l.key, assets), own || !!src,
          (cc, solid) => drawImageLayer(cc, solid ? { ...l, opacity: 1 } : l, W, H, asset, src, assets, opts.frames))
      } else if (l.kind === 'frame') {
        const asset = assets[l.assetId], src = opts.frames?.[l.assetId]
        if (gens) drawGenFx(c as CanvasRenderingContext2D, l, W, H, gens, clock, 0)
        if (!hasLook(l)) drawFrameLayer(c, l, W, H, asset, !!opts.placeholders, src)
        // the glow / outline follow the real picture only (an empty frame's grey placeholder is editor-only)
        else drawWithLook(c, l, W, H, clock, asset?.url ?? '', !!asset?.media, !!src,
          (cc, solid) => drawFrameLayer(cc, solid ? { ...l, opacity: 1 } : l, W, H, asset, solid ? false : !!opts.placeholders, src))
        if (gens) drawGenFx(c as CanvasRenderingContext2D, l, W, H, gens, clock, 1)
      }
      else if (l.kind === 'bracket') drawBracketLayer(c as CanvasRenderingContext2D, l, W, H, assets, !!opts.instantMarks, clock, drawTextBox)
      else if (l.kind === 'table') drawTableLayer(c as CanvasRenderingContext2D, l, W, H, { instant: !!opts.instantMarks, clock, placeholder: !!opts.placeholders, t: gf.t, assets, text: drawTextBox })
      else if (l.kind === 'chat') drawChatLayer(c as CanvasRenderingContext2D, l, W, H, { placeholder: !!opts.placeholders })
      else if (l.kind === 'shape') drawShapeLayer(c as CanvasRenderingContext2D, l, W, H, assets)
      else if (l.kind === 'items') {
        // off screen until Show; the editor shows it faintly meanwhile, so it can still be placed and edited
        const pf = popFrame(l, W, H, !!opts.instantMarks)
        if (pf.p > 0 || opts.placeholders) {
          c.save()
          if (pf.p > 0) c.translate(pf.dx, pf.dy)
          else c.globalAlpha *= 0.3
          drawItemsLayer(c as CanvasRenderingContext2D, l, W, H, assets, clock, drawTextBox)
          c.restore()
        }
      }
      else drawTextLayer(c, l, W, H, a?.chars ?? 1)
      c.restore()
    }
    // eliminated: greyed out and nearly black (animating in / out when the mark changes)
    const mp = markProgress('d:' + l.id, !!l.dead, !!opts.instantMarks)
    if (place) { ctx.save(); place(ctx) }
    if (mp <= 0) { paint(ctx); if (place) ctx.restore(); continue }
    const pad = l.kind === 'text' ? l.size * 0.8 + (l.glow ? l.glowB * 2 : 0) + (l.stroke ? l.strokeW * 2 : 0) : 8 + (l.kind === 'frame' && l.border ? l.borderW : 0) + (hasLook(l) ? lookPad(l) : 0)
    // an entrance animation can move the layer anywhere: then darken the whole canvas area it may cover
    // (turned: the box it sweeps through)
    const reach = rot ? (Math.hypot(l.w, layerHeight(l)) - Math.min(l.w, layerHeight(l))) / 2 : 0
    const area = a || gstates.length ? { x: 0, y: 0, w: W, h: H } : { x: X - pad - reach, y: Y - pad - reach, w: l.w + (pad + reach) * 2, h: layerHeight(l) + (pad + reach) * 2 }
    // a layer that does not move can keep its darkened bitmap: video / GIF, text effects and animations redo it per frame
    const own = isBgLayer(l)
    const asset = l.kind === 'image' || l.kind === 'frame' ? assets[l.assetId] : undefined
    const still = !a && !gstates.length && !fx && !marq && !claws && !asset?.media && !(own && (!bg || bgMoves(bg))) && !hasImageFx(l) && !isCarousel(l) && !(gens && l.link && gens.has(l.link)) && !(l.kind === 'bracket' && (l.loop || bracketNameFx(l) > 0)) && !(l.kind === 'items' && itemsLoopLength(l) > 0)
    drawMarked(ctx, W, H, area, mp, paint, still ? l : undefined, `${fontEpoch}|${own && bg ? bgVer(bg) : asset?.url ?? ''}|${!!opts.placeholders}`)
    if (place) ctx.restore()
  }
  if (backDue) drawBack()
  if (weather) drawWeather(ctx as CanvasRenderingContext2D, W, H, weather, clock, 'front', !!opts.instantMarks)
  // skulls on eliminated layers / groups: in front of everything (skipped outright when nothing is marked)
  // (Play now shows the eliminated effect with nothing eliminated)
  if (docHasMarks(doc) || marksAnimating() || elimCueLive(doc, assets, !!opts.instantMarks)) {
    // marks are on the main picture: they shrink with it
    if (squeeze) { ctx.save(); squeeze(ctx) }
    const spots = skullSpots(doc).map(s => ({ ...s, p: markProgress(s.key, s.on, !!opts.instantMarks), at: markStart(s.key), clip: spotClip(doc, s.key) }))
    // the imported eliminated effect (frost, fire, glitch…) under the skulls
    if (doc.elimFx) drawElimFx(ctx as CanvasRenderingContext2D, doc, assets, spots, !!opts.instantMarks, opts.frames)
    if (doc.elimFx?.skull !== false) for (const s of spots) if (s.p > 0) drawSkull(ctx, s.box, s.p)
    if (squeeze) ctx.restore()
  }
}

/**
 * Warm-up: the first frame of a break coming in, or of the eliminated effect, would otherwise build the
 * ad blocks' bitmaps / compile the keyer then and there (a dropped frame on a slower laptop). A while
 * after the doc last changed, when the browser is idle, the ads-on picture is drawn once off screen (in
 * the export mode, which leaves every timing alone) and the effect is readied. Exports never do this.
 */
let warmSig: unknown[] = []
let warmTimer: ReturnType<typeof setTimeout> | undefined
/** run `f` in a roomy idle moment (a video playing leaves short ones: wait for a longer gap, a few tries, then go) */
const idle = (f: () => void, tries = 0) => {
  if (typeof requestIdleCallback !== 'function') { setTimeout(f, 50); return }
  requestIdleCallback(d => (d.timeRemaining() >= 10 || tries >= 30 ? f() : idle(f, tries + 1)))
}
function warmAhead(doc: Doc, bg: CanvasImageSource | null, assets: Record<string, Asset>) {
  const ads = adBreakOf(doc), fx = doc.elimFx
  const breakDue = !!ads && !ads.on
  const sig = [breakDue ? doc.layers : null, breakDue ? ads!.current : null, breakDue ? bg : null, fx?.assetId, fx?.key, fx?.sound, fx ? assets[fx.assetId] : null, doc.width, doc.height]
  if (sig.length === warmSig.length && sig.every((v, i) => v === warmSig[i])) return
  warmSig = sig
  clearTimeout(warmTimer)
  warmTimer = setTimeout(() => idle(() => {
    if (breakDue) {
      const c = document.createElement('canvas')
      c.width = doc.width; c.height = doc.height
      const x = c.getContext('2d')
      if (x) drawScene(x, { ...doc, ads: { ...ads!, on: true } }, bg, assets, { instantMarks: true, placeholders: true })
      c.width = c.height = 0
    }
    if (fx) warmElimFx(fx, assets[fx.assetId])
  }), 600)
}
