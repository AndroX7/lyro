import splatterUrl from '../assets/fx/splatter.png'
import gore1Url from '../assets/fx/gore1.png'
import gore2Url from '../assets/fx/gore2.png'
import claw1Url from '../assets/fx/claw1.png'
import claw2Url from '../assets/fx/claw2.png'
import claw3Url from '../assets/fx/claw3.png'

/**
 * Real 3D for the blood splatter and the hook-counter claw marks, rendered
 * with WebGL2 into sprites that the 2D renderer then only copies: the editor, exports and OBS keep
 * one canvas pipeline, and a frame costs a few drawImage calls.
 *
 *  - blood art (splatter, claws; baked by scripts/bake-fx.mjs from ../asset): each map holds the
 *    paint's brightness, its painted highlights, a height field and coverage. The shader rebuilds the
 *    surface normals from the height and lights it as wet blood (diffuse from the top-left, a sharp
 *    glint, fresnel rim, lighter where thin), recoloured with the effect colour. Claws below III are
 *    lit as white paint instead.
 *
 * Cost: a sprite is lit once per look (art, size bucket, colour, variant) and cached under a pixel
 * budget (least recently used dropped first); sizes snap to steps of √2 so resizing a layer does not
 * re-render on every pixel. Without WebGL2 (some OBS setups) the art is drawn flat, tinted in 2D;
 * until it has loaded, callers draw the 2D fallbacks in blood3d.ts.
 */

export type ArtName = 'splatter' | 'gore1' | 'gore2' | 'claw1' | 'claw2' | 'claw3'
type Asset = ArtName
const URLS: Record<Asset, string> = { splatter: splatterUrl, gore1: gore1Url, gore2: gore2Url, claw1: claw1Url, claw2: claw2Url, claw3: claw3Url }

/* ---------- loading the art ---------- */

const images: Partial<Record<Asset, HTMLImageElement>> = {}
let loading: Promise<void> | null = null
const readyListeners = new Set<() => void>()

/** Load the art (once). Resolves when it is decoded; a file that fails just keeps its fallback. */
export function ensureFxAssets(): Promise<void> {
  if (loading) return loading
  if (typeof Image === 'undefined') return (loading = Promise.resolve())
  loading = Promise.all(Object.entries(URLS).map(async ([k, url]) => {
    const img = new Image()
    img.src = url
    try { await img.decode(); images[k as Asset] = img } catch { /* stays on the fallback */ }
  })).then(() => { for (const f of readyListeners) f() })
  return loading
}
/** `f` runs once the art is ready (the editor and OBS redraw then); returns an unsubscribe */
export function onFxReady(f: () => void) { readyListeners.add(f); return () => { readyListeners.delete(f) } }
export const artReady = (name: Asset) => !!images[name]
/** the loaded art (for measuring it), or null */
export const artImage = (name: Asset) => images[name] ?? null
if (typeof window !== 'undefined') void ensureFxAssets()

/* ---------- WebGL ---------- */

let gl: WebGL2RenderingContext | null | undefined
let glCanvas: HTMLCanvasElement
let quad: WebGLBuffer | null = null
const textures = new Map<Asset, WebGLTexture>()
type Prog = { prog: WebGLProgram; loc: Record<string, WebGLUniformLocation | null> }
const programs: Record<string, Prog | null> = {}

function context(): WebGL2RenderingContext | null {
  if (gl !== undefined) return gl
  gl = null
  if (typeof document === 'undefined') return gl
  try {
    glCanvas = document.createElement('canvas')
    const g = glCanvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false })
    if (!g) return gl
    quad = g.createBuffer()
    g.bindBuffer(g.ARRAY_BUFFER, quad)
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW)
    // a lost context (GPU reset) is rebuilt on the next render; cached sprites are plain canvases and survive
    glCanvas.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = undefined; textures.clear(); for (const k in programs) delete programs[k] })
    gl = g
  } catch { gl = null }
  return gl
}

function texture(name: Asset): WebGLTexture | null {
  const g = gl!, img = images[name]
  if (!img) return null
  let t = textures.get(name)
  if (t) return t
  t = g.createTexture()!
  g.bindTexture(g.TEXTURE_2D, t)
  // the maps are data, not colour: no premultiplying, no colour management
  g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL, g.NONE)
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, img)
  g.generateMipmap(g.TEXTURE_2D)
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR)
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR)
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE)
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE)
  textures.set(name, t)
  return t
}

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`

/** blood art lit as a wet 3D surface, or as white paint (claws below III) */
const PAINT = `#version 300 es
precision highp float;
uniform sampler2D uMap;
uniform vec2 uSize;     // output pixels
uniform vec2 uTex;      // map pixels
uniform vec3 uColor;
uniform float uDepth;   // height of the surface, in map pixels
uniform float uRot;     // variants: the art turns under a fixed light
uniform float uFlip;
uniform int uMode;      // 0 blood, 1 white
out vec4 o;

vec2 mapUv(vec2 q) {
  q -= .5;
  q.x *= uFlip;
  float c = cos(uRot), s = sin(uRot);
  return vec2(c * q.x - s * q.y, s * q.x + c * q.y) + .5;
}
vec4 tap(vec2 uv) { return any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.))) ? vec4(0.) : texture(uMap, uv); }

void main() {
  vec2 q = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) / uSize;
  vec2 uv = mapUv(q);
  vec4 m = tap(uv);
  if (m.a < .004) { o = vec4(0.); return; }
  // normal from the height field, one output pixel apart, in map pixels (screen space, y down)
  vec2 ex = mapUv(q + vec2(1. / uSize.x, 0.)) - uv, ey = mapUv(q + vec2(0., 1. / uSize.y)) - uv;
  float hx = tap(uv + ex).b - tap(uv - ex).b;
  float hy = tap(uv + ey).b - tap(uv - ey).b;
  float sx = max(length(ex * uTex), 1e-3), sy = max(length(ey * uTex), 1e-3);
  vec3 n = normalize(vec3(-hx * uDepth / (2. * sx), -hy * uDepth / (2. * sy), 1.));
  vec3 L = normalize(vec3(-.45, -.6, .68));
  vec3 V = vec3(0., 0., 1.);
  float dif = max(dot(n, L), 0.);
  float spec = pow(max(dot(n, normalize(L + V)), 0.), 70.);
  float fres = pow(1. - max(n.z, 0.), 3.);
  float bright = m.r, white = m.g, h = m.b;
  vec3 col;
  if (uMode == 1) {
    // white paint: soft sheen, cool in the shade, the art's detail kept as light / shade
    vec3 alb = mix(vec3(.78, .8, .85), vec3(1.), smoothstep(.1, .85, bright));
    col = alb * (.4 + .68 * dif) + vec3(1.) * spec * .35;
  } else {
    // the art's own shading, recoloured: its brightness carries the detail
    vec3 alb = uColor * clamp(pow(bright / .72, 1.15), .12, 1.6);
    alb = mix(alb, min(uColor * 1.4 + .05, vec3(1.)), (1. - h) * .3);           // thin blood is lighter
    col = alb * (.25 + .9 * dif);
    col += uColor * .3 * pow(max(dot(n, normalize(vec3(.6, .7, .35))), 0.), 2.); // light through the blood
    col += vec3(1., .9, .9) * smoothstep(.55, .95, white) * .45;                  // highlights painted in the art
    col += vec3(1.) * spec * 1.05 + vec3(1., .85, .85) * fres * .12;
  }
  o = vec4(clamp(col, 0., 1.) * m.a, m.a);
}`

function program(name: string, frag: string): Prog | null {
  if (name in programs) return programs[name]
  const g = gl!
  const sh = (type: number, src: string) => {
    const s = g.createShader(type)!
    g.shaderSource(s, src)
    g.compileShader(s)
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) { console.warn('3D shader:', g.getShaderInfoLog(s)); return null }
    return s
  }
  const v = sh(g.VERTEX_SHADER, VERT), f = sh(g.FRAGMENT_SHADER, frag)
  const prog = g.createProgram()
  if (!v || !f || !prog) return (programs[name] = null)
  g.attachShader(prog, v)
  g.attachShader(prog, f)
  g.bindAttribLocation(prog, 0, 'a')
  g.linkProgram(prog)
  if (!g.getProgramParameter(prog, g.LINK_STATUS)) { console.warn('3D program:', g.getProgramInfoLog(prog)); return (programs[name] = null) }
  const loc: Record<string, WebGLUniformLocation | null> = {}
  for (const u of ['uMap', 'uSize', 'uTex', 'uColor', 'uDepth', 'uRot', 'uFlip', 'uMode', 'uAng']) loc[u] = g.getUniformLocation(prog, u)
  return (programs[name] = { prog, loc })
}

/** run a program over W × H in the GL canvas and copy the result into a 2D canvas of outW × outH */
function renderGL(p: Prog, tex: WebGLTexture | null, W: number, H: number, set: (g: WebGL2RenderingContext, loc: Prog['loc']) => void, outW: number, outH: number) {
  const g = gl!
  if (glCanvas.width !== W || glCanvas.height !== H) { glCanvas.width = W; glCanvas.height = H }
  g.viewport(0, 0, W, H)
  g.clearColor(0, 0, 0, 0)
  g.clear(g.COLOR_BUFFER_BIT)
  g.useProgram(p.prog)
  g.bindBuffer(g.ARRAY_BUFFER, quad)
  g.enableVertexAttribArray(0)
  g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0)
  g.activeTexture(g.TEXTURE0)
  g.bindTexture(g.TEXTURE_2D, tex)
  g.uniform1i(p.loc.uMap, 0)
  g.uniform2f(p.loc.uSize, W, H)
  set(g, p.loc)
  g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
  const out = Object.assign(document.createElement('canvas'), { width: outW, height: outH })
  const x = out.getContext('2d')!
  x.imageSmoothingQuality = 'high'
  x.drawImage(glCanvas, 0, 0, outW, outH)
  return out
}

/* ---------- sprites ---------- */

/** A rendered sprite: `canvas` holds the art (w × h) plus `pad` px of room on every side for its shadow / glow. */
export interface Sprite3d { canvas: HTMLCanvasElement; pad: number; w: number; h: number }

const cache = new Map<string, Sprite3d | null>()
let cachePixels = 0
/** a budget of about 48 MB of cached sprites; the least recently used go first */
const CACHE_PIXELS = 12_000_000
function cached(key: string, make: () => Sprite3d | null) {
  const hit = cache.get(key)
  if (hit !== undefined) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const s = make()
  cache.set(key, s)
  if (s) cachePixels += s.canvas.width * s.canvas.height
  while (cachePixels > CACHE_PIXELS && cache.size > 1) {
    const [k, v] = cache.entries().next().value as [string, Sprite3d | null]
    cache.delete(k)
    if (v) cachePixels -= v.canvas.width * v.canvas.height
  }
  return s
}

/** sizes snap to steps of √2 (16…1024 px), so a sprite is re-rendered only when a layer really changes size */
export const bucket = (px: number) => Math.max(16, Math.min(1024, Math.round(2 ** (Math.round(Math.log2(Math.max(1, px)) * 2) / 2))))

/** a soft shadow cast down-right (and an optional glow) around a sprite */
function decorate(src: HTMLCanvasElement, unit: number, shadow: boolean, glow?: { color: string; blur: number }): Sprite3d {
  const pad = Math.ceil((shadow ? unit * 0.14 : 0) + (glow ? glow.blur * 2 : 0))
  const c = Object.assign(document.createElement('canvas'), { width: src.width + pad * 2, height: src.height + pad * 2 })
  const x = c.getContext('2d')!
  if (shadow) {
    x.save()
    x.shadowColor = 'rgba(0,0,0,.55)'
    x.shadowBlur = unit * 0.04
    x.shadowOffsetX = unit * 0.025
    x.shadowOffsetY = unit * 0.04
    x.drawImage(src, pad, pad)
    x.restore()
  }
  if (glow) {
    x.save()
    x.shadowColor = glow.color
    x.shadowBlur = glow.blur
    x.drawImage(src, pad, pad)
    x.restore()
  }
  x.drawImage(src, pad, pad)
  return { canvas: c, pad, w: src.width, h: src.height }
}

/** the map's brightness channel as a grey picture with its coverage (the 2D fallback's paint), once per art */
const greys = new WeakMap<HTMLImageElement, HTMLCanvasElement>()
function greyOf(img: HTMLImageElement) {
  let c = greys.get(img)
  if (c) return c
  c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight })
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.drawImage(img, 0, 0)
  const d = x.getImageData(0, 0, c.width, c.height)
  for (let i = 0; i < d.data.length; i += 4) {
    // brightness, lifted a little where the art has painted highlights
    const v = Math.min(255, d.data[i] * 1.3 + d.data[i + 1] * 0.3)
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v
  }
  x.putImageData(d, 0, 0)
  greys.set(img, c)
  return c
}

/** the art drawn flat and tinted in 2D (no WebGL): its brightness × the colour, its own coverage */
function flat(src: HTMLImageElement, w: number, h: number, color: string, white: boolean, rot: number, flip: number) {
  const img = greyOf(src)
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const x = c.getContext('2d')!
  const art = () => {
    x.save()
    x.translate(w / 2, h / 2)
    x.rotate(-rot)
    x.scale(flip, 1)
    x.drawImage(img, -w / 2, -h / 2, w, h)
    x.restore()
  }
  art()
  x.globalCompositeOperation = 'multiply'
  x.fillStyle = white ? '#ffffff' : color
  x.fillRect(0, 0, w, h)
  x.globalCompositeOperation = 'destination-in'
  art()
  return c
}

export interface PaintOpts {
  color: string
  /** claws below III: white paint instead of blood */
  white?: boolean
  /** variants: turned by `rot` radians (the light stays put), mirrored */
  rot?: number
  flip?: boolean
  /** cast shadow (default on) */
  shadow?: boolean
  glow?: { color: string; blur: number }
}

/**
 * Blood art lit in 3D, about w × h px (the width snaps to a size bucket; draw it scaled with
 * drawSprite). Null while the art is still loading: the caller draws its fallback for that frame.
 */
export function paint(name: ArtName, w: number, h: number, o: PaintOpts): Sprite3d | null {
  const img = images[name]
  if (!img) { void ensureFxAssets(); return null }
  const W = bucket(w), H = Math.max(8, Math.round(W * h / Math.max(1, w)))
  const rot = Math.round((o.rot ?? 0) * 100) / 100, flip = o.flip ? -1 : 1
  const key = `${name}|${W}x${H}|${o.white ? 'w' : o.color}|${rot}|${flip}|${o.shadow !== false ? 's' : ''}|${o.glow ? o.glow.color + o.glow.blur : ''}`
  return cached(key, () => {
    const g = context()
    const p = g && program('paint', PAINT)
    const tex = p && texture(name)
    let c: HTMLCanvasElement
    if (g && p && tex) {
      const [r, gg, b] = rgb01(o.color)
      const ss = W * H <= 262_144 ? 2 : 1 // supersample the smaller sprites
      c = renderGL(p, tex, W * ss, H * ss, (gl2, loc) => {
        gl2.uniform2f(loc.uTex, img.naturalWidth, img.naturalHeight)
        gl2.uniform3f(loc.uColor, r, gg, b)
        gl2.uniform1f(loc.uDepth, name === 'claw1' || name === 'claw2' || name === 'claw3' ? 8 : 7)
        gl2.uniform1f(loc.uRot, rot)
        gl2.uniform1f(loc.uFlip, flip)
        gl2.uniform1i(loc.uMode, o.white ? 1 : 0)
      }, W, H)
    } else c = flat(img, W, H, o.color, !!o.white, rot, flip)
    return decorate(c, Math.min(W, H), o.shadow !== false, o.glow)
  })
}

function rgb01(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16) || 0
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]
}

/** for benchmarks: what the sprite cache holds */
export const fxCacheStats = () => ({ sprites: cache.size, pixels: cachePixels })
