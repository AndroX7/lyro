import type { CustomFont, Layer } from '../types'
import { fontSpec } from './render'

import { BUILTIN_FONTS } from './fontList'

export { BUILTIN_FONTS }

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
    if (l.kind === 'bracket') {
      // the weights a bracket draws with: names, winners, titles
      const all = l.players.join('') + l.title + l.tag + l.dates + l.note + 'Round Final–'
      for (const w of [500, 600, 700, 800]) specs.set(`${w} 64px "${l.style.font}"`, all)
      if (l.design !== 'classic') for (const w of [400, 700]) specs.set(`${w} 64px "${l.style.nameFont}"`, all + l.tag + l.dates + l.note + '0123456789')
      if (l.nameLook) specs.set(`${l.nameLook.bold ? Math.max(700, l.nameLook.weight) : l.nameLook.weight} 64px "${l.nameLook.font}"`, all + all.toUpperCase())
      continue
    }
    if (l.kind === 'table') {
      const all = l.title + l.columns.map(c => c.label).join('') + l.rows.flat().join('') + '0123456789#'
      for (const w of [500, 600, 700, 800]) specs.set(`${w} 64px "${l.style.font}"`, all)
      for (const w of [400, 700, 800]) specs.set(`${w} 64px "${l.style.headFont}"`, all)
      continue
    }
    if (l.kind === 'items') {
      specs.set(`700 64px "${l.font}"`, l.tags.join('') || 'A')
      continue
    }
    if (l.kind === 'chat') {
      for (const w of [500, 700]) specs.set(`${w} 64px "${l.font}"`, 'Aa')
      continue
    }
    if (l.kind !== 'text') continue
    const spec = fontSpec({ ...l, size: 64 })
    specs.set(spec, (specs.get(spec) ?? '') + l.text)
  }
  await Promise.all(
    [...specs].map(([spec, text]) => document.fonts.load(spec, text || 'A').catch(() => [])),
  )
}
