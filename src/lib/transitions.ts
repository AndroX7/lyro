import type { ChromaKey, LumaPattern, ShaderFx, TransitionDir, TransitionEasing, TransitionKind, TransitionPreset } from '../types'
import { normalizeKey } from './layers'

/**
 * Transition presets: how one slide replaces another on air (OBS style: Cut, Fade, Swipe, Slide,
 * Fade to colour, Luma wipe, Stinger), plus GPU effects and "scene" transitions designed in Lyro itself.
 * Every deck carries its own list; the drawing lives in transitionFx.ts.
 */

export const KIND_INFO: Record<TransitionKind, { label: string; note: string }> = {
  cut: { label: 'Cut', note: 'Switches instantly.' },
  fade: { label: 'Fade', note: 'Cross-fades into the new slide.' },
  'fade-color': { label: 'Fade to colour', note: 'Fades out to a colour, then in to the new slide.' },
  swipe: { label: 'Swipe', note: 'The new slide slides in over the old one.' },
  slide: { label: 'Slide', note: 'The new slide pushes the old one out.' },
  zoom: { label: 'Zoom', note: 'The old slide zooms away while the new one zooms in.' },
  luma: { label: 'Luma wipe', note: 'A wipe shaped by a greyscale picture: dark parts change first.' },
  shader: { label: 'Effect', note: 'GPU effects: pixelate, zoom blur, glitch, ripple, burn, spin.' },
  stinger: { label: 'Stinger', note: 'A video (with sound) plays over the top; the slides switch at the transition point.' },
  scene: { label: 'Designed in Lyro', note: 'A transition slide you build in the editor plays over the top; the slides switch at the transition point.' },
}

export const PATTERNS: { id: LumaPattern; label: string }[] = [
  { id: 'linear', label: 'Straight wipe' }, { id: 'diagonal', label: 'Diagonal' }, { id: 'iris', label: 'Iris (circle)' },
  { id: 'diamond', label: 'Diamond' }, { id: 'clock', label: 'Clock' }, { id: 'blinds', label: 'Blinds' },
  { id: 'checker', label: 'Checkerboard' }, { id: 'noise', label: 'Dissolve' },
]

export const SHADERS: { id: ShaderFx; label: string }[] = [
  { id: 'pixelate', label: 'Pixelate' }, { id: 'zoom-blur', label: 'Zoom blur' }, { id: 'glitch', label: 'Glitch' },
  { id: 'ripple', label: 'Ripple' }, { id: 'burn', label: 'Burn' }, { id: 'spin', label: 'Spin' },
]

export const DIRS: { id: TransitionDir; label: string }[] = [{ id: 'left', label: '← Left' }, { id: 'right', label: '→ Right' }, { id: 'up', label: '↑ Up' }, { id: 'down', label: '↓ Down' }]
export const T_EASINGS: { id: TransitionEasing; label: string }[] = [{ id: 'ease-in-out', label: 'Smooth' }, { id: 'ease-out', label: 'Ease out' }, { id: 'linear', label: 'Linear' }]

export const T_EASE: Record<TransitionEasing, (p: number) => number> = {
  linear: p => p,
  'ease-out': p => 1 - (1 - p) ** 3,
  'ease-in-out': p => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2),
}

const BASE: Omit<TransitionPreset, 'id' | 'name' | 'kind'> = {
  duration: 0.6, easing: 'ease-in-out', dir: 'left', color: '#000000', pattern: 'linear', softness: 0.15, invert: false,
  shader: 'pixelate', file: null, point: 0.5, key: null, volume: 1, slide: null, sound: null, soundVolume: 1,
}

export const newPreset = (kind: TransitionKind, patch: Partial<TransitionPreset> = {}): TransitionPreset =>
  ({ ...BASE, id: 'T' + crypto.randomUUID().replace(/-/g, '').slice(0, 10), name: KIND_INFO[kind].label, kind, ...patch })

/** Starter set every new deck gets (ids are fixed so OBS links / Stream Deck buttons can name them). */
export function defaultPresets(): TransitionPreset[] {
  const p = (id: string, name: string, kind: TransitionKind, patch: Partial<TransitionPreset> = {}): TransitionPreset => ({ ...BASE, id, name, kind, ...patch })
  return [
    p('cut', 'Cut', 'cut', { duration: 0 }),
    p('fade', 'Fade', 'fade', { duration: 0.5 }),
    p('fade-black', 'Fade to black', 'fade-color', { duration: 0.8, color: '#000000' }),
    p('swipe-left', 'Swipe left', 'swipe', { dir: 'left' }),
    p('slide-left', 'Slide left', 'slide', { dir: 'left' }),
    p('zoom', 'Zoom', 'zoom', { duration: 0.6 }),
    p('wipe-right', 'Wipe right', 'luma', { pattern: 'linear', dir: 'right', softness: 0.2 }),
    p('iris', 'Iris', 'luma', { pattern: 'iris', duration: 0.7 }),
    p('clock', 'Clock wipe', 'luma', { pattern: 'clock', duration: 0.8, softness: 0.05 }),
    p('blinds', 'Blinds', 'luma', { pattern: 'blinds', duration: 0.7, softness: 0.1 }),
    p('dissolve', 'Dissolve', 'luma', { pattern: 'noise', duration: 0.7, softness: 0.1 }),
    p('pixelate', 'Pixelate', 'shader', { shader: 'pixelate', duration: 0.8 }),
    p('zoom-blur', 'Zoom blur', 'shader', { shader: 'zoom-blur', duration: 0.7 }),
    p('glitch', 'Glitch', 'shader', { shader: 'glitch', duration: 0.6, easing: 'linear' }),
    p('ripple', 'Ripple', 'shader', { shader: 'ripple', duration: 0.9 }),
    p('burn', 'Burn', 'shader', { shader: 'burn', duration: 1, color: '#ff7a1a' }),
    p('spin', 'Spin', 'shader', { shader: 'spin', duration: 0.8 }),
  ]
}

export const DEFAULT_TRANSITION = 'fade'

const num = (v: unknown, d: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d)
const oneOf = <T extends string>(v: unknown, opts: readonly T[], d: T): T => (opts.includes(v as T) ? (v as T) : d)
const idOrNull = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : null)
const KINDS = Object.keys(KIND_INFO) as TransitionKind[]

/** Coerce untrusted preset data (project files, the live scene). */
export function normalizePreset(raw: unknown): TransitionPreset | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = idOrNull(r.id)
  if (!id || !KINDS.includes(r.kind as TransitionKind)) return null
  const kind = r.kind as TransitionKind
  return {
    id, kind,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.slice(0, 60) : KIND_INFO[kind].label,
    duration: num(r.duration, BASE.duration, 0, 30),
    easing: oneOf(r.easing, T_EASINGS.map(e => e.id), BASE.easing),
    dir: oneOf(r.dir, DIRS.map(d => d.id), BASE.dir),
    color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : BASE.color,
    pattern: oneOf(r.pattern, PATTERNS.map(p => p.id), BASE.pattern),
    softness: num(r.softness, BASE.softness, 0, 1),
    invert: r.invert === true,
    shader: oneOf(r.shader, SHADERS.map(s => s.id), BASE.shader),
    file: idOrNull(r.file),
    point: num(r.point, BASE.point, 0, 60),
    key: normalizeKey(r.key) as ChromaKey | null,
    volume: num(r.volume, 1, 0, 1),
    slide: idOrNull(r.slide),
    sound: idOrNull(r.sound),
    soundVolume: num(r.soundVolume, 1, 0, 1),
  }
}

export function normalizePresets(raw: unknown): TransitionPreset[] {
  const list = Array.isArray(raw) ? raw.map(normalizePreset).filter((p): p is TransitionPreset => !!p) : []
  const seen = new Set<string>()
  const out = list.filter(p => !seen.has(p.id) && !!seen.add(p.id))
  return out.length ? out : defaultPresets()
}

/**
 * Which transition a take from one slide to another uses, most specific first:
 *  1. the one picked for this take only,
 *  2. the new slide's own "on start" transition,
 *  3. the slide being left's own "on end" transition,
 *  4. the deck default, else a cut.
 * Unknown ids fall through. A slide's transitions only ever apply to takes in or out of that slide.
 */
export function resolveTransition(presets: TransitionPreset[], picked: string | null | undefined, toStart: string | null | undefined, deckDefault: string | null | undefined, fromEnd?: string | null): TransitionPreset {
  const byId = (id: string | null | undefined) => (id ? presets.find(p => p.id === id) : undefined)
  return byId(picked) ?? byId(toStart) ?? byId(fromEnd) ?? byId(deckDefault) ?? { ...BASE, id: 'cut', name: 'Cut', kind: 'cut', duration: 0 }
}

/** Where a take's transition comes from, for labels ("This take", "Slide 2 · on start"…). */
export function transitionSource(presets: TransitionPreset[], picked: string | null | undefined, toStart: string | null | undefined, fromEnd?: string | null): 'take' | 'start' | 'end' | 'default' {
  const has = (id: string | null | undefined) => !!id && presets.some(p => p.id === id)
  return has(picked) ? 'take' : has(toStart) ? 'start' : has(fromEnd) ? 'end' : 'default'
}

/** files a preset needs (stinger video / luma image / sound) */
export const presetFiles = (p: TransitionPreset) => [p.file, p.sound].filter((f): f is string => !!f)

export const STINGER_TYPES = ['video/webm', 'video/mp4', 'video/quicktime']
export const STINGER_ACCEPT = [...STINGER_TYPES, '.webm', '.mp4', '.mov'].join(',')
export const LUMA_ACCEPT = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp'
export const SOUND_TYPES = ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/mp4', 'audio/aac']
export const SOUND_ACCEPT = [...SOUND_TYPES, '.mp3', '.wav', '.ogg', '.m4a', '.aac'].join(',')

/** MIME type from the extension when the OS gives none. */
export function tfileType(blob: Blob, name: string) {
  if (blob.type) return blob.type
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return ({
    webm: 'video/webm', mp4: 'video/mp4', mov: 'video/quicktime', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac',
  } as Record<string, string>)[ext] ?? 'application/octet-stream'
}

/** How long a take runs, in seconds (a stinger: its video's length, known once it is loaded). */
export function presetLength(p: TransitionPreset, mediaDuration?: number) {
  if (p.kind === 'cut') return 0
  if (p.kind === 'stinger') return mediaDuration ?? Math.max(p.duration, p.point)
  if (p.kind === 'scene') return Math.max(p.duration, p.point)
  return p.duration
}
