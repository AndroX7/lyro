import type { Doc, Snow } from '../types'

/**
 * Falling snow over the whole overlay (any background: image, GIF or video).
 *
 * Built like the text effects: flakes are two tiny pre-rendered bitmaps, and every flake's position
 * is a pure function of the clock (no simulation), so the editor, exports and OBS match frame for
 * frame. The whole snowfall repeats exactly every SNOW_LOOP seconds: each flake falls a whole number
 * of times per loop and its sway / wind drift follow its fall, so GIF and MP4 loops are seamless.
 */

export const SNOW_LOOP = 8
export const DEFAULT_SNOW: Snow = { amount: 0.5, size: 1, speed: 1, wind: 0.15, front: true }

export const hasSnow = (doc: Doc) => !!doc.snow && doc.snow.amount > 0

const num = (v: unknown, d: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d

export function normalizeSnow(raw: unknown): Snow | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const d = DEFAULT_SNOW
  return {
    amount: num(r.amount, d.amount, 0, 1), size: num(r.size, d.size, 0.3, 3),
    speed: num(r.speed, d.speed, 0.2, 3), wind: num(r.wind, d.wind, -1, 1),
    front: typeof r.front === 'boolean' ? r.front : d.front,
  }
}

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }

/* ---------- flake bitmaps (made once) ---------- */

let soft: HTMLCanvasElement | null = null
let crystal: HTMLCanvasElement | null = null

function softFlake() {
  if (soft) return soft
  soft = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
  const x = soft.getContext('2d')!
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.35, 'rgba(255,255,255,.85)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g
  x.fillRect(0, 0, 64, 64)
  return soft
}

/** a six-armed crystal for the biggest, closest flakes */
function crystalFlake() {
  if (crystal) return crystal
  crystal = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
  const x = crystal.getContext('2d')!
  x.translate(32, 32)
  x.strokeStyle = '#ffffff'
  x.lineCap = 'round'
  x.shadowColor = 'rgba(255,255,255,.9)'
  x.shadowBlur = 6
  x.lineWidth = 3
  for (let i = 0; i < 6; i++) {
    x.rotate(Math.PI / 3)
    x.beginPath()
    x.moveTo(0, 0); x.lineTo(0, -24)
    x.moveTo(0, -14); x.lineTo(-7, -20)
    x.moveTo(0, -14); x.lineTo(7, -20)
    x.stroke()
  }
  x.beginPath(); x.arc(0, 0, 4, 0, Math.PI * 2); x.fillStyle = '#ffffff'; x.fill()
  return crystal
}

/** How many flakes: scaled with the canvas area so a 4K overlay looks as dense as a 1080p one, capped. */
export const flakeCount = (s: Snow, W: number, H: number) =>
  Math.min(900, Math.round(s.amount * 380 * Math.sqrt((W * H) / (1920 * 1080))))

/** depth (0 far … 1 near) above which a flake is drawn on its own; the rest live in scrolling tiles */
const NEAR = 0.86

/* ---------- far and mid flakes: tiles scrolled as a pattern ---------- */

interface Band { lo: number; hi: number; seed: number; tileH: number }
/** far and mid flakes; different tile sizes so their repeats never line up */
const BANDS: Band[] = [{ lo: 0, hi: 0.5, seed: 11, tileH: 0.61 }, { lo: 0.5, hi: NEAR, seed: 23, tileH: 0.83 }]

const tiles = new Map<string, HTMLCanvasElement>()

/** a seamless tile of the band's flakes (drawn wrapped at the edges), made once per look */
function bandTile(b: Band, s: Snow, W: number, H: number, n: number, unit: number) {
  const T = Math.max(64, Math.round(H * b.tileH))
  const key = `${b.seed}|${T}|${n}|${s.size}|${W}x${H}`
  let c = tiles.get(key)
  if (c) return { c, T }
  if (tiles.size > 12) tiles.clear()
  c = Object.assign(document.createElement('canvas'), { width: T, height: T })
  const x = c.getContext('2d')!
  const img = softFlake()
  // the band's share of all flakes, spread over one tile's area
  const count = Math.round(n * (b.hi - b.lo) * (T * T) / (W * H))
  for (let i = 0; i < count; i++) {
    const d = b.lo + (b.hi - b.lo) * hash(i * 1.37 + b.seed)
    const r = (2 + 7.5 * d ** 1.6) * s.size * unit
    const px = hash(i * 3.31 + b.seed) * T, py = hash(i * 2.71 + b.seed) * T
    x.globalAlpha = 0.35 + 0.6 * d
    for (const ox of [-T, 0, T]) for (const oy of [-T, 0, T]) {
      const fx = px + ox, fy = py + oy
      if (fx < -r * 2 || fy < -r * 2 || fx > T + r * 2 || fy > T + r * 2) continue
      x.drawImage(img, fx - r, fy - r, r * 2, r * 2)
    }
  }
  tiles.set(key, c)
  return { c, T }
}

const patterns = new WeakMap<CanvasRenderingContext2D, Map<HTMLCanvasElement, CanvasPattern>>()
function patternFor(ctx: CanvasRenderingContext2D, tile: HTMLCanvasElement) {
  let m = patterns.get(ctx)
  if (!m) { m = new Map(); patterns.set(ctx, m) }
  let p = m.get(tile)
  if (!p) {
    if (m.size > 12) m.clear()
    p = ctx.createPattern(tile, 'repeat')!
    m.set(tile, p)
  }
  return p
}

/**
 * Draw the snowfall. Cost: two pattern fills for the many small far / mid flakes, plus one bitmap
 * per near flake (about 1 in 7). Measured at 2560×1440: from ~250 bitmap draws per frame to ~40.
 */
export function drawSnow(ctx: CanvasRenderingContext2D, W: number, H: number, s: Snow, clock: number) {
  const n = flakeCount(s, W, H)
  if (!n) return
  const unit = H / 1080
  const margin = 40 * unit * s.size
  const fall = H + margin * 2
  const loop = clock / SNOW_LOOP
  const slant = s.wind * 0.6
  ctx.save()
  const a0 = ctx.globalAlpha
  for (const b of BANDS) {
    const { c, T } = bandTile(b, s, W, H, n, unit)
    // whole tiles per loop keep it periodic; the speed matches what single flakes of that depth would do
    const falls = Math.max(1, Math.round(s.speed * (0.8 + 2.2 * (b.lo + b.hi) / 2)))
    const tilesPerLoop = Math.max(1, Math.round(falls * fall / T))
    const off = (loop * tilesPerLoop % 1) * T
    // scroll down the slanted axis: a skewed pattern moves diagonally, and still repeats exactly
    const pat = patternFor(ctx, c)
    pat.setTransform(new DOMMatrix([1, 0, slant, 1, slant * off, off]))
    ctx.globalAlpha = a0
    ctx.fillStyle = pat
    ctx.fillRect(0, 0, W, H)
  }
  const softImg = softFlake(), crystalImg = crystalFlake()
  for (let i = 0; i < n; i++) {
    // depth: far flakes are small, dim and slow; near ones big, bright and faster (parallax)
    const d = hash(i * 1.37)
    if (d < NEAR) continue
    const r = (2 + 7.5 * d ** 1.6) * s.size * unit
    // whole falls per loop keep the snowfall periodic; `speed` picks how many
    const falls = Math.max(1, Math.round(s.speed * (0.8 + 2.2 * d)))
    const phase = (loop * falls + hash(i * 2.71)) % 1
    const y = -margin + phase * fall
    const sway = Math.sin(Math.PI * 2 * (phase * (1 + Math.floor(hash(i * 4.13) * 3)) + hash(i * 5.9))) * (6 + 18 * d) * unit
    // wind drifts the flake in step with its fall, so the drift also resets when it wraps (off screen)
    let x = hash(i * 3.31) * (W + margin * 2) + sway + s.wind * phase * fall * 0.6
    x = ((x % (W + margin * 2)) + W + margin * 2) % (W + margin * 2) - margin
    ctx.globalAlpha = a0 * (0.35 + 0.6 * d)
    const big = d > 0.9 && r > 5 * unit
    const k = big ? r * 2.6 : r * 2
    ctx.drawImage(big ? crystalImg : softImg, x - k / 2, y - k / 2, k, k)
  }
  ctx.restore()
}
