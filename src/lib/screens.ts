import type { Asset, ChromaKey, KeyScreen, ScreenFit, ScreenQuad } from '../types'
import { sourceSize } from './chroma'
import { assetFrame } from './media'

/**
 * Screen replacement: the green screens of a keyed picture (a studio background with three TVs…)
 * are found one by one, and each can show its own image, GIF or video, warped in perspective onto
 * the screen's four corners. The replacement is drawn *under* the keyed picture, so whatever stands
 * in front of a screen (chairs, a desk, people) stays in front of it.
 *
 * Detection runs once (when asked), on a small copy of the picture; drawing is one WebGL pass per
 * screen into a canvas the size of the screens' bounding box. Still pictures are cached, so only
 * screens showing a video or GIF cost anything per frame.
 */

export const MAX_SCREENS = 8
export const FITS: { id: ScreenFit; label: string; hint: string }[] = [
  { id: 'cover', label: 'Fill', hint: 'Fills the screen, cropping what sticks out' },
  { id: 'contain', label: 'Fit', hint: 'Shows all of it, black bars where the shape differs' },
  { id: 'stretch', label: 'Stretch', hint: 'Stretched to the screen\'s corners' },
]

export const newScreen = (quad: ScreenQuad, n: number): KeyScreen => ({
  id: 'K' + crypto.randomUUID().replace(/-/g, '').slice(0, 8), name: `Screen ${n}`, quad, assetId: '', fit: 'cover', opacity: 1,
})

/** A screen in the middle of the picture, for adding one by hand. */
export const centerQuad = (): ScreenQuad => [[0.35, 0.3], [0.65, 0.3], [0.65, 0.7], [0.35, 0.7]]

/* ---------- perspective ---------- */

type M3 = [number, number, number, number, number, number, number, number, number]

/** Homography taking the unit square (0,0) (1,0) (1,1) (0,1) to the quad's corners TL TR BR BL. */
export function squareToQuad(q: ScreenQuad): M3 {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3
  let g = 0, h = 0
  if (Math.abs(sx) > 1e-12 || Math.abs(sy) > 1e-12) {
    const den = dx1 * dy2 - dx2 * dy1 || 1e-12
    g = (sx * dy2 - dx2 * sy) / den
    h = (dx1 * sy - sx * dy1) / den
  }
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1]
}

export function invert3(m: M3): M3 | null {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-12) return null
  const k = 1 / det
  return [A * k, -(b * i - c * h) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, -(a * f - c * d) * k, C * k, -(a * h - b * g) * k, (a * e - b * d) * k]
}

/** A quad usable for warping: four corners, convex, not collapsed. */
export function quadOk(q: ScreenQuad): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = q[i], [bx, by] = q[(i + 1) % 4], [cx, cy] = q[(i + 2) % 4]
    const z = (bx - ax) * (cy - by) - (by - ay) * (cx - bx)
    if (Math.abs(z) < 1e-9) return false
    if (!sign) sign = Math.sign(z)
    else if (Math.sign(z) !== sign) return false
  }
  return true
}

/** Roughly how wide / tall the screen really is: the average of its opposite edges. */
function quadAspect(q: ScreenQuad, w: number, h: number) {
  const d = (a: number, b: number) => Math.hypot((q[a][0] - q[b][0]) * w, (q[a][1] - q[b][1]) * h)
  return (d(0, 1) + d(3, 2)) / Math.max(1e-6, d(0, 3) + d(1, 2))
}

/* ---------- drawing (WebGL) ---------- */

const VS = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`
const FS = `
precision highp float;
uniform sampler2D tex;
uniform vec3 r0, r1, r2;
uniform vec2 origin;
uniform float height;
uniform vec4 fit;
uniform float contain, alpha;
// a sliver past the edges is filled too, so no see-through gap is left where the key's soft edge begins
const float BLEED = 0.012;
void main() {
  vec3 P = vec3(vec2(gl_FragCoord.x, height - gl_FragCoord.y) + origin, 1.0);
  float w = dot(r2, P);
  vec2 uv = vec2(dot(r0, P), dot(r1, P)) / w;
  if (w <= 0.0 || uv.x < -BLEED || uv.x > 1.0 + BLEED || uv.y < -BLEED || uv.y > 1.0 + BLEED) discard;
  vec2 m = (uv - 0.5) * fit.xy + 0.5;
  if (contain > 0.5 && (m.x < 0.0 || m.x > 1.0 || m.y < 0.0 || m.y > 1.0)) { gl_FragColor = vec4(0.0, 0.0, 0.0, alpha); return; }
  gl_FragColor = texture2D(tex, clamp(m, 0.0, 1.0)) * alpha;
}`

type U = 'r0' | 'r1' | 'r2' | 'origin' | 'height' | 'fit' | 'contain' | 'alpha'
interface Gl { canvas: HTMLCanvasElement; gl: WebGLRenderingContext; u: Record<U, WebGLUniformLocation | null>; tex: WebGLTexture[]; srcs: (CanvasImageSource | null)[] }
let glState: Gl | null | undefined

function initGl(): Gl | null {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false })
    if (!gl) return null
    const sh = (t: number, s: string) => {
      const o = gl.createShader(t)!
      gl.shaderSource(o, s); gl.compileShader(o)
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) ?? 'shader')
      return o
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const names: U[] = ['r0', 'r1', 'r2', 'origin', 'height', 'fit', 'contain', 'alpha']
    const u = Object.fromEntries(names.map(n => [n, gl.getUniformLocation(prog, n)])) as Gl['u']
    return { canvas, gl, u, tex: [], srcs: [] }
  } catch {
    return null
  }
}

function texture(g: Gl, i: number, src: CanvasImageSource) {
  const { gl } = g
  if (!g.tex[i]) {
    const t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    g.tex[i] = t
    g.srcs[i] = null
  }
  gl.bindTexture(gl.TEXTURE_2D, g.tex[i])
  // a video's element stays the same while its picture changes: upload it every time
  if (g.srcs[i] !== src || src instanceof HTMLVideoElement) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource)
    g.srcs[i] = src
  }
}

/** finished drawings of screens that show still pictures only, by what they show */
const stills = new Map<string, HTMLCanvasElement>()
const ids = new WeakMap<object, number>()
let nextId = 1
const idOf = (o: object) => { let n = ids.get(o); if (!n) { n = nextId++; ids.set(o, n) } return n }

/** Screens with a picture or video to show, with what to draw for each right now. */
function live(key: ChromaKey | null | undefined, assets: Record<string, Asset>, frames?: Record<string, CanvasImageSource>) {
  const out: { s: KeyScreen; a: Asset; src: CanvasImageSource }[] = []
  for (const s of key?.screens ?? []) {
    const a = s.assetId ? assets[s.assetId] : undefined
    if (!a || s.opacity <= 0 || !quadOk(s.quad)) continue
    out.push({ s, a, src: frames?.[a.id] ?? assetFrame(a) })
  }
  return out
}

/** Whether any of the key's screens shows a video or animation (so the picture keeps changing). */
export const screensMove = (key: ChromaKey | null | undefined, assets: Record<string, Asset>) =>
  !!key?.screens?.some(s => !!assets[s.assetId]?.media)

/**
 * Draw the screens' replacements of a keyed picture that is drawn at (x, y, w, h): call it right
 * before drawing the keyed picture itself, which then covers everything that isn't screen.
 */
export function drawScreens(ctx: CanvasRenderingContext2D, key: ChromaKey | null | undefined, x: number, y: number, w: number, h: number, assets: Record<string, Asset>, frames?: Record<string, CanvasImageSource>) {
  const list = live(key, assets, frames)
  if (!list.length || w <= 0 || h <= 0) return
  // the screens' bounding box, inside the picture
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const { s } of list) for (const [px, py] of s.quad) { x0 = Math.min(x0, px * w); y0 = Math.min(y0, py * h); x1 = Math.max(x1, px * w); y1 = Math.max(y1, py * h) }
  const pad = 4
  x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad))
  x1 = Math.min(Math.ceil(w), Math.ceil(x1 + pad)); y1 = Math.min(Math.ceil(h), Math.ceil(y1 + pad))
  const bw = x1 - x0, bh = y1 - y0
  if (bw <= 0 || bh <= 0) return
  // capped resolution: a huge canvas costs more than it shows
  const k = Math.min(1, 4096 / Math.max(bw, bh))
  const cw = Math.max(1, Math.round(bw * k)), ch = Math.max(1, Math.round(bh * k))
  const still = list.every(({ a, src }) => !a.media && !(src instanceof HTMLVideoElement))
  const sig = still ? `${cw}x${ch}|${w}x${h}|${x0},${y0}|` + list.map(({ s, src }) => `${s.quad.flat().join(',')}:${s.fit}:${s.opacity}:${idOf(src as object)}`).join(';') : ''
  const hit = still ? stills.get(sig) : undefined
  let out: HTMLCanvasElement | null = hit ?? null
  if (!out) {
    out = render(list, w, h, x0, y0, cw, ch, k)
    if (out && still) {
      const copy = document.createElement('canvas')
      copy.width = cw; copy.height = ch
      copy.getContext('2d')!.drawImage(out, 0, 0)
      if (stills.size >= 12) stills.delete(stills.keys().next().value!)
      stills.set(sig, copy)
      out = copy
    }
  }
  if (!out) return
  ctx.save()
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(out, x + x0, y + y0, bw, bh)
  ctx.restore()
}

/** Warp every screen into the shared canvas (cw × ch, showing the picture's box from x0, y0 at scale k). */
function render(list: ReturnType<typeof live>, w: number, h: number, x0: number, y0: number, cw: number, ch: number, k: number): HTMLCanvasElement | null {
  if (glState === undefined) glState = initGl()
  const g = glState
  if (!g) return cpuRender(list, w, h, x0, y0, cw, ch, k)
  const { gl, canvas, u } = g
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch
  gl.viewport(0, 0, cw, ch)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  list.forEach(({ s, src }, i) => {
    const { w: mw, h: mh } = sourceSize(src)
    if (!mw || !mh) return
    // corners in this canvas' pixels
    const q = s.quad.map(([px, py]) => [(px * w - x0) * k, (py * h - y0) * k]) as ScreenQuad
    const inv = invert3(squareToQuad(q))
    if (!inv) return
    try { texture(g, i, src) } catch { return }
    gl.uniform3f(u.r0, inv[0], inv[1], inv[2])
    gl.uniform3f(u.r1, inv[3], inv[4], inv[5])
    gl.uniform3f(u.r2, inv[6], inv[7], inv[8])
    gl.uniform2f(u.origin, 0, 0)
    gl.uniform1f(u.height, ch)
    const [fx, fy] = fitScale(s.fit, mw / mh, quadAspect(s.quad, w, h))
    gl.uniform4f(u.fit, fx, fy, 0, 0)
    gl.uniform1f(u.contain, s.fit === 'contain' ? 1 : 0)
    gl.uniform1f(u.alpha, s.opacity)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  })
  return canvas
}

/** How the media's 0..1 coordinates scale around the centre for a screen of aspect `screen`. */
function fitScale(fit: ScreenFit, media: number, screen: number): [number, number] {
  if (fit === 'stretch') return [1, 1]
  const r = screen / media
  if (fit === 'cover') return r < 1 ? [r, 1] : [1, 1 / r]
  return r < 1 ? [1, 1 / r] : [r, 1]
}

/** No WebGL: an affine (two-triangle) approximation in 2D. Edges are right, perspective is not. */
let cpuCanvas: HTMLCanvasElement | null = null
function cpuRender(list: ReturnType<typeof live>, w: number, h: number, x0: number, y0: number, cw: number, ch: number, k: number) {
  cpuCanvas ??= document.createElement('canvas')
  const c = cpuCanvas
  c.width = cw; c.height = ch
  const ctx = c.getContext('2d')!
  for (const { s, src } of list) {
    const { w: mw, h: mh } = sourceSize(src)
    if (!mw || !mh) continue
    const q = s.quad.map(([px, py]) => [(px * w - x0) * k, (py * h - y0) * k])
    ctx.globalAlpha = s.opacity
    for (const [a, b, d, ua, ub, ud] of [[0, 1, 3, [0, 0], [mw, 0], [0, mh]], [2, 3, 1, [mw, mh], [0, mh], [mw, 0]]] as const) {
      ctx.save()
      ctx.beginPath(); ctx.moveTo(q[a][0], q[a][1]); ctx.lineTo(q[b][0], q[b][1]); ctx.lineTo(q[d][0], q[d][1]); ctx.closePath(); ctx.clip()
      // the affine map taking the media triangle to the screen triangle
      const [u0, v0] = ua, [u1, v1] = ub, [u2, v2] = ud
      const den = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0)
      const m11 = ((q[b][0] - q[a][0]) * (v2 - v0) - (q[d][0] - q[a][0]) * (v1 - v0)) / den
      const m12 = ((q[d][0] - q[a][0]) * (u1 - u0) - (q[b][0] - q[a][0]) * (u2 - u0)) / den
      const m21 = ((q[b][1] - q[a][1]) * (v2 - v0) - (q[d][1] - q[a][1]) * (v1 - v0)) / den
      const m22 = ((q[d][1] - q[a][1]) * (u1 - u0) - (q[b][1] - q[a][1]) * (u2 - u0)) / den
      ctx.transform(m11, m21, m12, m22, q[a][0] - m11 * u0 - m12 * v0, q[a][1] - m21 * u0 - m22 * v0)
      ctx.drawImage(src, 0, 0, mw, mh)
      ctx.restore()
    }
  }
  return c
}

/* ---------- detection ---------- */

const hexRgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
const cbOf = (r: number, g: number, b: number) => -0.100644 * r - 0.338572 * g + 0.439216 * b + 0.501961
const crOf = (r: number, g: number, b: number) => 0.439216 * r - 0.398942 * g - 0.040274 * b + 0.501961

/** Small deterministic random numbers, so detecting twice gives the same screens. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

interface Line { a: number; b: number }

/**
 * Find the separate screens of the key colour in `src` and the four corners of each, in 0..1 of the
 * picture, ordered left to right (Screen 1, 2, 3…).
 *
 * Each screen is a connected patch of key colour. Its sides are fitted as straight lines (RANSAC) on
 * the patch's edge pixels, keeping only lines with all of the patch on their inside, so the top of a
 * chair standing in front of a screen is not mistaken for the screen's bottom edge. A side with no
 * straight edge left (hidden behind something) is taken parallel to the opposite side through the
 * patch's farthest pixel. The corners are where the four sides meet, so corners hidden behind
 * something are still found.
 */
export function detectScreens(src: CanvasImageSource, key: ChromaKey): ScreenQuad[] {
  const { w: sw, h: sh } = sourceSize(src)
  if (!sw || !sh) return []
  const k = Math.min(1, 640 / Math.max(sw, sh))
  const W = Math.max(8, Math.round(sw * k)), H = Math.max(8, Math.round(sh * k))
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(src, 0, 0, W, H)
  const px = ctx.getImageData(0, 0, W, H).data
  // key-coloured pixels: where the key would make the picture (mostly) see-through
  const [kr, kg, kb] = hexRgb(key.color)
  const kcb = cbOf(kr, kg, kb), kcr = crOf(kr, kg, kb)
  const limit = key.similarity + key.smoothness * 0.5
  const mask = new Uint8Array(W * H)
  for (let i = 0, j = 0; j < mask.length; i += 4, j++) {
    if (px[i + 3] < 128) continue
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255
    if (Math.hypot(cbOf(r, g, b) - kcb, crOf(r, g, b) - kcr) < limit) mask[j] = 1
  }
  // connected patches (4-neighbour flood fill)
  const label = new Int32Array(W * H)
  const stack = new Int32Array(W * H)
  const comps: { pts: Int32Array; n: number; x0: number; y0: number; x1: number; y1: number; cx: number; cy: number }[] = []
  let next = 0
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue
    next++
    let top = 0, n = 0
    stack[top++] = s; label[s] = next
    const pts: number[] = []
    let x0 = W, y0 = H, x1 = 0, y1 = 0, sx = 0, sy = 0
    while (top) {
      const p = stack[--top]
      const x = p % W, y = (p - x) / W
      pts.push(p); n++; sx += x; sy += y
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = next; stack[top++] = p - 1 }
      if (x < W - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = next; stack[top++] = p + 1 }
      if (y > 0 && mask[p - W] && !label[p - W]) { label[p - W] = next; stack[top++] = p - W }
      if (y < H - 1 && mask[p + W] && !label[p + W]) { label[p + W] = next; stack[top++] = p + W }
    }
    // specks, thin glints and reflections are not screens
    if (n < W * H * 0.003 || x1 - x0 < W * 0.03 || y1 - y0 < H * 0.03) continue
    comps.push({ pts: Int32Array.from(pts), n, x0, y0, x1: x1 + 1, y1: y1 + 1, cx: sx / n, cy: sy / n })
  }
  comps.sort((a, b) => b.n - a.n)
  const picked = comps.slice(0, MAX_SCREENS)
  picked.sort((a, b) => (Math.abs(a.cx - b.cx) > W * 0.04 ? a.cx - b.cx : a.cy - b.cy))
  const quads: ScreenQuad[] = []
  picked.forEach((cmp, ci) => {
    const id = label[cmp.pts[0]]
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && label[y * W + x] === id
    // edge pixels, by the side they face; points sit on the pixel's outer edge
    const side: Record<'top' | 'bottom' | 'left' | 'right', [number, number][]> = { top: [], bottom: [], left: [], right: [] }
    for (const p of cmp.pts) {
      const x = p % W, y = (p - x) / W
      if (!inside(x, y - 1)) side.top.push([x + 0.5, y])
      if (!inside(x, y + 1)) side.bottom.push([x + 0.5, y + 1])
      if (!inside(x - 1, y)) side.left.push([y + 0.5, x]) // left / right: stored as (y, x), fitted as x = a·y + b
      if (!inside(x + 1, y)) side.right.push([y + 0.5, x + 1])
    }
    // all of the patch, in the same (along, across) form per side, to check a line has it all inside
    const pix = (s: 'top' | 'bottom' | 'left' | 'right', p: number): [number, number] => {
      const x = p % W, y = (p - x) / W
      return s === 'top' ? [x + 0.5, y] : s === 'bottom' ? [x + 0.5, y + 1] : s === 'left' ? [y + 0.5, x] : [y + 0.5, x + 1]
    }
    const fit = (s: 'top' | 'bottom' | 'left' | 'right'): Line | null => {
      const pts = side[s]
      if (pts.length < 6) return null
      const span = s === 'top' || s === 'bottom' ? cmp.x1 - cmp.x0 : cmp.y1 - cmp.y0
      const outward = s === 'top' || s === 'left' ? -1 : 1
      const rand = rng(1234 + ci * 7 + s.length)
      const tol = 1.25
      const cands: { l: Line; n: number }[] = []
      for (let it = 0; it < 260; it++) {
        const p = pts[Math.floor(rand() * pts.length)], q = pts[Math.floor(rand() * pts.length)]
        if (Math.abs(q[0] - p[0]) < span * 0.08) continue
        const a = (q[1] - p[1]) / (q[0] - p[0])
        if (Math.abs(a) > 0.8) continue
        const b = p[1] - a * p[0]
        let n = 0
        for (const r of pts) if (Math.abs(r[1] - (a * r[0] + b)) <= tol) n++
        cands.push({ l: { a, b }, n })
      }
      cands.sort((u, v) => v.n - u.n)
      const tried: Line[] = []
      for (const { l, n } of cands.slice(0, 40)) {
        if (n < Math.max(6, span * 0.12)) break
        if (tried.some(t => Math.abs(t.a - l.a) < 0.02 && Math.abs(t.b - l.b) < 2)) continue
        tried.push(l)
        // least squares on its inliers
        let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0
        for (const r of pts) if (Math.abs(r[1] - (l.a * r[0] + l.b)) <= tol) { sx += r[0]; sy += r[1]; sxx += r[0] * r[0]; sxy += r[0] * r[1]; m++ }
        const den = m * sxx - sx * sx
        const a = Math.abs(den) > 1e-9 ? (m * sxy - sx * sy) / den : l.a
        const line = { a, b: (sy - a * sx) / m }
        // the patch must be (almost) all on the inside: else it is something standing in front
        let out = 0
        for (const p of cmp.pts) {
          const [u, v] = pix(s, p)
          if ((v - (line.a * u + line.b)) * outward > 2.5) out++
        }
        if (out <= cmp.n * 0.004) return line
      }
      return null
    }
    // a side with no straight edge of its own: parallel to the opposite one, through the farthest pixel
    const extreme = (s: 'top' | 'bottom' | 'left' | 'right', a: number): Line => {
      const outward = s === 'top' || s === 'left' ? -1 : 1
      let best = -Infinity
      for (const p of cmp.pts) { const [u, v] = pix(s, p); best = Math.max(best, (v - a * u) * outward) }
      return { a, b: best * outward }
    }
    let T = fit('top'), B = fit('bottom'), L = fit('left'), R = fit('right')
    T ??= extreme('top', B?.a ?? 0); B ??= extreme('bottom', T.a)
    L ??= extreme('left', R?.a ?? 0); R ??= extreme('right', L.a)
    // y = a·x + b (top / bottom) meets x = a·y + b (left / right)
    const meet = (h: Line, v: Line): [number, number] => {
      const x = (v.a * h.b + v.b) / (1 - v.a * h.a || 1e-9)
      return [x, h.a * x + h.b]
    }
    let q: ScreenQuad = [meet(T, L), meet(T, R), meet(B, R), meet(B, L)]
    const area = Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1] }, 0)) / 2
    const sane = quadOk(q) && area >= cmp.n * 0.9 && area <= Math.max(cmp.n * 6, (cmp.x1 - cmp.x0) * (cmp.y1 - cmp.y0) * 2.5)
      && q.every(([x, y]) => x > -W * 0.25 && x < W * 1.25 && y > -H * 0.25 && y < H * 1.25)
    if (!sane) q = [[cmp.x0, cmp.y0], [cmp.x1, cmp.y0], [cmp.x1, cmp.y1], [cmp.x0, cmp.y1]]
    const r4 = (v: number) => Math.round(v * 10000) / 10000
    quads.push(q.map(([x, y]) => [r4(x / W), r4(y / H)]) as ScreenQuad)
  })
  return quads
}
