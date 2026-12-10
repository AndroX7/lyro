import { BLOOD_DROP, BLOOD_NECK, BLOOD_RUN, BLOOD_SPLAT, bloodSprite, type Sprite3d } from './gl3d'

/**
 * Blood shared by the text and picture effects and the claw marks. With WebGL it is real 3D liquid
 * (see gl3d.ts): sprites rendered once per colour at a fixed size and scaled here, so drawing a
 * frame is a few drawImage calls. Without WebGL it falls back to the 2D-shaded version below:
 * a shadow cast down-right, a body shaded as if lit from the top-left and a white glint, using only
 * gradients and plain fills.
 */

/** draw a sprite so that its shape (without the shadow room) covers x, y, w, h */
export function drawSprite(ctx: Ctx, s: Sprite3d, x: number, y: number, w: number, h: number) {
  const kx = w / s.w, ky = h / s.h
  ctx.drawImage(s.canvas, x - s.pad * kx, y - s.pad * ky, s.canvas.width * kx, s.canvas.height * ky)
}

const DROP_PX = 64

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16) || 0
  return [n >> 16 & 255, n >> 8 & 255, n & 255]
}
export function mixHex(a: string, b: string, k: number) {
  const x = rgb(a), y = rgb(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')
}

export interface Tones { base: string; lit: string; dark: string; deep: string }
const toneCache = new Map<string, Tones>()
/** the shades of one blood colour, from the lit side to the rim */
export function tones(color: string): Tones {
  let t = toneCache.get(color)
  if (!t) {
    t = { base: color, lit: mixHex(color, '#ffffff', 0.28), dark: mixHex(color, '#000000', 0.45), deep: mixHex(color, '#000000', 0.75) }
    if (toneCache.size > 64) toneCache.clear()
    toneCache.set(color, t)
  }
  return t
}

export const SHADOW = 'rgba(0,0,0,.38)'

/** A glossy drop: a small sphere, stretched to `stretch` × its width when falling. */
export function drop3d(ctx: Ctx, x: number, y: number, r: number, color: string, stretch = 1) {
  if (r <= 0.2) return
  const st = Math.round(stretch * 4) / 4
  const spr = bloodSprite(BLOOD_DROP, DROP_PX, DROP_PX * st, color)
  if (spr) return drawSprite(ctx, spr, x - r, y - r * stretch, r * 2, r * 2 * stretch)
  const t = tones(color), ry = r * stretch
  ctx.fillStyle = SHADOW
  ctx.beginPath()
  ctx.ellipse(x + r * 0.22, y + ry * 0.3, r, ry, 0, 0, Math.PI * 2)
  ctx.fill()
  const g = ctx.createRadialGradient(x - r * 0.35, y - ry * 0.4, r * 0.08, x, y, Math.max(r, ry) * 1.05)
  g.addColorStop(0, t.lit)
  g.addColorStop(0.5, t.base)
  g.addColorStop(1, t.deep)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.ellipse(x, y, r, ry, 0, 0, Math.PI * 2)
  ctx.fill()
  // glint, and a faint light bouncing back in at the bottom right
  const a = ctx.globalAlpha
  ctx.globalAlpha = a * 0.85
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.ellipse(x - r * 0.36, y - ry * 0.42, r * 0.24, r * 0.15, -0.6, 0, Math.PI * 2)
  ctx.fill()
  if (r > 3) {
    ctx.globalAlpha = a * 0.35
    ctx.strokeStyle = t.lit
    ctx.lineWidth = Math.max(0.6, r * 0.12)
    ctx.beginPath()
    ctx.ellipse(x, y, r * 0.72, ry * 0.72, 0, 0.15 * Math.PI, 0.55 * Math.PI)
    ctx.stroke()
  }
  ctx.globalAlpha = a
}

/**
 * A run of blood from an edge: `wd` wide at the top (x, y0), `len` long, narrowing to the tip.
 * Shaded across its width like a wet cylinder.
 */
export function drip3d(ctx: Ctx, x: number, y0: number, wd: number, len: number, color: string) {
  if (len <= 0.5) return
  const neck = bloodSprite(BLOOD_NECK, 64, 64, color), run = bloodSprite(BLOOD_RUN, 32, 32, color)
  if (neck && run) {
    // the neck where it leaves the edge, then a round run down to the tip (the drop covers the tip)
    const nh = Math.min(len + wd * 0.3, wd * 2.2), top = y0 - wd * 0.3
    if (top + nh < y0 + len) drawSprite(ctx, run, x - wd * 0.33, top + nh * 0.85, wd * 0.66, y0 + len - top - nh * 0.85)
    drawSprite(ctx, neck, x - wd * 0.65, top, wd * 1.3, nh)
    return
  }
  const t = tones(color)
  const trace = (dx: number, dy: number) => {
    ctx.beginPath()
    ctx.moveTo(x + dx - wd * 0.6, y0 + dy)
    ctx.quadraticCurveTo(x + dx - wd * 0.25, y0 + dy + len * 0.5, x + dx - wd * 0.28, y0 + dy + len)
    ctx.lineTo(x + dx + wd * 0.28, y0 + dy + len)
    ctx.quadraticCurveTo(x + dx + wd * 0.25, y0 + dy + len * 0.5, x + dx + wd * 0.6, y0 + dy)
  }
  ctx.fillStyle = SHADOW
  trace(wd * 0.25, wd * 0.2)
  ctx.fill()
  const g = ctx.createLinearGradient(x - wd * 0.6, 0, x + wd * 0.6, 0)
  g.addColorStop(0, t.deep)
  g.addColorStop(0.28, t.lit)
  g.addColorStop(0.55, t.base)
  g.addColorStop(0.85, t.dark)
  g.addColorStop(1, t.deep)
  ctx.fillStyle = g
  trace(0, 0)
  ctx.fill()
  if (len > wd) {
    const a = ctx.globalAlpha
    ctx.globalAlpha = a * 0.5
    ctx.strokeStyle = '#ffffff'
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(0.6, wd * 0.1)
    ctx.beginPath()
    ctx.moveTo(x - wd * 0.24, y0 + Math.min(len * 0.12, wd))
    ctx.quadraticCurveTo(x - wd * 0.13, y0 + len * 0.45, x - wd * 0.12, y0 + len * 0.8)
    ctx.stroke()
    ctx.globalAlpha = a
  }
}

let scratch: HTMLCanvasElement | null = null

/**
 * A splat: an uneven pool with a domed, wet edge, pointed streaks flung out of it and a few drops
 * around. `rnd(i)` gives stable 0..1 values so the same splat looks the same every frame. Drawn
 * opaque on a scratch canvas and copied in once, so fading it out does not show the layers through
 * each other.
 */
export function splat3d(ctx: Ctx, x: number, y: number, r: number, color: string, rnd: (i: number) => number) {
  if (r <= 0.5) return
  // eight shapes per colour, picked by the splat's own random value
  const spr = bloodSprite(BLOOD_SPLAT, 192, 192, color, Math.floor(rnd(99) * 8))
  if (spr) return drawSprite(ctx, spr, x - r * 3.75, y - r * 3.75, r * 7.5, r * 7.5)
  const t = tones(color)
  const S = Math.ceil(r * 7.5), c = S / 2
  scratch ??= document.createElement('canvas')
  if (scratch.width < S || scratch.height < S) { scratch.width = Math.max(scratch.width, S); scratch.height = Math.max(scratch.height, S) }
  const o = scratch.getContext('2d')!
  o.setTransform(1, 0, 0, 1, 0, 0)
  o.clearRect(0, 0, S, S)
  o.globalAlpha = 1
  o.lineJoin = 'round'

  // the pool's outline: wobbly, with a few bulges
  const N = 16
  const rim = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * Math.PI * 2
    const rr = r * (0.82 + 0.3 * rnd(i * 1.3)) * (rnd(i * 7.1) > 0.78 ? 1.28 : 1)
    return [c + Math.cos(a) * rr, c + Math.sin(a) * rr] as const
  })
  const streaks = Array.from({ length: 4 }, (_, j) => {
    const a = rnd(j * 5.7 + 40) * Math.PI * 2, far = r * (1.7 + rnd(j + 41) * 1.4), w = r * (0.16 + 0.12 * rnd(j * 2.2 + 42))
    return { a, far, w }
  })
  const sats = Array.from({ length: 7 }, (_, j) => {
    const a = rnd(j * 1.9) * Math.PI * 2, dist = r * (1.4 + 1.6 * rnd(j * 2.3))
    return { x: c + Math.cos(a) * dist, y: c + Math.sin(a) * dist, r: r * (0.07 + 0.16 * rnd(j * 3.1)) }
  })
  const shape = (dx: number, dy: number) => {
    o.beginPath()
    const mid = (i: number) => [(rim[i][0] + rim[(i + 1) % N][0]) / 2 + dx, (rim[i][1] + rim[(i + 1) % N][1]) / 2 + dy]
    const [mx, my] = mid(N - 1)
    o.moveTo(mx, my)
    for (let i = 0; i < N; i++) { const [nx, ny] = mid(i); o.quadraticCurveTo(rim[i][0] + dx, rim[i][1] + dy, nx, ny) }
    o.closePath()
    // streaks: wedges from inside the pool out to a point, each ending in a bead
    for (const s of streaks) {
      const ca = Math.cos(s.a), sa = Math.sin(s.a), px = -sa, py = ca
      const bx = c + dx + ca * r * 0.6, by = c + dy + sa * r * 0.6
      const ex = c + dx + ca * s.far, ey = c + dy + sa * s.far
      o.moveTo(bx + px * s.w, by + py * s.w)
      o.lineTo(ex, ey)
      o.lineTo(bx - px * s.w, by - py * s.w)
      o.closePath()
      o.moveTo(ex + s.w * 0.55, ey)
      o.arc(ex, ey, s.w * 0.55, 0, Math.PI * 2)
    }
  }
  // shadow, dark edge, then the pool lit from the top-left: flat in the middle, rounding off at the rim
  o.fillStyle = 'rgba(0,0,0,.45)'
  shape(r * 0.12, r * 0.16)
  o.fill()
  o.fillStyle = t.deep
  shape(0, 0)
  o.fill()
  const g = o.createRadialGradient(c - r * 0.2, c - r * 0.25, r * 0.1, c, c, r * 1.25)
  g.addColorStop(0, t.lit)
  g.addColorStop(0.35, t.base)
  g.addColorStop(0.75, t.base)
  g.addColorStop(1, t.dark)
  o.save()
  o.translate(-r * 0.04, -r * 0.05)
  o.fillStyle = g
  shape(0, 0)
  o.fill()
  o.restore()
  // the wet rim catching the light (top-left), and a glint
  o.save()
  shape(0, 0)
  o.clip()
  o.globalAlpha = 0.55
  o.strokeStyle = '#ffffff'
  o.lineCap = 'round'
  o.lineWidth = Math.max(0.8, r * 0.09)
  o.beginPath()
  o.arc(c, c, r * 0.72, Math.PI * 1.05, Math.PI * 1.42)
  o.stroke()
  o.globalAlpha = 0.85
  o.fillStyle = '#ffffff'
  o.beginPath()
  o.ellipse(c - r * 0.3, c - r * 0.36, r * 0.16, r * 0.09, -0.6, 0, Math.PI * 2)
  o.fill()
  o.restore()
  for (const s of sats) drop3d(o, s.x, s.y, s.r, color)
  ctx.drawImage(scratch, 0, 0, S, S, x - c, y - c, S, S)
}
