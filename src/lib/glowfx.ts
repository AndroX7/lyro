import type { Doc, GlowFx, Layer, TextLayer } from '../types'

/**
 * Looping glow effects on text, running on their own clock (wall clock in the editor and OBS, the
 * frame time in exports), independent of the entrance animations:
 *  - pulse:   the glow swells up and fades out again
 *  - flicker: a neon tube that stutters off and on
 *  - shine:   a diamond glint: a light band sweeps across the letters, sparkles twinkle on them
 */

export const GLOW_FX: { fx: GlowFx; label: string; hint: string }[] = [
  { fx: 'none', label: 'None', hint: '' },
  { fx: 'pulse', label: 'Pulse', hint: 'The glow swells up, then fades out.' },
  { fx: 'flicker', label: 'Neon flicker', hint: 'Stutters off and on like a neon sign.' },
  { fx: 'shine', label: 'Diamond shine', hint: 'A glint sweeps across the text and sparkles twinkle on it.' },
]

/** pulse and flicker animate the glow, so they need it on; shine works on any text */
export const hasGlowFx = (l: Layer): l is TextLayer =>
  l.kind === 'text' && l.visible && l.glowFx !== 'none' && (l.glowFx === 'shine' || (l.glow && l.glowB > 0))

export const docHasGlowFx = (doc: Doc) => doc.layers.some(hasGlowFx)

/** One full cycle of the slowest glow effect, so exports show it at least once (0 if none). */
export const glowFxLength = (doc: Doc) => doc.layers.reduce((m, l) => (hasGlowFx(l) ? Math.max(m, l.glowSpeed) : m), 0)

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
export const seedOf = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0) % 1000 }

export interface GlowFxState {
  /** 0..1 strength of the glow */
  glow: number
  /** 0..1 strength of the letters themselves (flicker dims them a little) */
  text: number
  /** shine: position of the light band across the text, 0..1, or null when not sweeping */
  sweep: number | null
  /** shine: cycle number and phase, for the sparkles */
  cycle: number
  phase: number
}

export function glowFxState(l: TextLayer, t: number): GlowFxState {
  const speed = Math.max(0.1, l.glowSpeed)
  const pos = t / speed + seedOf(l.id) / 1000 // layers with the same effect do not beat in lockstep
  const cycle = Math.floor(pos), phase = pos - cycle
  if (l.glowFx === 'pulse') {
    const g = Math.sin(Math.PI * phase) ** 2
    return { glow: g, text: 1, sweep: null, cycle, phase }
  }
  if (l.glowFx === 'flicker') {
    // 16 steps per cycle: mostly lit, a few drop-outs and half-lit stutters, different every cycle
    const h = hash(Math.floor(phase * 16) + cycle * 16 + seedOf(l.id))
    const g = h < 0.18 ? 0.04 : h < 0.32 ? 0.45 : 1
    return { glow: g, text: 0.7 + 0.3 * g, sweep: null, cycle, phase }
  }
  // shine: steady glow, the band sweeps during the first part of each cycle
  return { glow: 1, text: 1, sweep: phase < 0.5 ? phase / 0.5 : null, cycle, phase }
}

export interface Sparkle { x: number; y: number; size: number }

/** Sparkles of the diamond shine at this moment, in sprite pixels, picked among `spots` (points on the letters). */
export function sparklesAt(l: TextLayer, st: GlowFxState, spots: { x: number; y: number }[]): Sparkle[] {
  if (!spots.length) return []
  const out: Sparkle[] = []
  const seed = seedOf(l.id)
  for (let i = 0; i < 4; i++) {
    // each sparkle has its own offset in the cycle and lands on a new spot every cycle
    const local = (st.phase + hash(i * 7.3 + seed)) % 1
    if (local > 0.32) continue
    const cyc = st.cycle + (st.phase + hash(i * 7.3 + seed) >= 1 ? 1 : 0)
    const spot = spots[Math.floor(hash(i * 13.1 + cyc * 3.7 + seed) * spots.length)]
    out.push({ x: spot.x, y: spot.y, size: l.size * 0.4 * Math.sin(Math.PI * local / 0.32) })
  }
  return out
}
