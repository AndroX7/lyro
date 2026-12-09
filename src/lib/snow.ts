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

export function drawSnow(ctx: CanvasRenderingContext2D, W: number, H: number, s: Snow, clock: number) {
  const n = flakeCount(s, W, H)
  if (!n) return
  const unit = H / 1080
  const margin = 40 * unit * s.size
  const fall = H + margin * 2
  const loop = clock / SNOW_LOOP
  const softImg = softFlake(), crystalImg = crystalFlake()
  ctx.save()
  const a0 = ctx.globalAlpha
  for (let i = 0; i < n; i++) {
    // depth: far flakes are small, dim and slow; near ones big, bright and faster (parallax)
    const d = hash(i * 1.37)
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
