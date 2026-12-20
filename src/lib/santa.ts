import type { Santa, Weather } from '../types'

/**
 * Winter add-on: Santa's sleigh and reindeer crossing the top of the overlay every `every` seconds,
 * gold glitter and falling stars trailing down behind it to the fall limit.
 *
 * Like the rest of the weather, every frame is a pure function of the clock (nothing is simulated):
 * pass n starts at n × every, and each grain of glitter is born at a fixed moment of its pass with
 * fixed random numbers, so the editor, OBS and exports draw the same thing for the same clock.
 * Drawn in 2D: a few hundred small sprites a frame.
 */

export const santaOn = (w: Weather) => w.season === 'winter' && w.santa.on

/** seconds an export needs to show a whole pass */
export const santaLoop = (w: Weather) => (santaOn(w) ? Math.min(60, Math.max(w.santa.every, w.santa.duration + 2)) : 0)

/** the team, in its own units: the sleigh's back at -70, the lead reindeer's nose at about +330 */
const BACK = 75, FRONT = 340
/** how far the hat and the lead's antlers rise above the runner (plus the tilt) */
const TOP = 125

const rand = (a: number, b: number) => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

const GOLD = ['#fff7d1', '#ffe08a', '#ffc94a', '#f5b03a', '#ffffff']

/* ---------- sprites (made once) ---------- */

let glowSprite: HTMLCanvasElement | null = null
/** a soft gold glow, drawn additively under the stars and the bigger grains */
function glow() {
  if (glowSprite) return glowSprite
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,240,190,1)')
  r.addColorStop(0.18, 'rgba(255,205,90,.75)')
  r.addColorStop(0.5, 'rgba(255,170,40,.18)')
  r.addColorStop(1, 'rgba(255,150,20,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 64, 64)
  return (glowSprite = c)
}

/* ---------- the flight ---------- */

interface Pass { n: number; age: number; flip: boolean }

/** the passes whose sleigh or glitter may be on screen at `clock` */
function passesAt(s: Santa, clock: number, window: number): Pass[] {
  const out: Pass[] = []
  const last = Math.floor(clock / s.every)
  for (let n = last; n >= 0 && n > last - 40; n--) {
    const age = clock - n * s.every
    if (age > window) break
    out.push({ n, age, flip: s.dir === 'rtl' || (s.dir === 'alt' && n % 2 === 1) })
  }
  return out
}

/** where the sleigh is `t` seconds into a pass (and how it tilts): a gentle arc across, bobbing */
function sleighAt(s: Santa, W: number, H: number, k: number, t: number, flip: boolean) {
  const u = t / s.duration
  const x0 = -FRONT * k, x1 = W + BACK * k
  let x = x0 + (x1 - x0) * u
  if (flip) x = W - x
  // never so high that the hat or the antlers are cut off at the top edge
  const y = Math.max(TOP * k, s.height * H - Math.sin(Math.PI * Math.min(1, Math.max(0, u))) * H * 0.035) + Math.sin(t * 2.4) * H * 0.006
  const tilt = -Math.cos(Math.PI * u) * 0.06 + Math.cos(t * 2.4) * 0.015
  return { x, y, tilt: flip ? -tilt : tilt }
}

/** Draw every pass on screen now. */
export function drawSanta(ctx: CanvasRenderingContext2D, W: number, H: number, w: Weather, clock: number) {
  const s = w.santa
  const k = (H / 1080) * s.size * 0.78
  // the slowest grain falls 0.07 H a second: long enough for it to reach the fall limit
  const fallTime = Math.max(0.5, (s.fall - s.height + 0.1) / 0.07)
  const window = s.duration + fallTime
  ctx.save()
  // passes that overlap share one budget of grains, so short gaps never pile up thousands of sprites
  const share = Math.max(1, Math.ceil(window / s.every))
  for (const p of passesAt(s, clock, window)) {
    drawGlitter(ctx, s, W, H, k, p, share)
    if (p.age < s.duration) {
      const at = sleighAt(s, W, H, k, p.age, p.flip)
      drawTeam(ctx, at.x, at.y, at.tilt, k, p.flip, p.age)
    }
  }
  ctx.restore()
}

/* ---------- glitter and falling stars ---------- */

function drawGlitter(ctx: CanvasRenderingContext2D, s: Santa, W: number, H: number, k: number, p: Pass, share: number) {
  if (s.glitter <= 0) return
  const limit = s.fall * H
  if (limit <= s.height * H) return
  const fade = Math.max(H * 0.04, (limit - s.height * H) * 0.25)
  const sg = glow()
  const seed = p.n * 7919
  const dirX = p.flip ? -1 : 1
  // emitted for the whole crossing: about 110 grains and 6 stars a second at full glitter
  const grainRate = Math.min(110 * s.glitter, 1600 / s.duration / share)
  const starRate = Math.min(6 * s.glitter, 90 / s.duration / share)
  ctx.globalCompositeOperation = 'lighter'

  const grains = Math.floor(s.duration * grainRate)
  for (let i = 0; i < grains; i++) {
    const born = (i + rand(seed, i * 3)) / grainRate
    const a = p.age - born
    if (a < 0) break
    const r1 = rand(seed + 1, i), r2 = rand(seed + 2, i), r3 = rand(seed + 3, i), r4 = rand(seed + 4, i)
    const from = sleighAt(s, W, H, k, born, p.flip)
    // from the back of the sleigh, spread a little over its runner
    const x0 = from.x - dirX * (40 + r1 * 45) * k, y0 = from.y + (r2 * 22 - 4) * k
    const vy = H * (0.07 + 0.13 * r3)
    const y = y0 + vy * a + H * 0.012 * a * a
    if (y > limit) continue
    const x = x0 + dirX * W * (0.02 * r4 - 0.008) * a + Math.sin(a * (2 + 3 * r1) + r2 * 6.28) * H * 0.008
    const alpha = Math.min(1, a * 6) * (1 - smooth(limit - fade, limit, y)) * (0.35 + 0.65 * Math.abs(Math.sin(a * (5 + 9 * r2) + r1 * 6.28)))
    if (alpha < 0.02) continue
    const sz = (0.9 + 2.2 * r4 * r4) * k * 1.6
    ctx.globalAlpha = alpha
    if (r4 > 0.72) {
      // the bigger grains glimmer
      const g = sz * 5
      ctx.drawImage(sg, x - g, y - g, g * 2, g * 2)
    }
    ctx.fillStyle = GOLD[Math.floor(r1 * GOLD.length)]
    // a tiny diamond, turning
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(a * (1 + 3 * r3) + r2 * 3)
    ctx.fillRect(-sz / 2, -sz / 2, sz, sz)
    ctx.restore()
  }

  const stars = Math.floor(s.duration * starRate)
  for (let i = 0; i < stars; i++) {
    const born = (i + rand(seed + 9, i)) / starRate
    const a = p.age - born
    if (a < 0) break
    const r1 = rand(seed + 11, i), r2 = rand(seed + 12, i), r3 = rand(seed + 13, i)
    const from = sleighAt(s, W, H, k, born, p.flip)
    const x0 = from.x - dirX * 50 * k, y0 = from.y + 6 * k
    const vx = dirX * W * (-0.05 + 0.1 * r1), vy = H * (0.12 + 0.14 * r2), gy = H * 0.05
    const at = (t: number) => ({ x: x0 + vx * t, y: y0 + vy * t + gy * t * t })
    const head = at(a)
    if (head.y > limit) continue
    const alpha = Math.min(1, a * 4) * (1 - smooth(limit - fade, limit, head.y))
    if (alpha < 0.02) continue
    const tail = at(Math.max(0, a - 0.35))
    // the trail: a gold streak fading out behind the star
    const tr = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y)
    tr.addColorStop(0, 'rgba(255,190,60,0)')
    tr.addColorStop(1, 'rgba(255,225,140,.9)')
    ctx.globalAlpha = alpha
    ctx.strokeStyle = tr
    ctx.lineCap = 'round'
    ctx.lineWidth = 3.2 * k * s.size ** 0.2
    ctx.beginPath()
    ctx.moveTo(tail.x, tail.y)
    ctx.lineTo(head.x, head.y)
    ctx.stroke()
    const R = (9 + 7 * r3) * k * 1.4
    const tw = 0.8 + 0.2 * Math.sin(a * 11 + r1 * 6.28)
    ctx.drawImage(sg, head.x - R * 3, head.y - R * 3, R * 6, R * 6)
    ctx.fillStyle = '#fff3c4'
    star(ctx, head.x, head.y, R * tw, a * (1.5 + 2 * r2) * (r1 > 0.5 ? 1 : -1))
  }
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
}

/** a five-pointed star */
function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  ctx.beginPath()
  for (let j = 0; j < 10; j++) {
    const ang = rot - Math.PI / 2 + (j * Math.PI) / 5
    const rr = j % 2 ? r * 0.42 : r
    ctx.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr)
  }
  ctx.closePath()
  ctx.fill()
}

/* ---------- the sleigh and reindeer ---------- */

/** the whole team at (x, y) (the sleigh's runner), facing right unless flipped */
function drawTeam(ctx: CanvasRenderingContext2D, x: number, y: number, tilt: number, k: number, flip: boolean, t: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(tilt)
  ctx.scale(flip ? -k : k, k)
  const deer = [{ x: 115, y: -26 }, { x: 185, y: -34 }, { x: 255, y: -44 }, { x: 322, y: -56, lead: true }]
  // reins: from Santa's hands to each harness
  ctx.strokeStyle = '#e8c15a'
  ctx.lineWidth = 1.6
  for (const d of deer) {
    ctx.beginPath()
    ctx.moveTo(-2, -44)
    ctx.quadraticCurveTo((d.x - 2) / 2, d.y - 4 + 12, d.x - 18, d.y - 6 + Math.sin(t * 9 + d.x) * 1.5)
    ctx.stroke()
  }
  for (let i = deer.length - 1; i >= 0; i--) reindeer(ctx, deer[i].x, deer[i].y + Math.sin(t * 9 + i * 1.3) * 2.5, t * 9 + i * 1.3, !!deer[i].lead)
  sleigh(ctx, t)
  ctx.restore()
}

function sleigh(ctx: CanvasRenderingContext2D, t: number) {
  // sack of presents behind Santa
  ctx.fillStyle = '#7a4a2a'
  ctx.beginPath()
  ctx.ellipse(-50, -40, 22, 24, -0.25, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#d93a3a'
  ctx.fillRect(-62, -66, 14, 14)
  ctx.fillStyle = '#2f9e5b'
  ctx.fillRect(-48, -70, 16, 18)
  ctx.fillStyle = '#ffd76a'
  ctx.fillRect(-56, -66, 3, 14)
  ctx.fillRect(-41, -70, 3, 18)

  santa(ctx, t)

  // body: a red sleigh with a curled back and a gold trim
  ctx.beginPath()
  ctx.moveTo(-72, -46)
  ctx.bezierCurveTo(-82, -40, -78, -6, -60, -2)
  ctx.lineTo(28, -2)
  ctx.bezierCurveTo(46, -2, 52, -14, 50, -28)
  ctx.bezierCurveTo(49, -34, 42, -34, 40, -28)
  ctx.lineTo(36, -24)
  ctx.lineTo(-40, -24)
  ctx.bezierCurveTo(-52, -24, -56, -36, -62, -44)
  ctx.closePath()
  const g = ctx.createLinearGradient(0, -48, 0, -2)
  g.addColorStop(0, '#e8343a')
  g.addColorStop(1, '#8e1018')
  ctx.fillStyle = g
  ctx.fill()
  ctx.strokeStyle = '#f2c14e'
  ctx.lineWidth = 2.6
  ctx.stroke()
  // a gold swirl on the side
  ctx.beginPath()
  ctx.arc(-20, -13, 6, Math.PI * 0.2, Math.PI * 1.9)
  ctx.moveTo(-14, -13)
  ctx.lineTo(18, -13)
  ctx.stroke()

  // runner, curling up at the front
  ctx.lineWidth = 3
  ctx.strokeStyle = '#e8b53c'
  ctx.beginPath()
  ctx.moveTo(-58, 10)
  ctx.lineTo(40, 10)
  ctx.bezierCurveTo(58, 10, 64, -4, 54, -8)
  ctx.bezierCurveTo(48, -10, 46, -2, 52, -1)
  ctx.stroke()
  ctx.lineWidth = 2.2
  ctx.beginPath()
  for (const sx of [-44, -10, 24]) { ctx.moveTo(sx, -2); ctx.lineTo(sx + 3, 10) }
  ctx.stroke()
}

function santa(ctx: CanvasRenderingContext2D, t: number) {
  // body
  ctx.fillStyle = '#d42a30'
  ctx.beginPath()
  ctx.ellipse(-18, -40, 17, 19, 0.1, 0, Math.PI * 2)
  ctx.fill()
  // belt
  ctx.fillStyle = '#2a1a14'
  ctx.fillRect(-34, -34, 32, 5)
  ctx.fillStyle = '#f2c14e'
  ctx.fillRect(-21, -35, 6, 7)
  // arm reaching for the reins
  ctx.strokeStyle = '#d42a30'
  ctx.lineWidth = 8
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-12, -50)
  ctx.quadraticCurveTo(-4, -46, -3, -44)
  ctx.stroke()
  ctx.fillStyle = '#2a1a14'
  ctx.beginPath()
  ctx.arc(-2, -44, 4, 0, Math.PI * 2)
  ctx.fill()
  // face, beard and hat
  ctx.fillStyle = '#f3c6a5'
  ctx.beginPath()
  ctx.arc(-14, -64, 9, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.moveTo(-24, -64)
  ctx.quadraticCurveTo(-22, -44, -10, -46)
  ctx.quadraticCurveTo(-3, -52, -5, -63)
  ctx.quadraticCurveTo(-14, -58, -24, -64)
  ctx.fill()
  ctx.fillStyle = '#e88a7a'
  ctx.beginPath()
  ctx.arc(-6, -64, 2.4, 0, Math.PI * 2)
  ctx.fill()
  // the hat flaps behind in the wind
  const flap = Math.sin(t * 7) * 3
  ctx.fillStyle = '#d42a30'
  ctx.beginPath()
  ctx.moveTo(-24, -70)
  ctx.quadraticCurveTo(-18, -86, -6, -71)
  ctx.quadraticCurveTo(-26, -82, -40 + flap * 0.3, -76 + flap)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(-41 + flap * 0.3, -76 + flap, 4.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(-15, -70, 11, 3.6, -0.1, 0, Math.PI * 2)
  ctx.fill()
}

/** one reindeer at (x, y), galloping at phase `ph` */
function reindeer(ctx: CanvasRenderingContext2D, x: number, y: number, ph: number, lead: boolean) {
  ctx.save()
  ctx.translate(x, y)
  const s = Math.sin(ph), c = Math.cos(ph)
  ctx.strokeStyle = '#5b3a22'
  ctx.lineCap = 'round'
  ctx.lineWidth = 3.4
  // legs: front pair reaching forward, back pair kicking back, swapping through the gallop
  const leg = (hx: number, hy: number, a: number) => {
    const kx = hx + Math.sin(a) * 9, ky = hy + 10
    ctx.beginPath()
    ctx.moveTo(hx, hy)
    ctx.lineTo(kx, ky)
    ctx.lineTo(kx + Math.sin(a + 0.9) * 8, ky + 9)
    ctx.stroke()
  }
  leg(-14, 4, -0.9 + s * 0.8)
  leg(-10, 4, -0.6 + s * 0.8 + 0.3)
  leg(12, 4, 0.9 - c * 0.8)
  leg(16, 4, 0.6 - c * 0.8 - 0.3)
  // body
  const g = ctx.createLinearGradient(0, -10, 0, 10)
  g.addColorStop(0, '#a8774a')
  g.addColorStop(1, '#6b4426')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.ellipse(0, 0, 24, 10, -0.12, 0, Math.PI * 2)
  ctx.fill()
  // tail
  ctx.fillStyle = '#f2e6d4'
  ctx.beginPath()
  ctx.ellipse(-24, -4, 4, 3, -0.6, 0, Math.PI * 2)
  ctx.fill()
  // harness with a bell
  ctx.strokeStyle = '#c0262d'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(-6, -9)
  ctx.lineTo(-2, 9)
  ctx.stroke()
  ctx.fillStyle = '#f2c14e'
  ctx.beginPath()
  ctx.arc(-1, 9, 2.6, 0, Math.PI * 2)
  ctx.fill()
  // neck and head
  ctx.fillStyle = '#8a5a34'
  ctx.beginPath()
  ctx.moveTo(14, -6)
  ctx.quadraticCurveTo(22, -16, 24, -22)
  ctx.lineTo(31, -20)
  ctx.quadraticCurveTo(28, -8, 22, 2)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(31, -23, 9, 5, 0.35, 0, Math.PI * 2)
  ctx.fill()
  // ear
  ctx.beginPath()
  ctx.ellipse(24, -28, 4, 2, -0.7, 0, Math.PI * 2)
  ctx.fill()
  // antlers
  ctx.strokeStyle = '#d9c19a'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(27, -27); ctx.lineTo(22, -41); ctx.lineTo(15, -46)
  ctx.moveTo(23.5, -37); ctx.lineTo(30, -44)
  ctx.moveTo(21, -42); ctx.lineTo(19, -50)
  ctx.moveTo(29, -27); ctx.lineTo(31, -39); ctx.lineTo(38, -44)
  ctx.stroke()
  // eye
  ctx.fillStyle = '#1a100a'
  ctx.beginPath()
  ctx.arc(31, -25, 1.3, 0, Math.PI * 2)
  ctx.fill()
  // nose: the lead one's glows red
  if (lead) {
    ctx.globalCompositeOperation = 'lighter'
    const r = ctx.createRadialGradient(39, -20, 0, 39, -20, 16)
    r.addColorStop(0, 'rgba(255,80,60,.9)')
    r.addColorStop(1, 'rgba(255,40,30,0)')
    ctx.fillStyle = r
    ctx.fillRect(23, -36, 32, 32)
    ctx.globalCompositeOperation = 'source-over'
  }
  ctx.fillStyle = lead ? '#ff3b30' : '#2a1a14'
  ctx.beginPath()
  ctx.arc(39, -20, lead ? 3.4 : 2.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}
