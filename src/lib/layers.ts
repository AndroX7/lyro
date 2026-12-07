import type { Align, Fill, ImageLayer, Layer, TextLayer } from '../types'

export const DOTS = ['#ff6b3d', '#ffb547', '#4da3ff', '#3ddc97', '#c084fc', '#ff5d8f', '#5eead4']

export const uid = (prefix = 'L') => prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 10)

const TEXT_DEFAULTS: Omit<TextLayer, 'id' | 'name' | 'dot'> = {
  kind: 'text',
  text: 'TEXT', x: null, y: null, w: 400,
  font: 'Bebas Neue', weight: 400, size: 72, lh: 1.1, track: 0,
  align: 'center', fill: 'solid', c1: '#ffffff', c2: '#ffb547',
  glow: false, glowC: '#ffb547', glowB: 18,
  stroke: false, strokeC: '#000000', strokeW: 3,
  visible: true, locked: false,
}

const IMAGE_DEFAULTS: Omit<ImageLayer, 'id' | 'name' | 'dot' | 'assetId'> = {
  kind: 'image', x: null, y: null, w: 200, h: 200, opacity: 1, lockAspect: true, visible: true, locked: false,
}

export function newTextLayer(patch: Partial<TextLayer>, index: number): TextLayer {
  return { ...TEXT_DEFAULTS, name: `Text ${index + 1}`, dot: DOTS[index % DOTS.length], ...patch, kind: 'text', id: uid() }
}

export function newImageLayer(patch: Partial<ImageLayer> & { assetId: string }, index: number): ImageLayer {
  return { ...IMAGE_DEFAULTS, name: `Image ${index + 1}`, dot: DOTS[index % DOTS.length], ...patch, kind: 'image', id: uid() }
}

export function cloneLayer<T extends Layer>(l: T, patch: Partial<T>): T {
  return { ...l, ...patch, id: uid() }
}

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d
const optNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null)
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d)
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const color = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d)
const oneOf = <T extends string>(v: unknown, opts: readonly T[], d: T): T => (opts.includes(v as T) ? (v as T) : d)

/** Coerce untrusted/older layer data into a valid Layer, filling defaults. Layers without `kind` are text (v1). */
export function normalizeLayer(raw: unknown, index: number): Layer {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const base = {
    id: typeof r.id === 'string' && r.id ? r.id : uid(),
    x: optNum(r.x), y: optNum(r.y),
    visible: bool(r.visible, true), locked: bool(r.locked, false),
    dot: color(r.dot, DOTS[index % DOTS.length]),
  }
  if (r.kind === 'image') {
    const d = IMAGE_DEFAULTS
    return {
      ...base, kind: 'image',
      name: str(r.name, `Image ${index + 1}`),
      assetId: str(r.assetId, ''),
      w: num(r.w, d.w, 1, 100000), h: num(r.h, d.h, 1, 100000),
      opacity: num(r.opacity, d.opacity, 0, 1),
      lockAspect: bool(r.lockAspect, d.lockAspect),
    }
  }
  const d = TEXT_DEFAULTS
  return {
    ...base, kind: 'text',
    name: str(r.name, `Text ${index + 1}`),
    text: str(r.text, d.text),
    w: num(r.w, d.w, 10, 100000),
    font: str(r.font, d.font),
    weight: num(r.weight, d.weight, 100, 900),
    size: num(r.size, d.size, 4, 2000),
    lh: num(r.lh, d.lh, 0.5, 3),
    track: num(r.track, d.track, -50, 200),
    align: oneOf<Align>(r.align, ['left', 'center', 'right'], d.align),
    fill: oneOf<Fill>(r.fill, ['solid', 'gradient'], d.fill),
    c1: color(r.c1, d.c1), c2: color(r.c2, d.c2),
    glow: bool(r.glow, d.glow), glowC: color(r.glowC, d.glowC), glowB: num(r.glowB, d.glowB, 0, 200),
    stroke: bool(r.stroke, d.stroke), strokeC: color(r.strokeC, d.strokeC), strokeW: num(r.strokeW, d.strokeW, 0, 60),
  }
}
