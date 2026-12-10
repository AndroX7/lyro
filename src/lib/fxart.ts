import { artImage, paint, type ArtName, type Sprite3d } from './gl3d'
import { drawSprite, drop3d } from './blood3d'

/**
 * The 3D blood art in motion: blood drip 2 (splash, run, drip), splats and the hook
 * counter's claw marks. Sprites come lit from gl3d.ts and are cached; per frame this only decides
 * what part of them to show (a few drawImage calls), as a pure function of the clock, so exports
 * and OBS match the editor.
 */

type Ctx = CanvasRenderingContext2D
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const easeOut = (t: number) => 1 - (1 - t) ** 3

/* ---------- blood drip 2: splash, run, drip ---------- */

/*
 * A splash of blood (one of the two splat artworks, 32 turned / mirrored variants) hits the letters
 * or picture: it pops in with a jolt of the layer and a spray of droplets flying out and falling.
 * It sits thick on the letters and leaves only a faint trace where it missed them, so the text stays readable. Blood
 * then runs down off the bottom edges under it, faster as gravity takes it, a bead at each tip.
 * After a while it soaks away while the next splash hits somewhere else; two can be on at once.
 *
 * Timeline of one splash, in loops of `speed` seconds since it hit (`age`, 0..2):
 *   0 → .05 pop (with overshoot) and jolt · 0 → .35 spray · .1 → 1 runs grow · 1.1 → 1.9 soak away
 */

const hash = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) }

interface Pt { x: number; y: number }

/** bounds of the ink, from its edge points (kept with the look) */
const boundsCache = new WeakMap<Pt[], { x0: number; y0: number; x1: number; y1: number }>()
function boundsOf(pts: Pt[]) {
  let b = boundsCache.get(pts)
  if (!b) {
    b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
    for (const p of pts) { b.x0 = Math.min(b.x0, p.x); b.y0 = Math.min(b.y0, p.y); b.x1 = Math.max(b.x1, p.x); b.y1 = Math.max(b.y1, p.y) }
    boundsCache.set(pts, b)
  }
  return b
}

export interface GoreOpts {
  /** the letters / picture as a bitmap: its top-left sw × sh px (default all of it) drawn at mx, my, mw × mh */
  mask: HTMLCanvasElement
  sw?: number
  sh?: number
  mx: number
  my: number
  mw?: number
  mh?: number
  /** the ink's edge and bottom-edge points, in the mask's own pixels */
  edge: Pt[]
  bottom: Pt[]
  /** changes whenever the mask's look changes */
  key: string
  /** the size things scale with: the font size, or about half a picture's smaller side */
  unit: number
  color: string
  clock: number
  speed: number
  seed: number
}

/** where splash `n` lands and what it looks like */
function splash(o: GoreOpts, n: number, k: number) {
  const b = boundsOf(o.edge)
  const h = (i: number) => hash(n * 7.31 + i * 1.97 + o.seed * 0.013)
  const w = b.x1 - b.x0, ht = b.y1 - b.y0
  return {
    art: (h(1) < 0.5 ? 'gore1' : 'gore2') as ArtName,
    variant: Math.floor(h(2) * 16),
    cx: o.mx + (b.x0 + w * (0.12 + 0.76 * h(3))) * k,
    cy: o.my + (b.y0 + ht * (0.2 + 0.4 * h(4))) * k,
    size: o.unit * (1.5 + 0.9 * h(5)),
    h,
  }
}

/** the splash laid thick on the ink and thinner where it missed (cached per splash) */
const splashes = new Map<string, { c: HTMLCanvasElement; ox: number; oy: number }>()
function splashLayer(o: GoreOpts, n: number, s: ReturnType<typeof splash>, mw: number, mh: number) {
  const key = `${o.key}|${n}|${o.color}|${Math.round(o.mx)},${Math.round(o.my)}|${Math.round(o.unit)}`
  let hit = splashes.get(key)
  if (hit) return hit
  const v = s.variant
  const spr = paint(s.art, s.size, s.size, { color: o.color, rot: (v % 8) * Math.PI / 4, flip: v >= 8 })
  if (!spr) return null
  const pad = Math.ceil(spr.pad * s.size / spr.w)
  const W = Math.ceil(s.size) + pad * 2
  const ox = s.cx - s.size / 2 - pad, oy = s.cy - s.size / 2 - pad
  const c = Object.assign(document.createElement('canvas'), { width: W, height: W })
  const x = c.getContext('2d')!
  drawSprite(x, spr, pad, pad, s.size, s.size)
  // keep: all of it on the ink, a faint trace where it missed
  const keep = Object.assign(document.createElement('canvas'), { width: W, height: W })
  const kx = keep.getContext('2d')!
  kx.fillStyle = 'rgba(0,0,0,.22)'
  kx.fillRect(0, 0, W, W)
  kx.drawImage(o.mask, 0, 0, o.sw ?? o.mask.width, o.sh ?? o.mask.height, o.mx - ox, o.my - oy, mw, mh)
  x.globalCompositeOperation = 'destination-in'
  x.drawImage(keep, 0, 0)
  hit = { c, ox, oy }
  if (splashes.size > 12) splashes.delete(splashes.keys().next().value!)
  splashes.set(key, hit)
  return hit
}

/** The layer's jolt when a splash hits (add it to where the letters / picture are drawn). */
export function goreJolt(clock: number, speed: number, seed: number, unit: number) {
  const pos = clock / speed + seed / 1000, n = Math.floor(pos), a = pos - n
  const t = a * speed // seconds since the hit
  if (t > 0.18) return { dx: 0, dy: 0 }
  const amp = unit * 0.05 * (1 - t / 0.18) ** 2
  const dir = hash(n * 3.7 + seed) * Math.PI * 2
  const wob = Math.cos(t * 70)
  return { dx: Math.cos(dir) * amp * wob, dy: (Math.sin(dir) * 0.5 + 0.5) * amp * wob }
}

/** Blood drip 2 (see above). False while the art is not loaded yet (the caller just draws the ink). */
export function drawGore(ctx: Ctx, o: GoreOpts): boolean {
  if (!o.edge.length) return true
  const sw = o.sw ?? o.mask.width, sh = o.sh ?? o.mask.height
  const mw = o.mw ?? sw, mh = o.mh ?? sh
  const k = mw / sw
  const pos = o.clock / o.speed + o.seed / 1000
  const a0 = ctx.globalAlpha
  const u = o.unit
  for (const n of [Math.floor(pos) - 1, Math.floor(pos)]) {
    const age = pos - n // 0..2
    const s = splash(o, n, k)
    const layer = splashLayer(o, n, s, mw, mh)
    if (!layer) return false
    const fade = age < 1.1 ? 1 : Math.max(0, 1 - (age - 1.1) / 0.8)
    if (fade <= 0) continue

    // the splash: pops in with a little overshoot
    const t = clamp01(age / 0.05)
    const pop = easeOut(t) * (1 + 0.16 * Math.sin(Math.PI * t))
    if (pop > 0.01) {
      ctx.globalAlpha = a0 * fade
      const W = layer.c.width
      ctx.drawImage(layer.c, s.cx - (s.cx - layer.ox) * pop, s.cy - (s.cy - layer.oy) * pop, W * pop, W * pop)
    }

    // runs off the bottom edges under the splash
    const g = clamp01((age - 0.1) / 0.9)
    if (g > 0) {
      const under = o.bottom.filter(p => Math.abs(o.mx + p.x * k - s.cx) < s.size * 0.3 && o.my + p.y * k > s.cy - s.size * 0.1)
      const runs = Math.min(4, under.length)
      for (let i = 0; i < runs; i++) {
        const p = under[Math.floor((i + 0.5) / runs * under.length)]
        const x = o.mx + p.x * k, y = o.my + p.y * k
        const width = u * (0.035 + 0.03 * s.h(10 + i))
        const delay = 0.25 * s.h(20 + i)
        const gi = clamp01((g - delay) / (1 - delay))
        const len = u * (0.45 + 0.9 * s.h(30 + i)) * gi ** 1.7 // slow, then gravity takes it
        if (len < 1) continue
        ctx.globalAlpha = a0 * fade
        // a lit streak: the middle of the splash art stretched down
        const spr = paint(s.art, s.size, s.size, { color: o.color, rot: (s.variant % 8) * Math.PI / 4, flip: s.variant >= 8 })
        if (spr) ctx.drawImage(spr.canvas, spr.pad + spr.w * 0.48, spr.pad + spr.h * 0.42, spr.w * 0.04, spr.h * 0.16, x - width / 2, y - width * 0.5, width, len + width * 0.5)
        // round and wet: shade on the far side, a glint down the lit side
        ctx.globalAlpha = a0 * fade * 0.3
        ctx.fillStyle = '#000'
        ctx.fillRect(x + width * 0.18, y, width * 0.32, len)
        ctx.globalAlpha = a0 * fade * 0.45
        ctx.fillStyle = '#fff'
        ctx.fillRect(x - width * 0.3, y + width * 0.3, Math.max(0.8, width * 0.12), Math.max(0, len - width * 0.6))
        ctx.globalAlpha = a0 * fade
        drop3d(ctx, x, y + len, width * (0.55 + 0.25 * gi), o.color, 1.2)
      }
    }

    // the spray: droplets thrown out, falling
    const st = age * o.speed // seconds
    if (st < 0.6) {
      ctx.globalAlpha = a0 * (1 - st / 0.6)
      for (let i = 0; i < 18; i++) {
        const ang = -Math.PI * (0.05 + 0.9 * s.h(40 + i)) // mostly upwards and sideways
        const v = u * (2 + 3.5 * s.h(60 + i))
        const x = s.cx + Math.cos(ang) * v * st, y = s.cy + Math.sin(ang) * v * st + 0.5 * u * 14 * st * st
        drop3d(ctx, x, y, u * (0.02 + 0.04 * s.h(80 + i)), o.color, 1 + Math.min(0.6, st * 2))
      }
    }
  }
  ctx.globalAlpha = a0
  return true
}

/* ---------- blood splatter ---------- */

/**
 * A splat of the splatter art, `size` px across at rest and drawn at `scale` of that (its pop),
 * centred on x, y; one of 16 turned / mirrored variants. The sprite is rendered at the resting size
 * only, so the pop does not render new ones. False until the art is loaded.
 */
export function drawSplatArt(ctx: Ctx, x: number, y: number, size: number, scale: number, color: string, variant: number): boolean {
  const d = size * scale
  if (d < 2) return true
  const v = ((variant % 16) + 16) % 16
  const spr = paint('splatter', size, size, { color, rot: (v % 8) * Math.PI / 4, flip: v >= 8 })
  if (!spr) return false
  drawSprite(ctx, spr, x - d / 2, y - d / 2, d, d)
  return true
}

/* ---------- hook counter claw marks ---------- */

/** the art used in each slot, by count; heights relative to the middle claw */
const SLOTS: Record<number, { art: ArtName; at: number; tall: number; lift: number }[]> = {
  1: [{ art: 'claw2', at: 0, tall: 1, lift: 0 }],
  2: [{ art: 'claw1', at: -0.5, tall: 0.94, lift: 0.03 }, { art: 'claw2', at: 0.5, tall: 1, lift: 0 }],
  3: [{ art: 'claw1', at: -1, tall: 0.94, lift: 0.03 }, { art: 'claw2', at: 0, tall: 1, lift: 0 }, { art: 'claw3', at: 1, tall: 0.86, lift: 0.07 }],
}
const CLAW_MS = 520

const LAST_ROMAN = /(?<![A-Za-z])(III|II|I)(?![A-Za-z])(?![\s\S]*(?<![A-Za-z])(?:III|II|I)(?![A-Za-z]))/
/** how many claws a text layer shows: a hook counter's count (I…III), or 3 for an old "claw" text */
export function clawCount(l: { countMode?: string; text: string; claw?: boolean }) {
  if (l.countMode === 'roman') { const m = l.text.match(LAST_ROMAN); return m ? m[1].length : 0 }
  return l.claw && l.text.trim() ? 3 : 0
}

/* transitions (renderer-local, like the eliminated marks: no timestamps travel in the scene) */
interface ClawState { n: number; white: boolean; prevN: number; prevWhite: boolean; at: number }
const states = new Map<string, ClawState>()
const bootAt = typeof performance !== 'undefined' ? performance.now() : 0

function clawTransition(id: string, n: number, white: boolean, instant: boolean) {
  const now = performance.now()
  let s = states.get(id)
  if (!s) {
    // first seen while the page loads: settled; later (a counter just added) it animates in
    s = { n, white, prevN: now - bootAt > 1500 && !instant ? 0 : n, prevWhite: white, at: now - bootAt > 1500 && !instant ? now : -Infinity }
    if (states.size > 500) states.clear()
    states.set(id, s)
  } else if (s.n !== n || s.white !== white) {
    s.prevN = n > s.n ? s.n : n // counting down / resetting simply removes claws
    s.prevWhite = s.white
    s.n = n
    s.white = white
    s.at = n > s.prevN || s.prevWhite !== white ? now : -Infinity
  }
  return { k: instant ? 1 : clamp01((now - s.at) / CLAW_MS), prevN: s.prevN, prevWhite: s.prevWhite }
}

/** true while a claw is still slashing in (the editor and OBS keep redrawing until it settles) */
export const clawsAnimating = () => {
  const now = performance.now()
  for (const s of states.values()) if (now - s.at < CLAW_MS) return true
  return false
}

export interface ClawBox { cx: number; top: number; bottom: number }

/**
 * Claw marks standing upright side by side in place of the numeral: white below III, the bloody
 * claw art at III. A new claw slashes in from the top; at III the white marks fill with blood from
 * the top down while the third one tears in. False until the art is loaded.
 */
export function drawHookClaws(ctx: Ctx, id: string, n: number, box: ClawBox, color: string, instant: boolean, glow?: { color: string; blur: number }): boolean {
  if (n <= 0) return true
  n = Math.min(3, n)
  const white = n < 3
  const tr = clawTransition(id, n, white, instant)
  const e = easeOut(tr.k)
  const H = box.bottom - box.top
  const step = H * 0.26
  const a0 = ctx.globalAlpha
  const slots = SLOTS[n], before = SLOTS[Math.max(1, tr.prevN)]
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]
    const img = artImage(s.art)
    if (!img) return false
    const h = H * s.tall, w = h * img.naturalWidth / img.naturalHeight * 1.3
    // existing claws glide from their old slot into the new layout
    const old = i < tr.prevN ? before[Math.min(i, before.length - 1)] : null
    const at = old ? old.at + (s.at - old.at) * e : s.at
    const x = box.cx + at * step - w / 2, y = box.top + H * s.lift
    const isNew = i >= tr.prevN
    const opts = { color, white, glow, shadow: true }
    const spr = paint(s.art, w, h, opts)
    if (!spr) return false
    if (isNew && tr.k < 1) {
      // slashing in: revealed from the top, with a quick flash
      ctx.globalAlpha = a0 * Math.min(1, tr.k * 3)
      reveal(ctx, spr, x, y, w, h, easeOut(clamp01(tr.k * 1.4)))
    } else if (!white && tr.prevWhite && tr.k < 1) {
      // turning bloody: the white mark under, blood filling it from the top
      const was = paint(s.art, w, h, { ...opts, white: true })
      if (was) { ctx.globalAlpha = a0 * (1 - e * 0.85); drawSprite(ctx, was, x, y, w, h) }
      ctx.globalAlpha = a0
      reveal(ctx, spr, x, y, w, h, e)
    } else {
      ctx.globalAlpha = a0
      drawSprite(ctx, spr, x, y, w, h)
    }
  }
  ctx.globalAlpha = a0
  return true
}

let scratch: HTMLCanvasElement | null = null

/** the top `k` (0..1) of a sprite, fading out over a soft front (only used while a claw animates) */
function reveal(ctx: Ctx, spr: Sprite3d, x: number, y: number, w: number, h: number, k: number) {
  if (k <= 0) return
  if (k >= 1) return drawSprite(ctx, spr, x, y, w, h)
  const cw = spr.canvas.width, ch = spr.canvas.height
  scratch ??= document.createElement('canvas')
  if (scratch.width < cw || scratch.height < ch) { scratch.width = Math.max(scratch.width, cw); scratch.height = Math.max(scratch.height, ch) }
  const s = scratch.getContext('2d')!
  s.globalCompositeOperation = 'copy'
  s.drawImage(spr.canvas, 0, 0)
  s.globalCompositeOperation = 'destination-in'
  const front = spr.pad + spr.h * k, soft = spr.h * 0.12
  const g = s.createLinearGradient(0, front - soft, 0, front)
  g.addColorStop(0, 'rgba(0,0,0,1)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  s.fillStyle = g
  s.fillRect(0, 0, cw, ch)
  s.globalCompositeOperation = 'source-over'
  const kx = w / spr.w, ky = h / spr.h
  ctx.drawImage(scratch, 0, 0, cw, ch, x - spr.pad * kx, y - spr.pad * ky, cw * kx, ch * ky)
}
