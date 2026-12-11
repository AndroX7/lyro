/**
 * The particle pictures of the weather effects, drawn once into a 4 × 4 atlas (128 px cells):
 *
 *   0 soft flake     1 crystal        2 crystal (fern)   3 small dense flake
 *   4 maple leaf     5 oak leaf       6 ginkgo leaf      7 birch leaf
 *   8 sakura         9 daisy          10 plumeria        11 violet
 *   12 sakura petal  13 white petal   14 bokeh light     15 sparkle
 *
 * Leaves and flowers are drawn facing up, centred, filling about 85 % of their cell.
 */

export const CELL = 128
export const ATLAS = 512

let atlas: HTMLCanvasElement | null = null

export function weatherAtlas(): HTMLCanvasElement {
  if (atlas) return atlas
  atlas = Object.assign(document.createElement('canvas'), { width: ATLAS, height: ATLAS })
  const ctx = atlas.getContext('2d')!
  const cells: ((x: CanvasRenderingContext2D) => void)[] = [
    softFlake, crystal, fern, dense,
    maple, oak, ginkgo, birch,
    sakura, daisy, plumeria, violet,
    sakuraPetal, whitePetal, bokeh, sparkle,
  ]
  cells.forEach((draw, i) => {
    ctx.save()
    ctx.translate((i % 4) * CELL + CELL / 2, Math.floor(i / 4) * CELL + CELL / 2)
    ctx.beginPath()
    ctx.rect(-CELL / 2, -CELL / 2, CELL, CELL)
    ctx.clip()
    draw(ctx)
    ctx.restore()
  })
  return atlas
}

/* ---------- snow ---------- */

function softFlake(x: CanvasRenderingContext2D) {
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 60)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.32, 'rgba(255,255,255,.85)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g
  x.fillRect(-64, -64, 128, 128)
}

function crystal(x: CanvasRenderingContext2D) {
  x.strokeStyle = '#ffffff'
  x.lineCap = 'round'
  x.shadowColor = 'rgba(200,230,255,.95)'
  x.shadowBlur = 10
  x.lineWidth = 5
  for (let i = 0; i < 6; i++) {
    x.rotate(Math.PI / 3)
    x.beginPath()
    x.moveTo(0, 0); x.lineTo(0, -50)
    x.moveTo(0, -28); x.lineTo(-14, -40)
    x.moveTo(0, -28); x.lineTo(14, -40)
    x.moveTo(0, -14); x.lineTo(-8, -20)
    x.moveTo(0, -14); x.lineTo(8, -20)
    x.stroke()
  }
  x.beginPath(); x.arc(0, 0, 7, 0, Math.PI * 2); x.fillStyle = '#ffffff'; x.fill()
}

function fern(x: CanvasRenderingContext2D) {
  x.strokeStyle = '#f4fbff'
  x.lineCap = 'round'
  x.shadowColor = 'rgba(190,225,255,.95)'
  x.shadowBlur = 8
  for (let i = 0; i < 6; i++) {
    x.rotate(Math.PI / 3)
    x.lineWidth = 4
    x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -52); x.stroke()
    x.lineWidth = 2.5
    for (let k = 1; k <= 4; k++) {
      const y = -10 * k, l = 16 - k * 2.5
      x.beginPath(); x.moveTo(0, y); x.lineTo(-l, y - l * 0.7); x.moveTo(0, y); x.lineTo(l, y - l * 0.7); x.stroke()
    }
  }
}

function dense(x: CanvasRenderingContext2D) {
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 30)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.55, 'rgba(255,255,255,.9)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g
  x.beginPath(); x.arc(0, 0, 30, 0, Math.PI * 2); x.fill()
}

/* ---------- leaves ---------- */

function leafFill(x: CanvasRenderingContext2D, stops: [number, string][], r = 56) {
  const g = x.createRadialGradient(-r * 0.2, -r * 0.3, r * 0.1, 0, 0, r)
  for (const [o, c] of stops) g.addColorStop(o, c)
  x.fillStyle = g
  x.fill()
  // a darker rim
  x.lineWidth = 2
  x.strokeStyle = 'rgba(70,20,5,.35)'
  x.stroke()
}

function veins(x: CanvasRenderingContext2D, lines: [number, number, number, number][], color = 'rgba(80,25,5,.45)') {
  x.strokeStyle = color
  x.lineWidth = 2
  x.lineCap = 'round'
  x.beginPath()
  for (const [a, b, c, d] of lines) { x.moveTo(a, b); x.lineTo(c, d) }
  x.stroke()
}

function maple(x: CanvasRenderingContext2D) {
  x.translate(0, 4)
  x.beginPath()
  const N = 240
  for (let i = 0; i <= N; i++) {
    const th = (i / N) * Math.PI * 2
    // five pointed lobes, the bottom one cut short; a fine serrated edge
    let r = 52 * (0.42 + 0.58 * Math.pow(Math.abs(Math.cos(2.5 * th)), 0.7)) + 2.2 * Math.sin(th * 30)
    if (Math.cos(th) > 0.82) r *= 0.45
    const px = Math.sin(th) * r, py = -Math.cos(th) * r
    if (i === 0) x.moveTo(px, py); else x.lineTo(px, py)
  }
  x.closePath()
  leafFill(x, [[0, '#ffcf4a'], [0.45, '#ff6a1f'], [1, '#c4180f']])
  veins(x, [0, 1, 2, 3, 4].map(k => { const th = k * Math.PI * 2 / 5; return [0, 8, Math.sin(th) * 44, -Math.cos(th) * 44] as [number, number, number, number] }))
  veins(x, [[0, 8, 0, 60]], 'rgba(90,30,8,.8)')
}

function oak(x: CanvasRenderingContext2D) {
  x.beginPath()
  const N = 200
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI * 2
    const lobes = 1 + 0.22 * Math.max(0, Math.sin(t * 7))
    const px = Math.sin(t) * 26 * lobes, py = -Math.cos(t) * 54
    if (i === 0) x.moveTo(px, py); else x.lineTo(px, py)
  }
  x.closePath()
  leafFill(x, [[0, '#f6b04a'], [0.5, '#c8641c'], [1, '#7a3410']], 60)
  veins(x, [[0, -50, 0, 58], [0, -24, -20, -34], [0, -24, 20, -34], [0, 0, -22, -8], [0, 0, 22, -8], [0, 24, -18, 18], [0, 24, 18, 18]])
}

function ginkgo(x: CanvasRenderingContext2D) {
  x.translate(0, 18)
  x.beginPath()
  x.moveTo(0, 0)
  for (let i = 0; i <= 60; i++) {
    const a = -1.25 + (i / 60) * 2.5
    // a wavy outer edge with a notch in the middle
    const notch = 1 - 0.22 * Math.exp(-((a * 9) ** 2))
    const r = (48 + 3 * Math.sin(a * 18)) * notch
    x.lineTo(Math.sin(a) * r, -Math.cos(a) * r - 4)
  }
  x.closePath()
  leafFill(x, [[0, '#fff27a'], [0.55, '#f7c21b'], [1, '#d58a0a']], 56)
  x.strokeStyle = 'rgba(150,90,0,.35)'
  x.lineWidth = 1.4
  x.beginPath()
  for (let i = 0; i <= 12; i++) { const a = -1.1 + (i / 12) * 2.2; x.moveTo(0, 0); x.lineTo(Math.sin(a) * 44, -Math.cos(a) * 44 - 4) }
  x.stroke()
  veins(x, [[0, 0, 0, 40]], 'rgba(150,90,0,.8)')
}

function birch(x: CanvasRenderingContext2D) {
  x.beginPath()
  x.moveTo(0, -56)
  x.bezierCurveTo(30, -36, 34, 10, 0, 40)
  x.bezierCurveTo(-34, 10, -30, -36, 0, -56)
  x.closePath()
  leafFill(x, [[0, '#ffd56a'], [0.6, '#f0942a'], [1, '#b35a14']], 56)
  veins(x, [[0, -50, 0, 58], [0, -30, -16, -36], [0, -30, 16, -36], [0, -12, -20, -16], [0, -12, 20, -16], [0, 6, -18, 4], [0, 6, 18, 4], [0, 22, -12, 22], [0, 22, 12, 22]])
}

/* ---------- flowers ---------- */

function petals(x: CanvasRenderingContext2D, n: number, draw: (x: CanvasRenderingContext2D) => void, turn = 0) {
  for (let i = 0; i < n; i++) {
    x.save()
    x.rotate(turn + (i / n) * Math.PI * 2)
    draw(x)
    x.restore()
  }
}

function sakuraPetalPath(x: CanvasRenderingContext2D, len: number, wid: number) {
  x.beginPath()
  x.moveTo(0, 0)
  x.bezierCurveTo(-wid, -len * 0.35, -wid * 0.9, -len * 0.95, -wid * 0.25, -len)
  x.lineTo(0, -len * 0.86) // the notch
  x.lineTo(wid * 0.25, -len)
  x.bezierCurveTo(wid * 0.9, -len * 0.95, wid, -len * 0.35, 0, 0)
  x.closePath()
}

function sakura(x: CanvasRenderingContext2D) {
  petals(x, 5, p => {
    sakuraPetalPath(p, 52, 26)
    const g = p.createLinearGradient(0, 0, 0, -52)
    g.addColorStop(0, '#ff8fb8')
    g.addColorStop(0.5, '#ffc6dc')
    g.addColorStop(1, '#fff0f6')
    p.fillStyle = g
    p.fill()
    p.strokeStyle = 'rgba(214,80,130,.35)'
    p.lineWidth = 1.5
    p.stroke()
  })
  x.fillStyle = '#e0457b'
  x.beginPath(); x.arc(0, 0, 8, 0, Math.PI * 2); x.fill()
  // stamens
  x.fillStyle = '#ffd34d'
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; x.beginPath(); x.arc(Math.cos(a) * 14, Math.sin(a) * 14, 2.6, 0, Math.PI * 2); x.fill() }
}

function daisy(x: CanvasRenderingContext2D) {
  petals(x, 16, p => {
    p.beginPath()
    p.ellipse(0, -30, 8, 24, 0, 0, Math.PI * 2)
    const g = p.createLinearGradient(0, -6, 0, -54)
    g.addColorStop(0, '#eef0ff')
    g.addColorStop(1, '#ffffff')
    p.fillStyle = g
    p.fill()
    p.strokeStyle = 'rgba(150,160,200,.35)'
    p.lineWidth = 1
    p.stroke()
  })
  const g = x.createRadialGradient(-3, -3, 1, 0, 0, 15)
  g.addColorStop(0, '#ffe680')
  g.addColorStop(1, '#f0a400')
  x.fillStyle = g
  x.beginPath(); x.arc(0, 0, 15, 0, Math.PI * 2); x.fill()
}

function plumeria(x: CanvasRenderingContext2D) {
  petals(x, 5, p => {
    p.beginPath()
    p.ellipse(10, -28, 18, 30, 0.5, 0, Math.PI * 2)
    const g = p.createLinearGradient(0, 0, 14, -56)
    g.addColorStop(0, '#ffd23a')
    g.addColorStop(0.35, '#fff4c8')
    g.addColorStop(1, '#ffffff')
    p.fillStyle = g
    p.fill()
    p.strokeStyle = 'rgba(200,170,90,.35)'
    p.lineWidth = 1.2
    p.stroke()
  }, 0.2)
  x.fillStyle = '#f5b400'
  x.beginPath(); x.arc(0, 0, 7, 0, Math.PI * 2); x.fill()
}

function violet(x: CanvasRenderingContext2D) {
  petals(x, 5, p => {
    p.beginPath()
    p.arc(0, -26, 20, 0, Math.PI * 2)
    const g = p.createRadialGradient(0, -14, 2, 0, -26, 22)
    g.addColorStop(0, '#5b2a99')
    g.addColorStop(0.5, '#9b6cf0')
    g.addColorStop(1, '#d6c2ff')
    p.fillStyle = g
    p.fill()
  })
  x.fillStyle = '#ffe16b'
  x.beginPath(); x.arc(0, 0, 7, 0, Math.PI * 2); x.fill()
}

function sakuraPetal(x: CanvasRenderingContext2D) {
  x.translate(0, 26)
  sakuraPetalPath(x, 58, 30)
  const g = x.createLinearGradient(0, 0, 0, -58)
  g.addColorStop(0, '#ff9cc2')
  g.addColorStop(1, '#ffe8f2')
  x.fillStyle = g
  x.fill()
}

function whitePetal(x: CanvasRenderingContext2D) {
  x.beginPath()
  x.ellipse(0, 0, 18, 44, 0, 0, Math.PI * 2)
  const g = x.createLinearGradient(0, 44, 0, -44)
  g.addColorStop(0, '#f2f0ff')
  g.addColorStop(1, '#ffffff')
  x.fillStyle = g
  x.fill()
}

/* ---------- summer light ---------- */

function bokeh(x: CanvasRenderingContext2D) {
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 56)
  g.addColorStop(0, 'rgba(255,252,232,.85)')
  g.addColorStop(0.55, 'rgba(255,236,170,.6)')
  g.addColorStop(0.84, 'rgba(255,244,205,.85)')
  g.addColorStop(1, 'rgba(255,226,150,0)')
  x.fillStyle = g
  x.beginPath(); x.arc(0, 0, 58, 0, Math.PI * 2); x.fill()
}

function sparkle(x: CanvasRenderingContext2D) {
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 40)
  g.addColorStop(0, 'rgba(255,255,240,1)')
  g.addColorStop(0.3, 'rgba(255,240,190,.5)')
  g.addColorStop(1, 'rgba(255,230,160,0)')
  x.fillStyle = g
  x.beginPath(); x.arc(0, 0, 40, 0, Math.PI * 2); x.fill()
  x.fillStyle = 'rgba(255,255,245,.95)'
  for (const r of [0, Math.PI / 2]) {
    x.save(); x.rotate(r)
    x.beginPath(); x.moveTo(0, -60); x.lineTo(4, 0); x.lineTo(0, 60); x.lineTo(-4, 0); x.closePath(); x.fill()
    x.restore()
  }
}
