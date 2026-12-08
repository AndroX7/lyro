/** Overlay styles a visitor can try in the hero. */
export type Theme = 'neon' | 'esports' | 'cozy'

export const THEMES: Record<Theme, { label: string; font: string; weight: number; c1: string; c2: string; glow: string; bar: [string, string]; badge: string; sky: [string, string, string] }> = {
  neon: { label: 'Neon', font: 'Bebas Neue', weight: 400, c1: '#ffffff', c2: '#ffb547', glow: '#ff6b3d', bar: ['#ff6b3d', '#ffb547'], badge: '#ff3d5a', sky: ['#120f26', '#2a1236', '#5a1f3a'] },
  esports: { label: 'Esports', font: 'Teko', weight: 700, c1: '#ffffff', c2: '#9fd0ff', glow: '#2f8cff', bar: ['#1f6bff', '#36d3ff'], badge: '#ff3d5a', sky: ['#07131f', '#0b2340', '#103b5c'] },
  cozy: { label: 'Cozy', font: 'Montserrat', weight: 800, c1: '#fff5f8', c2: '#ff9cc7', glow: '#c084fc', bar: ['#c084fc', '#ff8fbf'], badge: '#ff6b9a', sky: ['#1a1026', '#35183d', '#5b2a4e'] },
}
