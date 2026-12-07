import type { TextLayer } from '../types'

/** A generated scoreboard image, so first-time users can try the editor instantly. */
export function sampleOverlay(): Promise<Blob> {
  const c = document.createElement('canvas')
  c.width = 1920
  c.height = 1080
  const x = c.getContext('2d')!
  const plate = (px: number, py: number, w: number, h: number, skew: number, col: string | null) => {
    x.beginPath()
    x.moveTo(px + skew, py); x.lineTo(px + w, py); x.lineTo(px + w - skew, py + h); x.lineTo(px, py + h)
    x.closePath()
    const g = x.createLinearGradient(0, py, 0, py + h)
    g.addColorStop(0, '#22262e'); g.addColorStop(1, '#0d0f13')
    x.fillStyle = g; x.fill()
    x.strokeStyle = 'rgba(255,255,255,.08)'; x.lineWidth = 2; x.stroke()
    if (col) { x.fillStyle = col; x.fillRect(px + skew * 0.5, py + h - 6, w - skew, 6) }
  }
  plate(300, 24, 520, 104, 34, '#7c5cff')
  plate(1100, 24, 520, 104, 34, '#ffb547')
  plate(840, 24, 240, 104, 0, null)
  x.fillStyle = 'rgba(255,255,255,.5)'; x.font = '600 18px Inter, sans-serif'; x.textAlign = 'center'
  x.fillText('BEST OF 5', 960, 152)
  plate(0, 900, 760, 120, 0, '#ff6b3d')
  x.fillStyle = '#ff6b3d'; x.fillRect(0, 900, 10, 120)
  return new Promise(r => c.toBlob(b => r(b!), 'image/png'))
}

const score: Partial<TextLayer> = { font: 'Anton', size: 76, y: 34, w: 100, fill: 'gradient', c1: '#fff7d6', c2: '#ffb547', glow: true, glowC: '#ffb547', glowB: 16 }

export const SAMPLE_LAYERS: Partial<TextLayer>[] = [
  { name: 'Caster', text: 'CASTED BY  RIZKY & ANYA', font: 'Montserrat', weight: 700, size: 30, align: 'left', x: 44, y: 972, w: 680, c1: '#9aa0aa', track: 1 },
  { name: 'Match title', text: 'GRAND FINAL', font: 'Oswald', weight: 600, size: 56, align: 'left', x: 44, y: 910, w: 680, track: 2 },
  { ...score, name: 'Team 2 score', text: '13', x: 970 },
  { ...score, name: 'Team 1 score', text: '6', x: 850 },
  { name: 'Team 2 name', text: 'NOVA', size: 80, x: 1130, y: 32, w: 460, track: 3 },
  { name: 'Team 1 name', text: 'ALPHA', size: 80, x: 330, y: 32, w: 460, track: 3 },
]
