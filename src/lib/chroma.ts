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

const FRAG = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tex;
uniform vec2 px;
uniform vec2 keyCbCr;
uniform float similarity, smoothness, spill;
const vec4 CB = vec4(-0.100644, -0.338572, 0.439216, 0.501961);
const vec4 CR = vec4(0.439216, -0.398942, -0.040274, 0.501961);
float dist(vec3 c) { return distance(keyCbCr, vec2(dot(c, CB.xyz) + CB.w, dot(c, CR.xyz) + CR.w)); }
void main() {
  vec4 c = texture2D(tex, uv);
  float d = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) d += dist(texture2D(tex, uv + vec2(float(x), float(y)) * px).rgb);
  float base = d / 9.0 - similarity;
  float a = c.a * pow(clamp(base / max(smoothness, 0.0001), 0.0, 1.0), 1.5);
  float s = pow(clamp(base / max(spill, 0.0001), 0.0, 1.0), 1.5);
  float grey = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 rgb = mix(vec3(grey), c.rgb, s);
  gl_FragColor = vec4(rgb * a, a);
}`

interface Gpu {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  loc: Record<'px' | 'keyCbCr' | 'similarity' | 'smoothness' | 'spill', WebGLUniformLocation | null>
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
    const prog = gl.createProgram()!
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, k, v)
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    const u = (n: string) => gl.getUniformLocation(prog, n)
    return { canvas, gl, loc: { px: u('px'), keyCbCr: u('keyCbCr'), similarity: u('similarity'), smoothness: u('smoothness'), spill: u('spill') } }
  } catch {
    return null
  }
}

function keyGpu(g: Gpu, src: CanvasImageSource, w: number, h: number, k: ChromaKey): HTMLCanvasElement | null {
  const { gl, canvas, loc } = g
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
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  return canvas
}

/* ---------- CPU fallback (no box filter) ---------- */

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
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255
    const base = Math.hypot(cb(r, g, b) - kcb, cr(r, g, b) - kcr) - k.similarity
    const a = Math.min(1, Math.max(0, base / sm)) ** 1.5
    const s = Math.min(1, Math.max(0, base / sp)) ** 1.5
    const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b
    d[i] = (grey + (r - grey) * s) * 255
    d[i + 1] = (grey + (g - grey) * s) * 255
    d[i + 2] = (grey + (b - grey) * s) * 255
    d[i + 3] *= a
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

/* ---------- public ---------- */

/** Still images are keyed once per setting and kept; video/animation frames are keyed every time. */
const still = new WeakMap<object, { sig: string; canvas: HTMLCanvasElement }>()

/**
 * Remove the key colour from `src`. The returned canvas is reused by the next call (except for
 * cached still images), so draw it right away.
 */
export function applyKey(src: CanvasImageSource, k: ChromaKey): CanvasImageSource {
  const { w, h } = sourceSize(src)
  if (!w || !h) return src
  const cacheable = src instanceof HTMLImageElement
  const sig = `${k.color}|${k.similarity}|${k.smoothness}|${k.spill}`
  if (cacheable) {
    const hit = still.get(src)
    if (hit?.sig === sig) return hit.canvas
  }
  if (gpu === undefined) gpu = initGpu()
  const out = (gpu && keyGpu(gpu, src, w, h, k)) || keyCpu(src, w, h, k)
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
