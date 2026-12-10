import { artImage, paint, type ArtName, type Sprite3d } from './gl3d'
import { drawSprite } from './blood3d'

/**
 * The 3D blood art in motion: splats and the hook
 * counter's claw marks. Sprites come lit from gl3d.ts and are cached; per frame this only decides
 * what part of them to show (a few drawImage calls), as a pure function of the clock, so exports
 * and OBS match the editor.
 */

type Ctx = CanvasRenderingContext2D
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const easeOut = (t: number) => 1 - (1 - t) ** 3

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
