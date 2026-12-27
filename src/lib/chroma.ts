import type { ChromaKey } from '../types'

/**
 * Green-screen removal, the same maths as OBS's Chroma Key filter: distance from the key colour
 * in the CbCr plane (3×3 box filtered), a soft edge, and spill reduction that desaturates what is
 * left of the key colour. Runs on the GPU (WebGL) with a CPU fallback.
 * The result is a canvas that can be drawn like any other image source.
 */

export const DEFAULT_KEY: ChromaKey = { color: '#00ff00', similarity: 0.4, smoothness: 0.08, spill: 0.1 }

const hexRgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]

// BT.709-ish CbCr, as in OBS
const cb = (r: number, g: number, b: number) => -0.100644 * r - 0.338572 * g + 0.439216 * b + 0.501961
const cr = (r: number, g: number, b: number) => 0.439216 * r - 0.398942 * g - 0.040274 * b + 0.501961

/**
 * Starting settings for a screen colour. A dull screen colour sits close to white/grey in CbCr,
 * so the thresholds shrink with how saturated it is (pure green gives roughly OBS's defaults).
 */
export function keyDefaults(color: string): ChromaKey {
  const [r, g, b] = hexRgb(color)
  const strength = Math.hypot(cb(r, g, b) - 0.501961, cr(r, g, b) - 0.501961)
  const round = (v: number) => Math.round(v * 1000) / 1000
  return { color, similarity: round(Math.min(0.4, Math.max(0.05, strength * 0.7))), smoothness: round(Math.max(0.02, strength * 0.15)), spill: 0.1 }
}

export function sourceSize(src: CanvasImageSource): { w: number; h: number } {
  if (src instanceof HTMLImageElement) return { w: src.naturalWidth, h: src.naturalHeight }
  if (src instanceof HTMLVideoElement) return { w: src.videoWidth, h: src.videoHeight }
  if (typeof VideoFrame !== 'undefined' && src instanceof VideoFrame) return { w: src.displayWidth, h: src.displayHeight }
  const s = src as { width: number | SVGAnimatedLength; height: number | SVGAnimatedLength }
  return { w: typeof s.width === 'number' ? s.width : s.width.baseVal.value, h: typeof s.height === 'number' ? s.height : s.height.baseVal.value }
}

/* ---------- GPU ---------- */

const VERT = `
attribute vec2 p;
varying vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`

/*
 * On top of OBS's maths, thin bright details (white logos, lines, small text, hair) are kept: the 3×3
 * average would read a 1–2 px white line on green as mostly green and remove it, and its soft edge with
 * it. So (1) a pixel clearly unlike the key keeps its own distance, not the average; (2) a pixel brighter
 * than the screen and paler than it is read as a mix of the key colour and a neutral colour (in CbCr a
 * mix sits on the line from the key to the grey centre), its share of the neutral colour being its
 * opacity, and the key colour is taken back out of it (no green fringe). Shadows and wrinkles in the
 * screen are darker, hot spots more saturated: neither is touched. (3) Video keeps colour at half
 * resolution, so a thin line's colour is smeared with the screen's while its brightness stays sharp:
 * brighter than the screen with its colour even a little off, its share of white comes from the brightness.
 */
const FRAG = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tex;
uniform vec2 px;
uniform vec2 keyCbCr;
uniform vec3 keyRgb;
uniform float similarity, smoothness, spill, fine;
const vec4 CB = vec4(-0.100644, -0.338572, 0.439216, 0.501961);
const vec4 CR = vec4(0.439216, -0.398942, -0.040274, 0.501961);
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
vec2 cbcr(vec3 c) { return vec2(dot(c, CB.xyz) + CB.w, dot(c, CR.xyz) + CR.w); }
float dist(vec3 c) { return distance(keyCbCr, cbcr(c)); }
void main() {
  vec4 c = texture2D(tex, uv);
  float d = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) d += dist(texture2D(tex, uv + vec2(float(x), float(y)) * px).rgb);
  d /= 9.0;
  float own = dist(c.rgb);
  if (fine > 0.5 && own > similarity + smoothness) d = max(d, own);
  float base = d - similarity;
  float a = c.a * pow(clamp(base / max(smoothness, 0.0001), 0.0, 1.0), 1.5);
  float s = pow(clamp(base / max(spill, 0.0001), 0.0, 1.0), 1.5);
  vec3 rgb = mix(vec3(dot(c.rgb, LUM)), c.rgb, s) * a;
  // a mix of the key and a neutral colour: how much of the key is in it (1 = all key, 0 = none)
  vec2 dir = keyCbCr - CB.w;
  float strength = length(dir);
  if (fine > 0.5 && strength > 0.05) {
    float k = dot(cbcr(c.rgb) - CB.w, dir) / (strength * strength);
    float y = dot(c.rgb, LUM), yk = dot(keyRgb, LUM);
    float uc = smoothstep(0.02, 0.08, y - yk) * clamp((1.0 - k - 0.15) / 0.7, 0.0, 1.0);
    // video keeps colour at half resolution (H.264 4:2:0, worse once shrunk): a thin light line's colour
    // is smeared with the screen's, its brightness is not. Brighter than the screen, and its colour even a
    // little off the screen's: its share of white, from the brightness
    float uy = clamp((y - yk - 0.06) / max(1.0 - yk - 0.06, 0.05), 0.0, 1.0) * (1.0 - smoothstep(0.9, 0.98, k));
    float u = c.a * max(uc, uy);
    // its own colour, neutral: the screen's brightness taken back out (premultiplied)
    vec3 un = vec3(clamp(y - (1.0 - u) * yk, 0.0, u));
    float w = smoothstep(-0.04, 0.04, u - a);
    rgb = mix(rgb, un, w);
    a = mix(a, u, w);
  }
  gl_FragColor = vec4(rgb, a);
}`

/**
 * Black-screen removal (effects filmed on black: sparks, frost, smoke…): what is brighter shows, black
 * goes, and the colour is un-multiplied so it looks like a Screen blend, glow included. `lo` crushes
 * the near-black noise of compressed video, `soft` is how gradually it comes in above that.
 */
const LUMA = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tex;
uniform float lo, soft;
void main() {
  vec4 c = texture2D(tex, uv);
  float m = max(c.r, max(c.g, c.b));
  float k = smoothstep(lo, lo + max(soft, 0.0001), m) * c.a;
  gl_FragColor = vec4(c.rgb * k, m * k);
}`

interface Gpu {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  prog: WebGLProgram
  loc: Record<'px' | 'keyCbCr' | 'keyRgb' | 'similarity' | 'smoothness' | 'spill' | 'fine', WebGLUniformLocation | null>
  luma: WebGLProgram | null
  lumaLoc: Record<'lo' | 'soft', WebGLUniformLocation | null>
}

let gpu: Gpu | null | undefined

function initGpu(): Gpu | null {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false })
    if (!gl) return null
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
      return s
    }
    const link = (frag: string) => {
      const prog = gl.createProgram()!
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT))
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, frag))
      gl.bindAttribLocation(prog, 0, 'p') // both programs share the one quad
      gl.linkProgram(prog)
      return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null
    }
    const prog = link(FRAG)
    if (!prog) return null
    let luma: WebGLProgram | null = null
    try { luma = link(LUMA) } catch { /* black-screen removal falls back to the CPU */ }
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, k, v)
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    const u = (n: string) => gl.getUniformLocation(prog, n)
    const lu = (n: string) => (luma ? gl.getUniformLocation(luma, n) : null)
    return {
      canvas, gl, prog, loc: { px: u('px'), keyCbCr: u('keyCbCr'), keyRgb: u('keyRgb'), similarity: u('similarity'), smoothness: u('smoothness'), spill: u('spill'), fine: u('fine') },
      luma, lumaLoc: { lo: lu('lo'), soft: lu('soft') },
    }
  } catch {
    return null
  }
}

function keyGpu(g: Gpu, src: CanvasImageSource, w: number, h: number, k: ChromaKey): HTMLCanvasElement | null {
  const { gl, canvas, loc } = g
  gl.useProgram(g.prog)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  gl.viewport(0, 0, w, h)
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource)
  } catch {
    return null
  }
  const [r, gg, b] = hexRgb(k.color)
  gl.uniform2f(loc.px, 1 / w, 1 / h)
  gl.uniform2f(loc.keyCbCr, cb(r, gg, b), cr(r, gg, b))
  gl.uniform1f(loc.similarity, k.similarity)
  gl.uniform1f(loc.smoothness, k.smoothness)
  gl.uniform1f(loc.spill, k.spill)
  gl.uniform3f(loc.keyRgb, r, gg, b)
  gl.uniform1f(loc.fine, k.fine === false ? 0 : 1)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  return canvas
}

function lumaGpu(g: Gpu, src: CanvasImageSource, w: number, h: number, k: LumaKey): HTMLCanvasElement | null {
  const { gl, canvas } = g
  if (!g.luma) return null
  gl.useProgram(g.luma)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  gl.viewport(0, 0, w, h)
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource)
  } catch {
    return null
  }
  gl.uniform1f(g.lumaLoc.lo, k.threshold)
  gl.uniform1f(g.lumaLoc.soft, k.softness)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  return canvas
}

/* ---------- CPU fallback (no box filter: each pixel's own distance) ---------- */

let cpu: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null

function keyCpu(src: CanvasImageSource, w: number, h: number, k: ChromaKey): HTMLCanvasElement {
  if (!cpu) {
    const canvas = document.createElement('canvas')
    cpu = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! }
  }
  const { canvas, ctx } = cpu
  canvas.width = w
  canvas.height = h
  ctx.drawImage(src, 0, 0, w, h)
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  const [kr, kg, kb] = hexRgb(k.color)
  const kcb = cb(kr, kg, kb), kcr = cr(kr, kg, kb)
  const sm = Math.max(k.smoothness, 1e-4), sp = Math.max(k.spill, 1e-4)
  // thin bright details kept (see FRAG): a pale, bright mix of the key and a neutral colour
  const fine = k.fine !== false
  const dcb = kcb - 0.501961, dcr = kcr - 0.501961, str2 = dcb * dcb + dcr * dcr
  const keyLum = 0.2126 * kr + 0.7152 * kg + 0.0722 * kb
  const smooth = (e0: number, e1: number, v: number) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, ca = d[i + 3] / 255
    const pcb = cb(r, g, b), pcr = cr(r, g, b)
    const base = Math.hypot(pcb - kcb, pcr - kcr) - k.similarity
    let a = ca * Math.min(1, Math.max(0, base / sm)) ** 1.5
    const s = Math.min(1, Math.max(0, base / sp)) ** 1.5
    const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b
    // premultiplied, as the GPU path
    let pr = (grey + (r - grey) * s) * a, pg = (grey + (g - grey) * s) * a, pb = (grey + (b - grey) * s) * a
    if (fine && str2 > 0.0025) {
      const kk = ((pcb - 0.501961) * dcb + (pcr - 0.501961) * dcr) / str2
      const uc = smooth(0.02, 0.08, grey - keyLum) * Math.min(1, Math.max(0, (1 - kk - 0.15) / 0.7))
      const uy = Math.min(1, Math.max(0, (grey - keyLum - 0.06) / Math.max(1 - keyLum - 0.06, 0.05))) * (1 - smooth(0.9, 0.98, kk))
      const u = ca * Math.max(uc, uy)
      const w = smooth(-0.04, 0.04, u - a)
      if (w > 0) {
        const un = Math.min(u, Math.max(0, grey - (1 - u) * keyLum))
        pr += (un - pr) * w; pg += (un - pg) * w; pb += (un - pb) * w
        a += (u - a) * w
      }
    }
    // putImageData takes straight colour
    const inv = a > 0 ? 255 / a : 0
    d[i] = pr * inv; d[i + 1] = pg * inv; d[i + 2] = pb * inv
    d[i + 3] = a * 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

function lumaCpu(src: CanvasImageSource, w: number, h: number, k: LumaKey): HTMLCanvasElement {
  if (!cpu) {
    const canvas = document.createElement('canvas')
    cpu = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! }
  }
  const { canvas, ctx } = cpu
  canvas.width = w
  canvas.height = h
  ctx.drawImage(src, 0, 0, w, h)
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  const lo = k.threshold * 255, soft = Math.max(k.softness * 255, 0.01)
  for (let i = 0; i < d.length; i += 4) {
    const m = Math.max(d[i], d[i + 1], d[i + 2])
    const t = Math.min(1, Math.max(0, (m - lo) / soft)), s = t * t * (3 - 2 * t)
    // putImageData takes straight colour: the un-multiplied colour (rgb / m) at alpha m × s
    const a = (m / 255) * s * (d[i + 3] / 255)
    if (m > 0) { d[i] = (d[i] * 255) / m; d[i + 1] = (d[i + 1] * 255) / m; d[i + 2] = (d[i + 2] * 255) / m }
    d[i + 3] = a * 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

/* ---------- public ---------- */

/** removal of a black screen: below `threshold` (0..1 brightness) is gone, fading in over `softness` */
export interface LumaKey { threshold: number; softness: number }
export const DEFAULT_LUMA: LumaKey = { threshold: 0.06, softness: 0.12 }

/** Remove the black from `src` (see LUMA). The returned canvas is shared: draw it right away. */
export function applyLumaKey(src: CanvasImageSource, k: LumaKey): CanvasImageSource {
  const { w, h } = sourceSize(src)
  if (!w || !h) return src
  if (gpu === undefined) gpu = initGpu()
  return (gpu && lumaGpu(gpu, src, w, h, k)) || lumaCpu(src, w, h, k)
}

/** Still images are keyed once per setting and kept; video/animation frames are keyed every time. */
const still = new WeakMap<object, { sig: string; canvas: HTMLCanvasElement }>()
/**
 * A video's last keyed frame: the screen redraws faster than most videos advance (60 vs 30 fps), and
 * a paused video never does, so the same frame is not uploaded and keyed again.
 */
const moving = new WeakMap<HTMLVideoElement, { sig: string; time: number; canvas: HTMLCanvasElement }>()

/**
 * Remove the key colour from `src`. The returned canvas is reused by the next call (except for
 * cached still images), so draw it right away. `maxW` × `maxH`: the size it is drawn at (moving sources
 * are keyed no larger).
 */
export function applyKey(src: CanvasImageSource, k: ChromaKey, maxW = Infinity, maxH = Infinity): CanvasImageSource {
  const size = sourceSize(src)
  if (!size.w || !size.h) return src
  const cacheable = src instanceof HTMLImageElement
  // a moving source is keyed at the size it is drawn at, never larger: a 4K video shown on a 1080p
  // canvas is keyed at 1080p (the GPU samples the full frame down), a quarter of the work and memory
  // per frame; still pictures are keyed once at full size and kept
  const fit = cacheable ? 1 : Math.min(1, maxW / size.w, maxH / size.h)
  const w = Math.max(1, Math.round(size.w * fit)), h = Math.max(1, Math.round(size.h * fit))
  const sig = `${k.color}|${k.similarity}|${k.smoothness}|${k.spill}|${k.fine !== false}`
  if (cacheable) {
    const hit = still.get(src)
    if (hit?.sig === sig) return hit.canvas
  }
  const video = src instanceof HTMLVideoElement ? src : null
  if (video) {
    const hit = moving.get(video)
    if (hit && hit.sig === sig && hit.time === video.currentTime && hit.canvas.width === w && hit.canvas.height === h) return hit.canvas
  }
  if (gpu === undefined) gpu = initGpu()
  const out = (gpu && keyGpu(gpu, src, w, h, k)) || keyCpu(src, w, h, k)
  if (video) {
    const canvas = moving.get(video)?.canvas ?? document.createElement('canvas')
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(out, 0, 0)
    moving.set(video, { sig, time: video.currentTime, canvas })
    return canvas
  }
  if (!cacheable) return out
  // keep a copy: the GPU/CPU canvas is shared
  const copy = still.get(src)?.canvas ?? document.createElement('canvas')
  copy.width = w
  copy.height = h
  const ctx = copy.getContext('2d')!
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(out, 0, 0)
  still.set(src, { sig, canvas: copy })
  return copy
}

/**
 * Guess the screen colour: the most common strongly-coloured colour along the image border.
 * Falls back to pure green.
 */
export function guessKeyColor(src: CanvasImageSource): string {
  try {
    const n = 48
    const c = document.createElement('canvas')
    c.width = c.height = n
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(src, 0, 0, n, n)
    const d = ctx.getImageData(0, 0, n, n).data
    const bins = new Map<number, { n: number; r: number; g: number; b: number }>()
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (x > 2 && x < n - 3 && y > 2 && y < n - 3) continue
      const i = (y * n + x) * 4
      const r = d[i], g = d[i + 1], b = d[i + 2]
      if (d[i + 3] < 200 || Math.max(r, g, b) - Math.min(r, g, b) < 60) continue // skip transparent / grey
      const key = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5)
      const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
      bin.n++; bin.r += r; bin.g += g; bin.b += b
      bins.set(key, bin)
    }
    const best = [...bins.values()].sort((a, b) => b.n - a.n)[0]
    if (!best) return DEFAULT_KEY.color
    const hex = (v: number) => Math.round(v / best.n).toString(16).padStart(2, '0')
    return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`
  } catch {
    return DEFAULT_KEY.color
  }
}
