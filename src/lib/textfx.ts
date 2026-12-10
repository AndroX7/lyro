import type { Doc, Layer, TextFx, TextLayer } from '../types'
import { drawGore, goreJolt } from './fxart'

/**
 * Looping text effects (glow pulse, fire, blood drips, lightning, glitch…), drawn on top of the
 * cached text bitmaps by the shared renderer, so the editor, exports and OBS look the same.
 *
 * Performance rules every effect follows:
 *  - the letters are never re-rasterised per frame: they come from cached bitmaps ("sprites")
 *  - no shadowBlur / ctx.filter per frame: glows and particles are small pre-rendered sprites,
 *    bloom is a downscaled copy drawn back up
 *  - everything is a pure function of the clock (no simulation state), so exports are exact and
 *    any frame can be drawn on its own
 *  - per-text analysis (where the letter edges are) is done once per text change, on a downscaled copy
 */

export interface Sprite { key: string; canvas: HTMLCanvasElement; ox: number; oy: number }

export interface FxInfo { fx: TextFx; label: string; group: string; hint: string; color?: string }

export const TEXT_FX: FxInfo[] = [
  { fx: 'none', label: 'None', group: '', hint: '' },
  { fx: 'pulse', label: 'Pulse', group: 'Glow', hint: 'The glow swells up, then fades out.' },
  { fx: 'flicker', label: 'Neon flicker', group: 'Glow', hint: 'Stutters off and on like a neon sign.' },
  { fx: 'shine', label: 'Diamond shine', group: 'Shine', hint: 'A glint sweeps across the letters and sparkles twinkle on them.' },
  { fx: 'glitter', label: 'Glitter', group: 'Shine', hint: 'Dozens of tiny glints twinkling all over the letters.', color: '#ffd84a' },
  { fx: 'fire', label: 'Fire', group: 'Elements', hint: 'Flames rise from the letters, which glow with heat.', color: '#ff6a00' },
  { fx: 'blood', label: 'Blood drip', group: 'Elements', hint: 'Blood runs down from the letters and drips off.', color: '#b0001a' },
  { fx: 'gore', label: 'Blood drip 2', group: 'Elements', hint: 'Blood splashes onto the letters with a jolt, then runs down and drips off.', color: '#a8000f' },
  { fx: 'electric', label: 'Electric', group: 'Elements', hint: 'Lightning crackles around the letters.', color: '#5ad7ff' },
  { fx: 'rainbow', label: 'Rainbow', group: 'Colour', hint: 'A rainbow flows through the letters.' },
  { fx: 'flow', label: 'Colour flow', group: 'Colour', hint: 'Your colour and the effect colour flow through the letters.', color: '#ff3df0' },
  { fx: 'hologram', label: 'Hologram', group: 'Colour', hint: 'Sci-fi projection: tinted, scanlines, jitter.', color: '#3df5ff' },
  { fx: 'chase', label: 'Neon chase', group: 'Colour', hint: 'Light runs around the outline of the letters.', color: '#ff2bd6' },
  { fx: 'wave', label: 'Wave', group: 'Motion', hint: 'The text ripples like a flag.' },
  { fx: 'shake', label: 'Shake', group: 'Motion', hint: 'A nervous tremble (horror, hype, alerts).' },
  { fx: 'heartbeat', label: 'Heartbeat', group: 'Motion', hint: 'Beats twice, glow included, then rests.' },
  { fx: 'glitch', label: 'Glitch', group: 'Motion', hint: 'Digital glitches: colour split and sliced letters.' },
]

export const TEXT_FX_IDS = TEXT_FX.map(x => x.fx)
export const fxInfo = (fx: TextFx) => TEXT_FX.find(x => x.fx === fx) ?? TEXT_FX[0]

/** pulse and flicker animate the glow itself, so they need it on */
export const fxNeedsGlow = (fx: TextFx) => fx === 'pulse' || fx === 'flicker'

export const hasFx = (l: Layer): l is TextLayer =>
  // `!!l.fx`: layers from older saves / live scenes may not have the field
  l.kind === 'text' && l.visible && !!l.fx && l.fx !== 'none' && (!fxNeedsGlow(l.fx) || (l.glow && l.glowB > 0))

export const docHasFx = (doc: Doc) => doc.layers.some(hasFx)

/** One full cycle of the slowest effect, so exports show it at least once (0 if none). */
export const fxLength = (doc: Doc) => doc.layers.reduce((m, l) => (hasFx(l) ? Math.max(m, l.fxSpeed) : m), 0)

/* ---------- small helpers ---------- */

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const seedOf = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0) % 1000 }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const TAU = Math.PI * 2

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16) || 0
  return [n >> 16 & 255, n >> 8 & 255, n & 255]
}
function mix(a: string, b: string, k: number) {
  const x = rgb(a), y = rgb(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')
}

const newCanvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: Math.max(1, w), height: Math.max(1, h) })

/* ---------- per-text analysis: where the letters' edges are (cached per bitmap) ---------- */

interface P { x: number; y: number }
interface Spots { top: P[]; bottom: P[]; edge: P[]; inside: P[] }
const spotCache = new WeakMap<HTMLCanvasElement, { key: string; spots: Spots }>()
let probe: HTMLCanvasElement | null = null

/** keep at most `max` evenly spread items */
const thin = <T,>(a: T[], max: number) => (a.length <= max ? a : a.filter((_, i) => i % Math.ceil(a.length / max) === 0))

/**
 * `paint` draws the plain letters in overlay coordinates; `origin` is where the bitmap's top-left sits.
 * The letters are drawn again, small, straight into a CPU canvas and read there: reading the cached
 * bitmap itself would pull it back from the GPU (measured ~6 ms per text change, now well under 1 ms).
 */
function spotsOf(s: Sprite, size: number, paint?: (c: CanvasRenderingContext2D) => void, origin?: { x: number; y: number }): Spots {
  const hit = spotCache.get(s.canvas)
  if (hit?.key === s.key) return hit.spots
  const spots: Spots = { top: [], bottom: [], edge: [], inside: [] }
  try {
    // read a downscaled copy: one cell ≈ 1/36 of the font size is plenty to place particles
    const step = Math.max(2, Math.round(size / 36))
    const w = Math.ceil(s.canvas.width / step), h = Math.ceil(s.canvas.height / step)
    probe ??= newCanvas(1, 1)
    probe.width = w
    probe.height = h
    const pctx = probe.getContext('2d', { willReadFrequently: true })!
    if (paint && origin) {
      pctx.setTransform(1 / step, 0, 0, 1 / step, -origin.x / step, -origin.y / step)
      paint(pctx)
      pctx.setTransform(1, 0, 0, 1, 0, 0)
    } else pctx.drawImage(s.canvas, 0, 0, w, h)
    const d = pctx.getImageData(0, 0, w, h).data
    const a = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[(y * w + x) * 4 + 3])
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (a(x, y) < 160) continue
      const p = { x: (x + 0.5) * step, y: (y + 0.5) * step }
      const up = a(x, y - 1) < 60, down = a(x, y + 1) < 60
      if (up) spots.top.push(p)
      if (down) spots.bottom.push({ x: p.x, y: (y + 1) * step })
      if (up || down || a(x - 1, y) < 60 || a(x + 1, y) < 60) spots.edge.push(p)
      else spots.inside.push(p)
    }
  } catch { /* unreadable: effects that need spots just skip their particles */ }
  spots.bottom.sort((p, q) => p.x - q.x)
  const out = { top: thin(spots.top, 500), bottom: thin(spots.bottom, 500), edge: thin(spots.edge, 600), inside: thin(spots.inside, 600) }
  spotCache.set(s.canvas, { key: s.key, spots: out })
  return out
}

/* ---------- cached helper bitmaps ---------- */

/** the text bitmap recoloured to one flat colour (glitch colour split) */
const tintCache = new WeakMap<HTMLCanvasElement, Map<string, { key: string; canvas: HTMLCanvasElement }>>()
function tinted(s: Sprite, color: string) {
  let m = tintCache.get(s.canvas)
  if (!m) { m = new Map(); tintCache.set(s.canvas, m) }
  const hit = m.get(color)
  if (hit?.key === s.key) return hit.canvas
  const c = hit?.canvas ?? newCanvas(1, 1)
  c.width = s.canvas.width
  c.height = s.canvas.height
  const x = c.getContext('2d')!
  x.drawImage(s.canvas, 0, 0)
  x.globalCompositeOperation = 'source-in'
  x.fillStyle = color
  x.fillRect(0, 0, c.width, c.height)
  m.set(color, { key: s.key, canvas: c })
  return c
}

/** soft round particle (fire), one per colour */
const embers = new Map<string, HTMLCanvasElement>()
export function ember(color: string) {
  let c = embers.get(color)
  if (c) return c
  if (embers.size > 48) embers.clear() // tiny bitmaps, but the colour picker can make many
  c = newCanvas(32, 32)
  const x = c.getContext('2d')!
  const [r, g, b] = rgb(color)
  const grad = x.createRadialGradient(16, 16, 0, 16, 16, 16)
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`)
  grad.addColorStop(0.45, `rgba(${r},${g},${b},.55)`)
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`)
  x.fillStyle = grad
  x.fillRect(0, 0, 32, 32)
  embers.set(color, c)
  return c
}

/** four-pointed star glint with its halo, one per colour (the blur is paid once, here) */
const glints = new Map<string, HTMLCanvasElement>()
function glintSprite(color: string) {
  let c = glints.get(color)
  if (c) return c
  if (glints.size > 24) glints.clear()
  c = newCanvas(64, 64)
  const x = c.getContext('2d')!
  x.translate(32, 32)
  x.shadowColor = color
  x.shadowBlur = 12
  x.fillStyle = '#ffffff'
  const r = 22, k = r * 0.16
  x.beginPath()
  x.moveTo(0, -r); x.quadraticCurveTo(k, -k, r, 0); x.quadraticCurveTo(k, k, 0, r)
  x.quadraticCurveTo(-k, k, -r, 0); x.quadraticCurveTo(-k, -k, 0, -r)
  x.fill()
  x.beginPath(); x.arc(0, 0, r * 0.2, 0, TAU); x.fill()
  glints.set(color, c)
  return c
}
export const drawGlint = (ctx: CanvasRenderingContext2D, color: string, x: number, y: number, r: number) => {
  if (r < 0.6) return
  const s = (64 / 22) * r
  ctx.drawImage(glintSprite(color), x - s / 2, y - s / 2, s, s)
}

/* ---------- compositing helpers ---------- */

/**
 * Scratch canvas per text bitmap: one shared canvas reused by several layers in the same frame makes
 * the GPU wait for each use to finish before the next overwrite (measured: 15 effects went 1.3 → 3.5 ms).
 */
const maskCanvases = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>()
/** paint something (gradient…) clipped to the letters, then draw it onto ctx */
function masked(ctx: CanvasRenderingContext2D, s: Sprite, x: number, y: number, paint: (m: CanvasRenderingContext2D, w: number, h: number) => void, alpha = 1) {
  const { width: w, height: h } = s.canvas
  let maskCanvas = maskCanvases.get(s.canvas)
  if (!maskCanvas) { maskCanvas = newCanvas(w, h); maskCanvases.set(s.canvas, maskCanvas) }
  if (maskCanvas.width !== w) maskCanvas.width = w
  if (maskCanvas.height !== h) maskCanvas.height = h
  const m = maskCanvas.getContext('2d')!
  m.setTransform(1, 0, 0, 1, 0, 0)
  m.globalAlpha = 1
  m.globalCompositeOperation = 'copy'
  m.drawImage(s.canvas, 0, 0)
  m.globalCompositeOperation = 'source-in'
  paint(m, w, h)
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.drawImage(maskCanvas, x, y)
  ctx.restore()
  return maskCanvas
}

/** like `masked`, but for decorations that never change while the text stays the same: painted once, then copied */
const staticCache = new WeakMap<HTMLCanvasElement, Map<string, { key: string; canvas: HTMLCanvasElement }>>()
function staticMasked(s: Sprite, kind: string, variant: string, paint: (m: CanvasRenderingContext2D, w: number, h: number) => void) {
  let m = staticCache.get(s.canvas)
  if (!m) { m = new Map(); staticCache.set(s.canvas, m) }
  // one slot per kind, repainted when the text or the colour changes: dragging the colour picker
  // must not pile up a text-sized bitmap per colour
  const key = s.key + '|' + variant
  const hit = m.get(kind)
  if (hit?.key === key) return hit.canvas
  const c = hit?.canvas ?? newCanvas(1, 1)
  c.width = s.canvas.width
  c.height = s.canvas.height
  const x = c.getContext('2d')!
  x.drawImage(s.canvas, 0, 0)
  x.globalCompositeOperation = 'source-in'
  paint(x, c.width, c.height)
  m.set(kind, { key, canvas: c })
  return c
}

/**
 * Cheap bloom: the source added on top twice, slightly enlarged. No extra canvas on purpose: a small
 * scratch canvas would live on the CPU and force a GPU readback every frame (measured: ~1.9 ms).
 */
function bloom(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, x: number, y: number, alpha: number) {
  const { width: w, height: h } = src
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (const k of [1.04, 1.1]) {
    ctx.globalAlpha = alpha * 0.32
    ctx.drawImage(src, x - w * (k - 1) / 2, y - h * (k - 1) / 2, w * k, h * k)
  }
  ctx.restore()
}

/** jagged lightning path from a to b (midpoint displacement, seeded) */
function bolt(a: P, b: P, seed: number, levels = 4) {
  let pts = [a, b]
  let disp = Math.hypot(b.x - a.x, b.y - a.y) * 0.28
  for (let l = 0; l < levels; l++) {
    const next: P[] = [pts[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1]
      const nx = -(q.y - p.y), ny = q.x - p.x, len = Math.hypot(nx, ny) || 1
      const off = (hash(seed + l * 31 + i * 7.7) - 0.5) * 2 * disp
      next.push({ x: (p.x + q.x) / 2 + nx / len * off, y: (p.y + q.y) / 2 + ny / len * off }, q)
    }
    pts = next
    disp *= 0.55
  }
  return pts
}

/* ---------- the effects ---------- */

export interface FxHooks {
  /** the letters without glow (null when too large to cache: then `plain()` draws them directly) */
  base: Sprite | null
  /** the letters with their glow (null when glow is off or too large to cache) */
  full: Sprite | null
  glowing: boolean
  /** the text box */
  box: { x: number; y: number; w: number; h: number }
  plain(): void
  glow(): void
  /** draw the plain letters into another context, in overlay coordinates (for the edge analysis) */
  plainInto(c: CanvasRenderingContext2D): void
  /** stroke the outline of the letters with a dash pattern (neon chase) */
  dashed(offset: number, dash: number[], color: string, width: number, alpha: number): void
}

export function drawTextFx(ctx: CanvasRenderingContext2D, l: TextLayer, clock: number, h: FxHooks) {
  const { base, full, box } = h
  const size = l.size
  const seed = seedOf(l.id)
  const speed = Math.max(0.1, l.fxSpeed)
  const pos = clock / speed + seed / 1000 // layers with the same effect do not beat in lockstep
  const cycle = Math.floor(pos), p = pos - cycle
  const bx = base ? box.x + base.ox : box.x, by = base ? box.y + base.oy : box.y
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2
  const color = l.fxC
  const edges = (sp: Sprite) => spotsOf(sp, size, h.plainInto, { x: box.x + sp.ox, y: box.y + sp.oy })

  /** the letters, then the glowing version on top at `glowA` */
  const text = (textA = 1, glowA = 1, dx = 0, dy = 0) => {
    ctx.save()
    ctx.globalAlpha *= textA
    ctx.translate(dx, dy)
    // the glowing bitmap already holds the letters: at full glow it is the only draw needed
    if (h.glowing && full && glowA >= 0.99) { ctx.drawImage(full.canvas, box.x + full.ox, box.y + full.oy); ctx.restore(); return }
    if (base) ctx.drawImage(base.canvas, bx, by)
    else h.plain()
    if (h.glowing && glowA > 0.01) {
      ctx.globalAlpha *= glowA
      if (full) ctx.drawImage(full.canvas, box.x + full.ox, box.y + full.oy)
      else h.glow()
    }
    ctx.restore()
  }

  switch (l.fx) {
    case 'pulse': {
      text(1, Math.sin(Math.PI * p) ** 2)
      return
    }
    case 'flicker': {
      // 16 steps per cycle: mostly lit, a few drop-outs and half-lit stutters, different every cycle
      const r = hash(Math.floor(p * 16) + cycle * 16 + seed)
      const g = r < 0.18 ? 0.04 : r < 0.32 ? 0.45 : 1
      text(0.7 + 0.3 * g, g)
      return
    }
    case 'shine': {
      text()
      if (!base) return
      if (p < 0.5) {
        const sweep = p / 0.5
        const m = masked(ctx, base, bx, by, (m, w, hh) => {
          const band = Math.max(16, size * 0.55)
          const gx = -band * 2 + (w + band * 4) * sweep, gy = hh / 2
          const g = m.createLinearGradient(gx - band, gy + band * 0.45, gx + band, gy - band * 0.45)
          g.addColorStop(0, 'rgba(255,255,255,0)')
          g.addColorStop(0.45, 'rgba(255,255,255,.55)')
          g.addColorStop(0.5, 'rgba(255,255,255,.95)')
          g.addColorStop(0.55, 'rgba(255,255,255,.55)')
          g.addColorStop(1, 'rgba(255,255,255,0)')
          m.fillStyle = g
          m.fillRect(0, 0, w, hh)
        })
        bloom(ctx, m, bx, by, 0.9)
      }
      const spots = edges(base).top
      if (!spots.length) return
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (let i = 0; i < 4; i++) {
        const off = hash(i * 7.3 + seed)
        const local = (p + off) % 1
        if (local > 0.32) continue
        const cyc = cycle + (p + off >= 1 ? 1 : 0)
        const s = spots[Math.floor(hash(i * 13.1 + cyc * 3.7 + seed) * spots.length)]
        drawGlint(ctx, h.glowing ? l.glowC : '#ffffff', bx + s.x, by + s.y, size * 0.4 * Math.sin(Math.PI * local / 0.32))
      }
      ctx.restore()
      return
    }
    case 'glitter': {
      text()
      if (!base) return
      const sp = edges(base)
      const spots = sp.inside.length > 8 ? sp.inside : sp.edge
      if (!spots.length) return
      const n = clamp(Math.round(spots.length / 10), 8, 40)
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (let i = 0; i < n; i++) {
        const off = hash(i * 3.9 + seed)
        const u = p * 2 + off // twinkles twice per cycle
        const local = u - Math.floor(u)
        if (local > 0.28) continue
        const s = spots[Math.floor(hash(i * 13.1 + (Math.floor(u) + cycle * 2) * 3.7 + seed) * spots.length)]
        drawGlint(ctx, color, bx + s.x, by + s.y, size * 0.13 * (0.6 + 0.7 * hash(i * 2.2 + seed)) * Math.sin(Math.PI * local / 0.28))
      }
      ctx.restore()
      return
    }
    case 'fire': {
      // white-hot core → yellow → effect colour → deep red, fading out as the flame rises
      const pal = [mix(color, '#fffbe6', 0.85), mix(color, '#ffd23f', 0.55), color, mix(color, '#8a0a00', 0.55)]
      const spots = base ? edges(base).top : []
      /** flame tongues born on the letter tops: overlapping, upward-stretched soft particles */
      const flames = (n: number, alpha: number, reach: number) => {
        if (!spots.length) return
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        const a0 = ctx.globalAlpha
        for (let i = 0; i < n; i++) {
          const hi = hash(i * 3.17 + seed)
          const life = speed * (0.28 + 0.22 * hi)
          const tt = clock + hi * 37
          const gen = Math.floor(tt / life), age = tt / life - gen
          const s = spots[Math.floor(hash(i * 7.7 + gen * 1.31 + seed) * spots.length)]
          const rise = size * reach * (0.6 + 0.6 * hash(i * 2.1 + gen * 0.7))
          const x = bx + s.x + Math.sin(age * 6 + hi * 20) * size * 0.08 * age
          const y = by + s.y + size * 0.05 - age * rise
          const r = size * (0.15 + 0.13 * hi) * (1 - age * 0.65)
          ctx.globalAlpha = a0 * alpha * (age < 0.1 ? age / 0.1 : (1 - age) ** 1.1)
          ctx.drawImage(ember(pal[age < 0.2 ? 0 : age < 0.45 ? 1 : age < 0.72 ? 2 : 3]), x - r, y - r * 1.5, r * 2, r * 3)
        }
        ctx.restore()
      }
      // capped: every particle is a draw call (they were up to ~290 per layer for big text); slightly bigger ones keep it full
      const n = base ? Math.min(120, Math.max(40, Math.round(base.canvas.width / (size * 0.075)))) : 0
      flames(n, 0.75, 0.9) // behind the letters
      // letters glowing with flickering heat, hottest at the bottom
      text(1, 0.82 + 0.18 * Math.sin(clock * 23 + seed) * Math.sin(clock * 7.3))
      if (base) {
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha *= 0.5
        ctx.drawImage(staticMasked(base, 'heat', color, (m, w, hh) => {
          const g = m.createLinearGradient(0, hh * 0.25, 0, hh * 0.85)
          g.addColorStop(0, 'rgba(0,0,0,0)')
          g.addColorStop(1, pal[1])
          m.fillStyle = g
          m.fillRect(0, 0, w, hh)
        }), bx, by)
        ctx.restore()
      }
      flames(Math.round(n / 4), 0.35, 0.45) // a few licking over the front
      return
    }
    case 'blood': {
      text()
      if (!base) return
      // the letters soak red towards the bottom
      ctx.save()
      ctx.globalAlpha *= 0.75
      ctx.drawImage(staticMasked(base, 'soak', color, (m, w, hh) => {
        const g = m.createLinearGradient(0, hh * 0.3, 0, hh * 0.85)
        g.addColorStop(0, 'rgba(0,0,0,0)')
        g.addColorStop(1, color)
        m.fillStyle = g
        m.fillRect(0, 0, w, hh)
      }), bx, by)
      ctx.restore()
      const spots = edges(base).bottom
      if (!spots.length) return
      const k = clamp(Math.round(base.canvas.width / (size * 0.75)), 3, 14)
      const dark = mix(color, '#000000', 0.35), shine = mix(color, '#ffffff', 0.45)
      ctx.save()
      for (let i = 0; i < k; i++) {
        // spread along the text, jittered
        const at = clamp((i + 0.5 + (hash(i * 4.3 + seed) - 0.5) * 0.7) / k, 0, 0.999)
        const s = spots[Math.floor(at * spots.length)]
        const hi = hash(i * 5.3 + seed)
        const q = (p + hi) % 1
        const maxLen = size * (0.25 + 0.75 * hash(i * 9.1 + seed))
        const wd = size * (0.04 + 0.035 * hi)
        const grow = q < 0.72 ? 1 - (1 - q / 0.72) ** 2 : 1
        const fall = q < 0.72 ? 0 : (q - 0.72) / 0.28
        const len = maxLen * grow
        const x = bx + s.x, y0 = by + s.y - wd * 0.4
        ctx.globalAlpha = 1 - fall * 0.5
        ctx.fillStyle = dark
        ctx.beginPath()
        ctx.moveTo(x - wd * 0.6, y0)
        ctx.quadraticCurveTo(x - wd * 0.25, y0 + len * 0.5, x - wd * 0.28, y0 + len)
        ctx.lineTo(x + wd * 0.28, y0 + len)
        ctx.quadraticCurveTo(x + wd * 0.25, y0 + len * 0.5, x + wd * 0.6, y0)
        ctx.fill()
        // the drop: swelling at the tip, then falling away
        const r = wd * (0.45 + 0.35 * grow) * (1 - fall * 0.3)
        const dy = y0 + len + fall * fall * size * 1.6
        ctx.globalAlpha = 1 - fall
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(x, dy, r, 0, TAU)
        ctx.fill()
        ctx.fillStyle = shine
        ctx.globalAlpha = (1 - fall) * 0.5
        ctx.beginPath()
        ctx.arc(x - r * 0.35, dy - r * 0.35, r * 0.25, 0, TAU)
        ctx.fill()
      }
      ctx.restore()
      return
    }
    case 'gore': {
      // blood drip 2: the letters jolt as a splash hits them; the splash itself stays where it landed
      const j = goreJolt(clock, speed, seed, size)
      text(1, 1, j.dx, j.dy)
      if (!base) return
      const sp = edges(base)
      drawGore(ctx, { mask: base.canvas, mx: bx, my: by, edge: sp.edge, bottom: sp.bottom, key: 't' + base.key, unit: size, color, clock, speed, seed })
      return
    }
    case 'electric': {
      const tick = Math.floor(clock * 14)
      text(1, hash(tick * 1.7 + seed) > 0.3 ? 1 : 0.45)
      if (!base) return
      const spots = edges(base).edge
      if (!spots.length) return
      const bolts = clamp(Math.round(base.canvas.width / (size * 2)), 2, 6)
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      const a0 = ctx.globalAlpha
      for (let b = 0; b < bolts; b++) {
        if (hash(b * 3.3 + tick * 0.71 + seed) < 0.3) continue
        const s = spots[Math.floor(hash(b * 1.9 + tick * 0.37 + seed) * spots.length)]
        const ang = hash(b * 4.1 + tick * 1.13 + seed) * TAU
        const len = size * (0.45 + 0.8 * hash(b * 6.7 + tick * 0.9 + seed))
        const a = { x: bx + s.x, y: by + s.y }
        const pts = bolt(a, { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len }, tick * 13 + b * 101 + seed)
        ctx.beginPath()
        pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)))
        ctx.globalAlpha = a0 * 0.35
        ctx.strokeStyle = color
        ctx.lineWidth = Math.max(2, size * 0.07)
        ctx.stroke()
        ctx.globalAlpha = a0 * 0.95
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = Math.max(1, size * 0.022)
        ctx.stroke()
      }
      ctx.restore()
      return
    }
    case 'rainbow':
    case 'flow': {
      text()
      if (!base) return
      masked(ctx, base, bx, by, (m, w, hh) => {
        const period = Math.max(w, size * 4)
        const x0 = -p * period
        const g = m.createLinearGradient(x0, 0, x0 + period * 2, l.fx === 'flow' ? hh * 0.6 : 0)
        if (l.fx === 'rainbow') for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, `hsl(${i * 60},100%,62%)`)
        else [l.c1, color, l.c1, color, l.c1].forEach((c, i) => g.addColorStop(i / 4, c))
        m.fillStyle = g
        m.fillRect(0, 0, w, hh)
      })
      return
    }
    case 'hologram': {
      const tick = Math.floor(clock * 15)
      const jitter = hash(tick + seed) < 0.08 ? (hash(tick * 3.1 + seed) - 0.5) * size * 0.18 : 0
      const flick = 0.78 + 0.22 * hash(tick * 1.9 + seed)
      text(0.85 * flick, flick, jitter)
      if (!base) return
      // tint + scanlines never change: baked once; only the rolling bright line is painted per frame
      ctx.save()
      ctx.globalAlpha *= flick
      ctx.drawImage(staticMasked(base, 'holo', color, (m, w, hh) => {
        m.globalAlpha = 0.6
        m.fillStyle = color
        m.fillRect(0, 0, w, hh)
        m.globalAlpha = 1
        // source-in would wipe everything outside each new shape: paint the lines on top of the tint
        m.globalCompositeOperation = 'source-atop'
        const k = Math.max(1, Math.round(size / 48))
        m.fillStyle = 'rgba(0,0,0,.5)'
        for (let y = 0; y < hh; y += 4 * k) m.fillRect(0, y, w, 2 * k)
      }), bx + jitter, by)
      ctx.restore()
      masked(ctx, base, bx + jitter, by, (m, w, hh) => {
        const y = (p * 1.4 - 0.2) * hh
        const g = m.createLinearGradient(0, y - size * 0.12, 0, y + size * 0.12)
        g.addColorStop(0, 'rgba(255,255,255,0)')
        g.addColorStop(0.5, 'rgba(255,255,255,.7)')
        g.addColorStop(1, 'rgba(255,255,255,0)')
        m.fillStyle = g
        m.fillRect(0, 0, w, hh)
      }, flick)
      return
    }
    case 'chase': {
      // dashed light tubes stroked on the outline, under the letters: only their outer half shows,
      // so the light runs around the letters without cutting through them
      const dash = [size * 0.32, size * 0.2]
      const off = -p * (dash[0] + dash[1]) * 4
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.lineCap = 'round'
      h.dashed(off, dash, color, Math.max(6, size * 0.2), 0.45)
      h.dashed(off, dash, mix(color, '#ffffff', 0.6), Math.max(3, size * 0.08), 1)
      ctx.restore()
      text()
      return
    }
    case 'wave': {
      const amp = size * 0.09, wl = size * 2.6
      const strips = (s: Sprite | null, x0: number, y0: number, alpha: number) => {
        if (!s) return
        const { width: w, height: hh } = s.canvas
        const sw = Math.max(3, Math.round(size / 14))
        ctx.save()
        ctx.globalAlpha *= alpha
        for (let x = 0; x < w; x += sw) {
          const dy = Math.sin(((s.ox + x) / wl - p) * TAU) * amp
          ctx.drawImage(s.canvas, x, 0, sw, hh, x0 + x, y0 + dy, sw, hh)
        }
        ctx.restore()
      }
      if (!base) { text(); return }
      // the glowing bitmap holds the letters too: one set of strips is enough
      if (h.glowing && full) strips(full, box.x + full.ox, box.y + full.oy, 1)
      else strips(base, bx, by, 1)
      return
    }
    case 'shake': {
      const tick = Math.floor(clock * 30)
      const amp = size * 0.035 * (0.55 + 0.45 * Math.sin(p * TAU) ** 2)
      // whole-pixel moves only: rotating or sub-pixel offsets would resample the big bitmap every frame
      text(1, 1, Math.round((hash(tick * 1.1 + seed) - 0.5) * 2 * amp), Math.round((hash(tick * 2.3 + seed) - 0.5) * 2 * amp))
      return
    }
    case 'heartbeat': {
      const bump = (u: number) => (u < 0 || u > 1 ? 0 : Math.sin(Math.PI * u))
      const b = Math.max(bump(p / 0.14), 0.7 * bump((p - 0.2) / 0.14))
      const s = 1 + 0.08 * b
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(s, s)
      ctx.translate(-cx, -cy)
      text(1, 0.45 + 0.55 * b)
      ctx.restore()
      return
    }
    case 'glitch': {
      const tick = Math.floor(clock * 12)
      const burst = hash(tick * 1.3 + seed) < 0.28 || p < 0.06
      if (!burst || !base) { text(); return }
      if (h.glowing && full) {
        ctx.save()
        ctx.globalAlpha *= 0.6
        ctx.drawImage(full.canvas, box.x + full.ox, box.y + full.oy)
        ctx.restore()
      }
      const amp = size * 0.06 * (0.5 + hash(tick * 2.7 + seed))
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha *= 0.85
      ctx.drawImage(tinted(base, '#ff0040'), bx - amp, by)
      ctx.drawImage(tinted(base, '#00e5ff'), bx + amp, by)
      ctx.restore()
      // the letters, cut into bands, a few shifted sideways
      const { width: w, height: hh } = base.canvas
      const bands = 7
      for (let i = 0; i < bands; i++) {
        const y0 = Math.floor(i * hh / bands), bh = Math.ceil(hh / bands) + 1
        const shift = hash(i * 5.1 + tick * 0.77 + seed) < 0.3 ? (hash(i * 8.3 + tick + seed) - 0.5) * size * 0.5 : 0
        ctx.drawImage(base.canvas, 0, y0, w, bh, bx + shift, by + y0, w, bh)
      }
      return
    }
    default:
      text()
  }
}
