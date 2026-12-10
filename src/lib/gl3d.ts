import dripUrl from '../assets/fx/drip.png'
import splatterUrl from '../assets/fx/splatter.png'
import claw1Url from '../assets/fx/claw1.png'
import claw2Url from '../assets/fx/claw2.png'
import claw3Url from '../assets/fx/claw3.png'
import skullUrl from '../assets/fx/skull.png'

/**
 * Real 3D for the blood effects, the hook-counter claw marks and the "eliminated" skull, rendered
 * with WebGL2 into sprites that the 2D renderer then only copies: the editor, exports and OBS keep
 * one canvas pipeline, and a frame costs a few drawImage calls.
 *
 *  - blood art (drip, splatter, claws; baked by scripts/bake-fx.mjs from ../asset): each map holds the
 *    paint's brightness, its painted highlights, a height field and coverage. The shader rebuilds the
 *    surface normals from the height and lights it as wet blood (diffuse from the top-left, a sharp
 *    glint, fresnel rim, lighter where thin), recoloured with the effect colour. Claws below III are
 *    lit as white paint instead.
 *  - skull: the skullhead silhouette as two distance fields (with / without its holes), extruded into
 *    a rounded solid and ray-marched with soft shadows and ambient occlusion, so it turns in real 3D;
 *    the sockets are a dark recessed plate with a faint red ember.
 *
 * Cost: a sprite is lit once per look (art, size bucket, colour, variant) and cached under a pixel
 * budget (least recently used dropped first); sizes snap to steps of √2 so resizing a layer does not
 * re-render on every pixel. Without WebGL2 (some OBS setups) the art is drawn flat, tinted in 2D;
 * until it has loaded, callers draw the 2D fallbacks in blood3d.ts / marks.ts.
 */

export type ArtName = 'drip' | 'splatter' | 'claw1' | 'claw2' | 'claw3'
type Asset = ArtName | 'skull'
const URLS: Record<Asset, string> = { drip: dripUrl, splatter: splatterUrl, claw1: claw1Url, claw2: claw2Url, claw3: claw3Url, skull: skullUrl }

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
  const data = name === 'skull' // packed 16-bit distances: never averaged
  if (!data) g.generateMipmap(g.TEXTURE_2D)
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, data ? g.LINEAR : g.LINEAR_MIPMAP_LINEAR)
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

/**
 * A bead of blood: a liquid drop seen from the front, round at the bottom and drawn up into a point
 * when `uTear` > 0 (a drop about to fall, or falling), lit like the blood art.
 */
const BEAD = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform vec3 uColor;
uniform float uTear;
out vec4 o;
// x: height 0..1, y: inside (> 0)
vec2 F(vec2 px) {
  vec2 c = (px / uSize) * 2. - 1.;  // gl_FragCoord: y already points up
  // the upper half narrows towards a point as it becomes a teardrop
  float k = c.y > 0. ? mix(1., 1. - c.y * .92, uTear) : 1.;
  float x = c.x / max(k, .04);
  float f = 1. - x * x - c.y * c.y;
  return vec2(sqrt(max(f, 0.)) * k, f);
}
void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 c = F(px);
  if (c.y <= -.02) { o = vec4(0.); return; }
  float s = min(uSize.x, uSize.y) * .5;
  float hx = (F(px + vec2(1., 0.)).x - F(px - vec2(1., 0.)).x) * s;
  float hy = (F(px + vec2(0., 1.)).x - F(px - vec2(0., 1.)).x) * s;
  // y up here, so the light from the top-left is +y
  vec3 n = normalize(vec3(-hx * .5, -hy * .5, 1.));
  vec3 L = normalize(vec3(-.45, .6, .68)), V = vec3(0., 0., 1.);
  float dif = max(dot(n, L), 0.);
  float spec = pow(max(dot(n, normalize(L + V)), 0.), 90.);
  float fres = pow(1. - max(n.z, 0.), 3.);
  vec3 alb = mix(min(uColor * 1.35 + .04, vec3(1.)), uColor * .55, c.x);
  vec3 col = alb * (.22 + .9 * dif);
  col += uColor * .45 * pow(max(dot(n, normalize(vec3(.5, -.7, .4))), 0.), 2.);  // light through the drop, at its bottom
  col += vec3(1.) * spec * 1.2 + vec3(1., .85, .85) * fres * .15;
  float a = smoothstep(-.02, fwidth(c.y) * 1.5, c.y);
  o = vec4(clamp(col, 0., 1.) * a, a);
}`

/** the skull silhouette extruded into a rounded solid, ray-marched */
const SKULL = `#version 300 es
precision highp float;
uniform sampler2D uMap;
uniform vec2 uSize;
uniform float uAng;
out vec4 o;

// the 16-bit distance (R high, G low byte) at one texel, in map pixels
float texel(ivec2 c) {
  vec4 t = texelFetch(uMap, clamp(c, ivec2(0), ivec2(511)), 0);
  return (t.r * 255. * 256. + t.g * 255.) / 256. - 128.;
}
// signed distance in object units (2 units = the 512 px map); x: with the holes, y: holes filled
vec2 sd2(vec2 p) {
  vec2 uv = vec2(p.x, -p.y) * .5 + .5;
  // bilinear by hand: the two bytes of a 16-bit value cannot be filtered by the hardware
  vec2 f = uv * 512. - .5, i = floor(f), w = f - i;
  ivec2 c = ivec2(i);
  float d = mix(mix(texel(c), texel(c + ivec2(1, 0)), w.x), mix(texel(c + ivec2(0, 1)), texel(c + ivec2(1, 1)), w.x), w.y);
  float filled = (texture(uMap, uv).b * 255. - 128.) / 2.;
  return vec2(d, filled) / 256. + length(max(abs(p) - 1., 0.));
}
const float DEPTH = .2, BEVEL = .13;
// x: distance, y: 0 bone / 1 socket plate
vec2 map(vec3 p) {
  vec2 d = sd2(p.xy);
  float body = max(d.x, abs(p.z) - DEPTH * sqrt(clamp(-d.x / BEVEL, 0., 1.))) * .6;
  float plate = max(d.y, abs(p.z + .04) - .07) * .6;
  return body < plate ? vec2(body, 0.) : vec2(plate, 1.);
}
vec3 normal(vec3 p) {
  vec2 e = vec2(.004, 0.);
  return normalize(vec3(map(p + e.xyy).x - map(p - e.xyy).x, map(p + e.yxy).x - map(p - e.yxy).x, map(p + e.yyx).x - map(p - e.yyx).x));
}
float shadow(vec3 ro, vec3 rd) {
  float res = 1., t = .02;
  for (int i = 0; i < 20; i++) {
    float h = map(ro + rd * t).x;
    res = min(res, 8. * h / t);
    t += clamp(h, .015, .12);
    if (res < .02 || t > 1.5) break;
  }
  return clamp(res, 0., 1.);
}
float ao(vec3 p, vec3 n) {
  float occ = 0., sca = 1.;
  for (int i = 0; i < 4; i++) { float h = .02 + .05 * float(i); occ += (h - map(p + n * h).x) * sca; sca *= .7; }
  return clamp(1. - 3. * occ, 0., 1.);
}
void main() {
  vec2 uv = (gl_FragCoord.xy / uSize) * 2. - 1.;
  float ca = cos(uAng), sa = sin(uAng);
  mat3 rot = mat3(ca, 0., -sa, 0., 1., 0., sa, 0., ca);   // object space = rot * world
  vec3 ro = vec3(0., 0., 3.2), rd = normalize(vec3(uv * .36, -1.));
  float t = 2.4;
  vec2 h = vec2(1.);
  for (int i = 0; i < 96; i++) {
    h = map(rot * (ro + rd * t));
    if (h.x < .0006) break;
    t += h.x;
    if (t > 4.2) break;
  }
  if (h.x >= .0006) { o = vec4(0.); return; }
  vec3 pw = ro + rd * t, p = rot * pw;
  vec3 n = transpose(rot) * normal(p);
  vec3 L = normalize(vec3(-.55, .62, .78));
  float occ = ao(p, rot * n);
  vec3 col;
  if (h.y > .5) {
    // inside the sockets, nose and teeth gaps: near black, a faint ember deep inside
    col = vec3(.035, .02, .02) + vec3(.6, .06, .03) * .22 * (1. - occ);
  } else {
    // shadows are traced in object space, like everything map() reads
    float dif = max(dot(n, L), 0.) * shadow(p + rot * n * .006, rot * L);
    vec3 bone = mix(vec3(.56, .48, .4), vec3(.96, .93, .86), occ);
    col = bone * (.18 + .92 * dif);
    col += bone * .16 * max(dot(n, normalize(vec3(.7, .1, .6))), 0.);            // fill light
    col += vec3(1., .22, .16) * .5 * pow(clamp(1. - dot(n, -rd), 0., 1.), 3.);  // red rim from the glow behind
    col += vec3(1.) * .28 * pow(max(dot(n, normalize(L - rd)), 0.), 30.) * occ;
  }
  o = vec4(clamp(col, 0., 1.), 1.);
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
  for (const u of ['uMap', 'uSize', 'uTex', 'uColor', 'uDepth', 'uRot', 'uFlip', 'uMode', 'uAng', 'uTear']) loc[u] = g.getUniformLocation(prog, u)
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
        gl2.uniform1f(loc.uDepth, name === 'drip' ? 10 : name === 'splatter' ? 7 : 8)
        gl2.uniform1f(loc.uRot, rot)
        gl2.uniform1f(loc.uFlip, flip)
        gl2.uniform1i(loc.uMode, o.white ? 1 : 0)
      }, W, H)
    } else c = flat(img, W, H, o.color, !!o.white, rot, flip)
    return decorate(c, Math.min(W, H), o.shadow !== false, o.glow)
  })
}

/**
 * A 3D bead of blood about w × h px (h > w: drawn up into a teardrop), with a small cast shadow.
 * Sizes snap to buckets and the shape to quarter steps, so swelling / falling drops reuse sprites.
 * Null without WebGL (the caller draws the 2D drop).
 */
export function bead(w: number, h: number, color: string): Sprite3d | null {
  const W = Math.max(16, bucket(w * 2)), st = Math.max(1, Math.min(2, Math.round((h / Math.max(1e-3, w)) * 4) / 4))
  const H = Math.round(W * st)
  return cached(`bead|${W}x${H}|${color}`, () => {
    const g = context()
    const p = g && program('bead', BEAD)
    if (!g || !p) return null
    const [r, gg, b] = rgb01(color)
    const c = renderGL(p, null, W, H, (gl2, loc) => {
      gl2.uniform3f(loc.uColor, r, gg, b)
      gl2.uniform1f(loc.uTear, Math.min(1, (st - 1) * 1.6))
    }, W, H)
    return decorate(c, W * 1.6, true)
  })
}

export const SKULL_PX = 256

/**
 * The skull turned `ang` radians about its vertical axis (0 = facing front), SKULL_PX square with
 * its red glow and cast shadow. Angles are rounded, so a turn-in reuses a few dozen renders.
 * Null without WebGL or before the art has loaded (marks.ts then draws its 2D skull).
 */
export function skullSprite3d(ang: number): HTMLCanvasElement | null {
  if (!images.skull) { void ensureFxAssets(); return null }
  const a = Math.round(ang / 0.04) * 0.04
  return cached(`skull|${a.toFixed(2)}`, () => {
    const g = context()
    const p = g && program('skull', SKULL)
    const tex = p && texture('skull')
    if (!g || !p || !tex) return null
    const inner = Math.round(SKULL_PX * 0.84)
    const c = renderGL(p, tex, inner * 2, inner * 2, (gl2, loc) => gl2.uniform1f(loc.uAng, a), inner, inner)
    const out = Object.assign(document.createElement('canvas'), { width: SKULL_PX, height: SKULL_PX })
    const x = out.getContext('2d')!
    const off = (SKULL_PX - inner) / 2
    x.save()
    x.shadowColor = 'rgba(255,32,32,.7)'
    x.shadowBlur = 22
    x.drawImage(c, off, off)
    x.restore()
    x.save()
    x.shadowColor = 'rgba(0,0,0,.6)'
    x.shadowBlur = 12
    x.shadowOffsetX = 6
    x.shadowOffsetY = 9
    x.drawImage(c, off, off)
    x.restore()
    x.drawImage(c, off, off)
    return { canvas: out, pad: 0, w: SKULL_PX, h: SKULL_PX }
  })?.canvas ?? null
}

function rgb01(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16) || 0
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]
}

/** for benchmarks: what the sprite cache holds */
export const fxCacheStats = () => ({ sprites: cache.size, pixels: cachePixels })
