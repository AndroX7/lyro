/** Fonts bundled with the app (via @fontsource, so they work offline). No imports: the renderer needs it too. */
export const BUILTIN_FONTS: { family: string; weights: number[] }[] = [
  { family: 'Bebas Neue', weights: [400] },
  { family: 'Anton', weights: [400] },
  { family: 'Oswald', weights: [400, 500, 600, 700] },
  { family: 'Teko', weights: [400, 500, 600, 700] },
  { family: 'Montserrat', weights: [400, 600, 700, 800, 900] },
  { family: 'Inter', weights: [400, 500, 600, 700, 800, 900] },
]

/** The real bold weight of a bundled font (700, else the nearest heavier one), or null if it has none. */
export function realBoldWeight(family: string): number | null {
  const ws = BUILTIN_FONTS.find(f => f.family === family)?.weights ?? []
  return ws.find(w => w >= 700) ?? ws.find(w => w >= 600) ?? null
}
