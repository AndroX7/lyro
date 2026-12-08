import { useEffect, useMemo, useRef } from 'react'
import type { Asset, Doc, Layer } from '../types'
import { drawScene } from '../lib/render'
import { newFrameLayer, newImageLayer, newTextLayer } from '../lib/layers'
import { defaultAnim } from '../lib/anim'
import { drawPortrait, makeDoc, prefersReducedMotion } from '../docs/kit'
import { THEMES, type Theme } from './themes'

/**
 * The hero scene: a stream screen (16:9) and a phone (9:16, for TikTok) floating in 3D (plain
 * WebGL). Their pictures are live Lyro overlays drawn every frame by the real renderer, so what a
 * visitor types in the hero appears on both screens, animations and all.
 */

/* ---------- pictures used by the overlays ---------- */

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, ctx: c.getContext('2d')! }
}

/** A stylised game scene behind the overlay. */
function gameScene(theme: Theme, w: number, h: number) {
  const { c, ctx } = canvas(w, h)
  const [a, b, d] = THEMES[theme].sky
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, a); g.addColorStop(0.6, b); g.addColorStop(1, d)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = 'rgba(255,255,255,.75)'
  for (let i = 0; i < 70; i++) { ctx.globalAlpha = Math.random() * 0.7; ctx.fillRect(Math.random() * w, Math.random() * h * 0.55, 2, 2) }
  ctx.globalAlpha = 1
  for (const [k, col] of [[0.62, 'rgba(0,0,0,.35)'], [0.74, 'rgba(0,0,0,.55)']] as const) {
    ctx.fillStyle = col
    ctx.beginPath(); ctx.moveTo(0, h)
    for (let x = 0; x <= w; x += 10) ctx.lineTo(x, h * k - Math.sin(x / w * 7 + k * 9) * h * 0.05 - Math.sin(x / w * 19) * h * 0.015)
    ctx.lineTo(w, h); ctx.fill()
  }
  // HUD: minimap + crosshair
  const m = Math.min(w, h) * 0.16
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2
  ctx.beginPath(); ctx.roundRect(w - m - 24, h - m - 24, m, m, 10); ctx.stroke()
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fill()
  ctx.beginPath(); ctx.moveTo(w / 2 - 12, h * 0.42); ctx.lineTo(w / 2 + 12, h * 0.42); ctx.moveTo(w / 2, h * 0.42 - 12); ctx.lineTo(w / 2, h * 0.42 + 12); ctx.stroke()
  return c
}

function barImage(theme: Theme, w: number, h: number) {
  const { c, ctx } = canvas(w, h)
  const [x, y] = THEMES[theme].bar
  ctx.fillStyle = 'rgba(10,9,20,.82)'
  ctx.beginPath(); ctx.roundRect(0, 0, w, h, 16); ctx.fill()
  const g = ctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, x); g.addColorStop(1, y)
  ctx.fillStyle = g
  ctx.beginPath(); ctx.roundRect(0, 0, 12, h, [16, 0, 0, 16]); ctx.fill()
  ctx.fillRect(12, h - 5, w - 24, 5)
  return c
}

function badgeImage(color: string) {
  const { c, ctx } = canvas(170, 60)
  ctx.fillStyle = color
  ctx.beginPath(); ctx.roundRect(2, 2, 166, 56, 28); ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath(); ctx.arc(32, 30, 8, 0, Math.PI * 2); ctx.fill()
  ctx.font = '800 26px Inter'; ctx.textBaseline = 'middle'
  ctx.fillText('LIVE', 52, 31)
  return c
}

/** The overlays shown on the two screens. */
function overlays(theme: Theme, title: string, sub: string): { wide: Doc; tall: Doc } {
  const T = THEMES[theme]
  const text = (title || ' ').toUpperCase()
  const anim = (type: Parameters<typeof defaultAnim>[0], delay: number, duration?: number) => ({ ...defaultAnim(type), delay, ...(duration ? { duration } : {}) })
  const fx = { lower: { anim: null, loop: 2.2 } }
  const wideLayers: Layer[] = [
    newImageLayer({ assetId: 'badge', x: 1070, y: 36, w: 170, h: 60, group: 'lower', anim: anim('pop', 1.4, 0.5) }, 0),
    newTextLayer({ text: sub || ' ', font: 'Inter', weight: 600, size: 28, lh: 1.2, w: 640, x: 330, y: 618, align: 'left', c1: '#d6d9e0', group: 'lower', anim: anim('typewriter', 0.85, 1.1) }, 1),
    newTextLayer({ text, font: T.font, weight: T.weight, size: 66, lh: 1.05, w: 700, x: 328, y: 546, align: 'left', fill: 'gradient', c1: T.c1, c2: T.c2, glow: true, glowC: T.glow, glowB: 18, group: 'lower', anim: anim('wipe', 0.35, 0.6) }, 2),
    newImageLayer({ assetId: 'bar', x: 300, y: 530, w: 760, h: 140, group: 'lower', anim: anim('fly-left', 0.1, 0.7) }, 3),
    newFrameLayer({ assetId: 'photo', x: 46, y: 470, w: 230, h: 230, border: true, borderC: T.bar[1], borderW: 7, group: 'lower', anim: anim('pop', 0, 0.55) }, 4),
  ]
  const tallLayers: Layer[] = [
    newImageLayer({ assetId: 'badge', x: 36, y: 60, w: 170, h: 60, group: 'lower', anim: anim('pop', 1.4, 0.5) }, 0),
    newTextLayer({ text: sub || ' ', font: 'Inter', weight: 600, size: 30, lh: 1.2, w: 660, x: 30, y: 870, align: 'center', c1: '#d6d9e0', group: 'lower', anim: anim('typewriter', 0.85, 1.1) }, 1),
    newTextLayer({ text, font: T.font, weight: T.weight, size: 74, lh: 1.05, w: 700, x: 10, y: 770, align: 'center', fill: 'gradient', c1: T.c1, c2: T.c2, glow: true, glowC: T.glow, glowB: 20, group: 'lower', anim: anim('wipe', 0.35, 0.6) }, 2),
    newFrameLayer({ assetId: 'photo', x: 190, y: 330, w: 340, h: 340, border: true, borderC: T.bar[1], borderW: 9, group: 'lower', anim: anim('zoom', 0, 0.6) }, 3),
  ]
  return {
    wide: makeDoc(1280, 720, wideLayers, { groups: { lower: 'Lower third' }, groupFx: fx }),
    tall: makeDoc(720, 1280, tallLayers, { groups: { lower: 'Lower third' }, groupFx: fx }),
  }
}

/* ---------- matrices ---------- */

type M = Float32Array
const mul = (a: M, b: M) => {
  const o = new Float32Array(16)
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0
    for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]
    o[i * 4 + j] = s
  }
  return o
}
const perspective = (fov: number, aspect: number, n: number, f: number) => {
  const t = 1 / Math.tan(fov / 2)
  return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0])
}
const translate = (x: number, y: number, z: number) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1])
const rotX = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]) }
const rotY = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]) }
const rotZ = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) }
const apply = (m: M, x: number, y: number, z: number) => {
  const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], W = m[3] * x + m[7] * y + m[11] * z + m[15]
  return [X / W, Y / W, W] as const
}

/* ---------- shader: rounded devices, glass cards and soft floor shadows ---------- */

const VS = `
precision mediump float;
attribute vec2 p;
uniform mat4 mvp;
uniform vec2 hs;
varying vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = mvp * vec4(p * hs, 0.0, 1.0); }`

const FS = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tex;
uniform vec2 hs;
uniform float radius, bezel, alpha, mode, sheen;
uniform vec3 rim;
void main() {
  if (mode > 1.5) { // floor shadow
    float d = length((uv - 0.5) * 2.0);
    float a = smoothstep(1.0, 0.0, d);
    gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * 0.55 * alpha);
    return;
  }
  vec2 sz = hs * 2.0;
  vec2 pp = (uv - 0.5) * sz;
  vec2 b = hs - radius;
  float d = length(max(abs(pp) - b, 0.0)) - radius;
  float a = 1.0 - smoothstep(-0.006, 0.006, d);
  vec2 cuv = (uv - 0.5) * sz / (sz - 2.0 * bezel) + 0.5;
  vec4 c = texture2D(tex, clamp(cuv, 0.0, 1.0));
  if (mode > 0.5) { // glass card: premultiplied texture with its own alpha, plus a thin lit edge
    float edge = smoothstep(-0.012, 0.0, d) * 0.9 * a;
    gl_FragColor = vec4(c.rgb * a + rim * edge, max(c.a * a, edge)) * alpha;
    return;
  }
  // device: screen inside a bezel with a lit rim
  vec3 bz = vec3(0.055, 0.06, 0.075) + rim * smoothstep(-0.018, 0.0, d) * 0.55;
  vec3 col = mix(c.rgb, bz, smoothstep(-0.003, 0.003, d + bezel));
  // moving glass reflection
  float s = uv.x * 0.8 + (1.0 - uv.y) * 0.6 - sheen;
  col += vec3(1.0) * 0.08 * smoothstep(0.18, 0.0, abs(s)) * step(d + bezel, 0.0);
  col += vec3(1.0) * 0.03 * (1.0 - uv.y);
  gl_FragColor = vec4(col * a * alpha, a * alpha);
}`

function cardTexture(icon: string, title: string, sub: string, color: string) {
  const { c, ctx } = canvas(512, 216)
  ctx.fillStyle = 'rgba(16,18,24,.78)'
  ctx.beginPath(); ctx.roundRect(0, 0, 512, 216, 40); ctx.fill()
  const g = ctx.createRadialGradient(80, 40, 0, 80, 40, 300)
  g.addColorStop(0, color + '55'); g.addColorStop(1, 'transparent')
  ctx.fillStyle = g; ctx.fill()
  ctx.fillStyle = color + '33'
  ctx.beginPath(); ctx.roundRect(36, 52, 112, 112, 28); ctx.fill()
  ctx.fillStyle = color
  ctx.font = '800 60px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(icon, 92, 110)
  ctx.textAlign = 'left'
  ctx.fillStyle = '#f1f2f5'; ctx.font = '800 44px Inter'
  ctx.fillText(title, 176, 92)
  ctx.fillStyle = '#9097a3'; ctx.font = '500 30px Inter'
  ctx.fillText(sub, 176, 140)
  return c
}

interface Props {
  theme: Theme
  title: string
  sub: string
  /** bump to restart the overlay animation */
  replay: number
}

const ASSET_IDS = ['photo', 'bar', 'badge'] as const

export function StudioScene({ theme, title, sub, replay }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const chipsRef = useRef<(HTMLDivElement | null)[]>([])
  const live = useRef({ wide: null as Doc | null, tall: null as Doc | null, assets: null as Record<string, Asset> | null, bgWide: null as HTMLCanvasElement | null, bgTall: null as HTMLCanvasElement | null, start: 0, dirty: true })
  const docs = useMemo(() => overlays(theme, title, sub), [theme, title, sub])

  useEffect(() => { live.current.wide = docs.wide; live.current.tall = docs.tall; live.current.dirty = true }, [docs])
  useEffect(() => { live.current.start = performance.now() }, [replay, theme])

  // pictures for the current theme (waits for the fonts they use)
  useEffect(() => {
    let alive = true
    const T = THEMES[theme]
    // fonts get a short head start; text layers redraw every frame anyway once they arrive
    const fonts = Promise.all([document.fonts.load('800 26px Inter'), document.fonts.load(`${T.weight} 66px "${T.font}"`), document.fonts.load('600 28px Inter')]).catch(() => {})
    void Promise.race([fonts, new Promise(r => setTimeout(r, 800))]).then(async () => {
      const pics: Record<(typeof ASSET_IDS)[number], HTMLCanvasElement> = { photo: drawPortrait(480, 480), bar: barImage(theme, 760, 140), badge: badgeImage(T.badge) }
      const entries = await Promise.all(ASSET_IDS.map(async id => {
        const img = new Image()
        img.src = pics[id].toDataURL()
        await img.decode().catch(() => {})
        return [id, { id, name: id, blob: new Blob(), url: img.src, img }] as const
      }))
      if (!alive) return
      const L = live.current
      L.assets = Object.fromEntries(entries)
      L.bgWide = gameScene(theme, 1280, 720)
      L.bgTall = gameScene(theme, 720, 1280)
      L.start = performance.now() // play the entrance once there is something to show
      L.dirty = true
    })
    return () => { alive = false }
  }, [theme])

  useEffect(() => {
    const el = canvasRef.current!
    const gl = el.getContext('webgl', { premultipliedAlpha: true, antialias: true, alpha: true })
    if (!gl) { el.parentElement?.classList.add('failed'); return }
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s }
    const prog = gl.createProgram()!
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS))
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('Lyro hero scene: WebGL program failed', gl.getProgramInfoLog(prog), ...gl.getAttachedShaders(prog)!.map(x => gl.getShaderInfoLog(x)))
      el.parentElement?.classList.add('failed')
      return
    }
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const pl = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(pl)
    gl.vertexAttribPointer(pl, 2, gl.FLOAT, false, 0, 0)
    const u = (n: string) => gl.getUniformLocation(prog, n)
    const U = { mvp: u('mvp'), half: u('hs'), radius: u('radius'), bezel: u('bezel'), alpha: u('alpha'), mode: u('mode'), sheen: u('sheen'), rim: u('rim'), tex: u('tex') }
    gl.uniform1i(U.tex, 0)

    const makeTex = () => {
      const t = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([12, 12, 18, 255]))
      return t
    }
    const texWide = makeTex(), texTall = makeTex(), blank = makeTex()
    const cards = [
      { tex: makeTex(), src: () => cardTexture('T', 'Live text', 'type it, it’s on air', '#ffb547') },
      { tex: makeTex(), src: () => cardTexture('◎', 'Frames', 'photos fit the shape', '#4da3ff') },
      { tex: makeTex(), src: () => cardTexture('✦', 'Animate', '10 entrances · loops', '#c084fc') },
    ]
    const uploadCards = () => {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      for (const c of cards) { gl.bindTexture(gl.TEXTURE_2D, c.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c.src()) }
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    }
    uploadCards()
    void document.fonts.load('800 44px Inter').then(uploadCards, () => {})

    const wideCanvas = document.createElement('canvas'), tallCanvas = document.createElement('canvas')
    wideCanvas.width = 1280; wideCanvas.height = 720; tallCanvas.width = 720; tallCanvas.height = 1280
    const wctx = wideCanvas.getContext('2d')!, tctx = tallCanvas.getContext('2d')!

    const reduced = prefersReducedMotion()
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
    const drag = { on: false, x: 0, y: 0, yaw: 0, pitch: 0, vy: 0, vp: 0 }
    const host = el.parentElement!
    const onMove = (e: PointerEvent) => {
      const r = host.getBoundingClientRect()
      pointer.tx = ((e.clientX - r.left) / r.width - 0.5) * 2
      pointer.ty = ((e.clientY - r.top) / r.height - 0.5) * 2
      if (drag.on) {
        const ny = (e.clientX - drag.x) / 300, np = (e.clientY - drag.y) / 400
        drag.vy = ny - drag.yaw; drag.vp = np - drag.pitch
        drag.yaw = ny; drag.pitch = np
      }
    }
    const onDown = (e: PointerEvent) => { drag.on = true; drag.x = e.clientX - drag.yaw * 300; drag.y = e.clientY - drag.pitch * 400; host.setPointerCapture(e.pointerId) }
    const onUp = () => { drag.on = false }
    addEventListener('pointermove', onMove, { passive: true })
    host.addEventListener('pointerdown', onDown)
    addEventListener('pointerup', onUp)

    let visible = true
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting })
    io.observe(el)

    const t0 = performance.now()
    let raf = 0, lastUpload = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      if (!visible || document.hidden) return
      const L = live.current
      const t = reduced ? 3 : (now - t0) / 1000

      // redraw the overlays at ~30 fps (every frame is wasted on a texture this size)
      if (L.assets && L.wide && L.tall && (now - lastUpload > 33 || L.dirty)) {
        lastUpload = now
        L.dirty = false
        const at = reduced ? 3 : (now - L.start) / 1000
        drawScene(wctx, L.wide, L.bgWide, L.assets, { t: at })
        drawScene(tctx, L.tall, L.bgTall, L.assets, { t: at })
        gl.bindTexture(gl.TEXTURE_2D, texWide); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, wideCanvas)
        gl.bindTexture(gl.TEXTURE_2D, texTall); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tallCanvas)
      }

      const dpr = Math.min(2, devicePixelRatio || 1)
      const w = Math.round(el.clientWidth * dpr), h = Math.round(el.clientHeight * dpr)
      if (!w || !h) return
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h }
      gl.viewport(0, 0, w, h)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

      pointer.x += (pointer.tx - pointer.x) * 0.05
      pointer.y += (pointer.ty - pointer.y) * 0.05
      if (!drag.on) {
        drag.yaw += drag.vy; drag.pitch += drag.vp
        drag.vy *= 0.92; drag.vp *= 0.92
        drag.yaw *= 0.97; drag.pitch *= 0.97 // spring back to the composed view
      }
      const scroll = Math.min(1, scrollY / innerHeight)
      const aspect = w / h
      const narrow = aspect < 1.4
      const proj = perspective(narrow ? 0.7 : 0.62, aspect, 0.1, 60)
      // stacked layouts show the scene below the fold, so scrolling must not push it away
      const dolly = narrow ? 0 : scroll
      const yaw = pointer.x * 0.18 + drag.yaw + (reduced ? 0 : Math.sin(t * 0.25) * 0.04)
      const pitch = 0.1 + pointer.y * 0.08 + drag.pitch + dolly * 0.25
      const view = mul(translate(narrow ? -0.6 : 0.2, narrow ? 0.05 : 0.0, -(narrow ? 6.9 : 6.4) - dolly * 2.2), mul(rotX(pitch), rotY(yaw)))
      const vp = mul(proj, view)
      const bob = (k: number) => (reduced ? 0 : Math.sin(t * 0.9 + k) * 0.05)

      type Item = { m: M; half: [number, number]; radius: number; bezel: number; mode: number; tex: WebGLTexture; rim: [number, number, number]; alpha: number; sheen: number }
      const items: Item[] = []
      const floor = -1.35
      const sheen = ((t * 0.12) % 1.6) - 0.3
      // stream screen
      const screenM = mul(translate(-0.45, 0.12 + bob(0), 0), mul(rotY(0.3), rotX(-0.04)))
      // phone
      const phoneM = mul(translate(1.75, -0.12 + bob(1.7), 0.75), mul(rotY(-0.42), rotZ(0.03)))
      items.push({ m: mul(translate(-0.45, floor, 0.1), rotX(-Math.PI / 2)), half: [1.9, 0.55], radius: 0, bezel: 0, mode: 2, tex: blank, rim: [0, 0, 0], alpha: 1, sheen: 0 })
      items.push({ m: mul(translate(1.75, floor, 0.8), rotX(-Math.PI / 2)), half: [0.65, 0.35], radius: 0, bezel: 0, mode: 2, tex: blank, rim: [0, 0, 0], alpha: 1, sheen: 0 })
      items.push({ m: screenM, half: [1.6, 0.9], radius: 0.07, bezel: 0.035, mode: 0, tex: texWide, rim: [1, 0.55, 0.32], alpha: 1, sheen })
      items.push({ m: phoneM, half: [0.46, 0.82], radius: 0.11, bezel: 0.03, mode: 0, tex: texTall, rim: [0.55, 0.62, 1], alpha: 1, sheen: sheen - 0.2 })
      const orbit = [[-2.35, 0.95, 0.75], [-2.05, -0.95, 1.05], [0.75, 1.32, 0.6]]
      cards.forEach((c, i) => {
        const [x, y, z] = orbit[i]
        items.push({ m: mul(translate(x + (reduced ? 0 : Math.sin(t * 0.5 + i) * 0.06), y + bob(i * 2.1) * 1.6, z), rotY(0.35 - i * 0.12)), half: [0.5, 0.21], radius: 0.07, bezel: 0, mode: 1, tex: c.tex, rim: [0.35, 0.37, 0.42], alpha: 1, sheen: 0 })
      })
      // back to front
      const depth = (m: M) => apply(mul(vp, m), 0, 0, 0)[2]
      items.sort((a, b) => depth(b.m) - depth(a.m))
      for (const it of items) {
        const mvp = mul(vp, it.m)
        gl.uniformMatrix4fv(U.mvp, false, mvp)
        gl.uniform2f(U.half, it.half[0], it.half[1])
        gl.uniform1f(U.radius, it.radius)
        gl.uniform1f(U.bezel, it.bezel)
        gl.uniform1f(U.mode, it.mode)
        gl.uniform1f(U.alpha, it.alpha)
        gl.uniform1f(U.sheen, it.sheen)
        gl.uniform3fv(U.rim, it.rim)
        gl.bindTexture(gl.TEXTURE_2D, it.tex)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }

      // chips pinned to the screens' top corners
      const pin = (i: number, m: M, x: number, y: number) => {
        const chip = chipsRef.current[i]
        if (!chip) return
        const [cx, cy] = apply(mul(vp, m), x, y, 0)
        chip.style.transform = `translate(${((cx * 0.5 + 0.5) * el.clientWidth).toFixed(1)}px, ${((0.5 - cy * 0.5) * el.clientHeight).toFixed(1)}px)`
      }
      pin(0, screenM, -1.6, 0.9)
      pin(1, phoneM, 0.46, 0.82)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf); io.disconnect()
      removeEventListener('pointermove', onMove); host.removeEventListener('pointerdown', onDown); removeEventListener('pointerup', onUp)
    }
  }, [])

  return (
    <div className="studio" aria-label="Live preview of a Lyro overlay on a stream screen and a phone" role="img">
      <canvas ref={canvasRef} />
      <div className="studio-chip a" ref={el => { chipsRef.current[0] = el }}><i />OBS Browser Source · 16:9</div>
      <div className="studio-chip b" ref={el => { chipsRef.current[1] = el }}><i />TikTok LIVE Studio · 9:16</div>
    </div>
  )
}
