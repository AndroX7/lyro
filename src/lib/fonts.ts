import type { CustomFont, Layer } from '../types'
import { fontSpec } from './render'

/** Fonts bundled with the app (via @fontsource, so they work offline). */
export const BUILTIN_FONTS: { family: string; weights: number[] }[] = [
  { family: 'Bebas Neue', weights: [400] },
  { family: 'Anton', weights: [400] },
  { family: 'Oswald', weights: [400, 500, 600, 700] },
  { family: 'Teko', weights: [400, 500, 600, 700] },
  { family: 'Montserrat', weights: [400, 600, 700, 800, 900] },
  { family: 'Inter', weights: [400, 500, 600, 700, 800, 900] },
]

export const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin', 200: 'Extralight', 300: 'Light', 400: 'Regular', 500: 'Medium',
  600: 'Semibold', 700: 'Bold', 800: 'Extrabold', 900: 'Black',
}

export function weightsFor(family: string, custom: CustomFont[]): number[] {
  const b = BUILTIN_FONTS.find(f => f.family === family)
  if (b) return b.weights
  return custom.some(f => f.family === family) ? [400] : [400, 700]
}

export function isFontAvailable(family: string, custom: CustomFont[]) {
  return BUILTIN_FONTS.some(f => f.family === family) || custom.some(f => f.family === family)
}

const registered = new Map<string, FontFace>()

export async function registerCustomFont(f: CustomFont) {
  const prev = registered.get(f.family)
  if (prev) document.fonts.delete(prev)
  // slice(): FontFace may detach the buffer, and we still need it for saving
  const face = new FontFace(f.family, f.data.slice(0))
  await face.load()
  document.fonts.add(face)
  registered.set(f.family, face)
}

export function fontFamilyFromFile(name: string) {
  return name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[_-]+/g, ' ').trim() || 'Custom font'
}

/** Make sure every font used by these layers is loaded before drawing. */
export async function ensureFonts(layers: Layer[]) {
  const specs = new Map<string, string>()
  for (const l of layers) {
    if (l.kind !== 'text') continue
    const spec = fontSpec({ ...l, size: 64 })
    specs.set(spec, (specs.get(spec) ?? '') + l.text)
  }
  await Promise.all(
    [...specs].map(([spec, text]) => document.fonts.load(spec, text || 'A').catch(() => [])),
  )
}
