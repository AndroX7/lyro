import type { LumaPattern, ShaderFx, TransitionDir, TransitionPreset } from '../types'
import { T_EASE } from './transitions'

/**
 * Draws one frame of a transition between two slide frames (both W×H, transparent where the overlay is).
 * Cut / fade / swipe / slide / zoom use Canvas 2D; luma wipes and effects use one shared WebGL canvas
 * with premultiplied alpha, so transparent overlays cross-fade correctly. Stinger and scene transitions
 * switch at their point here; the caller draws the stinger / transition slide on top.
 */

export interface FxInput {
  W: number
  H: number
  /** the slide going off air (null: nothing was on air) */
  from: CanvasImageSource | null
  to: CanvasImageSource
  /** seconds since the take */
  time: number
  /** total length in seconds (a stinger: its video's length) */
  length: number
  preset: TransitionPreset
  /** custom luma wipe picture */
  luma?: CanvasImageSource | null
}

export function drawTransition(ctx: CanvasRenderingContext2D, i: FxInput) {
  const { W, H, from, to, preset: t } = i
  const raw = i.length > 0 ? Math.min(1, Math.max(0, i.time / i.length)) : 1
  const e = T_EASE[t.easing](raw)
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  const draw = (src: CanvasImageSource | null, alpha = 1, x = 0, y = 0, s = 1) => {
    if (!src || alpha <= 0) return
    ctx.globalAlpha = Math.min(1, alpha)
    if (s === 1) ctx.drawImage(src, x, y, W, H)
    else ctx.drawImage(src, x + (W - W * s) / 2, y + (H - H * s) / 2, W * s, H * s)
  }
  // "lighter" adds premultiplied pixels: a*(1-e) + b*e is a true cross-fade, transparency included
  const crossfade = (a: CanvasImageSource | null, b: CanvasImageSource | null, k: number, sa = 1, sb = 1) => {
    draw(a, 1 - k, 0, 0, sa)
    ctx.globalCompositeOperation = 'lighter'
    draw(b, k, 0, 0, sb)
    ctx.globalCompositeOperation = 'source-over'
  }
  const [dx, dy] = dirVec(t.dir)
  switch (t.kind) {
    case 'cut': draw(to); break
    case 'stinger':
    case 'scene': draw(i.time >= t.point ? to : from); break
    case 'fade': crossfade(from, to, e); break
    case 'fade-color': {
      const half = e < 0.5, k = half ? e * 2 : (e - 0.5) * 2
      draw(half ? from : null, half ? 1 - k : 0)
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = half ? k : 1 - k
      ctx.fillStyle = t.color
      ctx.fillRect(0, 0, W, H)
      draw(half ? null : to, k)
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'swipe':
      draw(from)
      draw(to, 1, -dx * W * (1 - e), -dy * H * (1 - e))
      break
    case 'slide':
      draw(from, 1, dx * W * e, dy * H * e)
      draw(to, 1, -dx * W * (1 - e), -dy * H * (1 - e))
      break
    case 'zoom': crossfade(from, to, e, 1 + e * 0.6, 0.6 + 0.4 * e); break
    case 'luma':
    case 'shader': {
      const out = glTransition(W, H, from, to, t.kind === 'luma' ? 'luma' : t.shader, t.kind === 'shader' && t.shader === 'glitch' ? raw : e, i.time, t,
        t.kind === 'luma' ? i.luma ?? lumaPattern(t.pattern, t.dir, W / H) : null)
      if (out) draw(out)
      else crossfade(from, to, e) // no WebGL: a plain fade
      break
    }
  }
  ctx.restore()
}

/** the direction a swipe / slide moves in: "left" = the new slide travels to the left (comes in from the right) */
function dirVec(d: TransitionDir): [number, number] {
  return d === 'left' ? [-1, 0] : d === 'right' ? [1, 0] : d === 'up' ? [0, -1] : [0, 1]
}

/* ---------- luma patterns ---------- */

const patternCache = new Map<string, HTMLCanvasElement>()

/** Greyscale map of a built-in wipe: dark pixels switch first. */
export function lumaPattern(pattern: LumaPattern, dir: TransitionDir, ratio: number): HTMLCanvasElement {
  const w = 384, h = Math.max(8, Math.round(w / Math.max(0.1, ratio)))
  const key = `${pattern}|${dir}|${h}`
  const hit = patternCache.get(key)
  if (hit) return hit
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(w, h)
  const maxR = Math.hypot(0.5 * ratio, 0.5)
  const rnd = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) }
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = (px + 0.5) / w, y = (py + 0.5) / h
      let v: number
      switch (pattern) {
        case 'linear': v = dir === 'right' ? x : dir === 'left' ? 1 - x : dir === 'down' ? y : 1 - y; break
        case 'diagonal': v = dir === 'right' ? (x + y) / 2 : dir === 'left' ? (2 - x - y) / 2 : dir === 'down' ? (1 - x + y) / 2 : (x + 1 - y) / 2; break
        case 'iris': v = Math.hypot((x - 0.5) * ratio, y - 0.5) / maxR; break
        case 'diamond': v = (Math.abs(x - 0.5) * ratio + Math.abs(y - 0.5)) / (0.5 * ratio + 0.5); break
        case 'clock': v = (Math.atan2(x - 0.5, -(y - 0.5)) / (Math.PI * 2) + 1) % 1; break
        case 'blinds': { const u = dir === 'left' || dir === 'right' ? x : y; const f = (u * 8) % 1; v = dir === 'left' || dir === 'up' ? 1 - f : f; break }
        case 'checker': {
          const cx = Math.floor(x * 8 * ratio / 1.0), cy = Math.floor(y * 8)
          const f = (x * 8 * ratio) % 1
          v = ((cx + cy) % 2) * 0.5 + f * 0.5
          break
        }
        case 'noise': v = rnd(Math.floor(px / 3), Math.floor(py / 3)); break
      }
      const g = Math.round(Math.min(1, Math.max(0, v)) * 255)
      const o = (py * w + px) * 4
      img.data[o] = img.data[o + 1] = img.data[o + 2] = g
      img.data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  patternCache.set(key, c)
  return c
}

/* ---------- WebGL ---------- */

const HEAD = `precision mediump float;
varying vec2 uv;
uniform sampler2D from, to, luma;
uniform float progress, ratio, time, softness, invert;
uniform vec2 res;
uniform vec3 color;
vec4 getFrom(vec2 p) { return texture2D(from, p); }
vec4 getTo(vec2 p) { return texture2D(to, p); }
bool inside(vec2 p) { return p.x >= 0.0 && p.x <= 1.0 && p.y >= 0.0 && p.y <= 1.0; }
float rnd(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + vec2(1, 1)), f.x), f.y);
}
`

const FRAG: Record<ShaderFx | 'luma', string> = {
  luma: `void main() {
  float l = texture2D(luma, uv).r;
  if (invert > 0.5) l = 1.0 - l;
  float s = max(softness, 0.001);
  float e = progress * (1.0 + s);
  gl_FragColor = mix(getTo(uv), getFrom(uv), smoothstep(e - s, e, l));
}`,
  pixelate: `void main() {
  float b = mix(1.0, 48.0, sin(3.14159 * progress));
  vec2 q = b > 1.5 ? (floor(uv * res / b) + 0.5) * b / res : uv;
  gl_FragColor = mix(getFrom(q), getTo(q), smoothstep(0.4, 0.6, progress));
}`,
  'zoom-blur': `void main() {
  float s = sin(3.14159 * progress) * 0.4;
  vec2 d = uv - 0.5;
  vec4 acc = vec4(0.0);
  float tot = 0.0;
  float k = smoothstep(0.3, 0.7, progress);
  for (int i = 0; i < 24; i++) {
    float f = float(i) / 23.0;
    float w = 1.0 - f * 0.5;
    vec2 q = 0.5 + d * (1.0 - s * f);
    acc += mix(getFrom(q), getTo(q), k) * w;
    tot += w;
  }
  gl_FragColor = acc / tot;
}`,
  glitch: `void main() {
  float k = sin(3.14159 * progress);
  float slice = floor(uv.y * 24.0);
  float t = floor(time * 30.0);
  float off = (rnd(vec2(slice, t)) - 0.5) * 0.3 * k * step(0.5, rnd(vec2(t, slice * 1.7)));
  vec2 q = vec2(fract(uv.x + off), uv.y);
  float showTo = progress > 0.92 ? 1.0 : step(rnd(vec2(slice, t * 0.37 + 5.0)), progress);
  float ca = 0.015 * k;
  vec4 a = mix(getFrom(q), getTo(q), showTo);
  vec4 r = mix(getFrom(q + vec2(ca, 0.0)), getTo(q + vec2(ca, 0.0)), showTo);
  vec4 b = mix(getFrom(q - vec2(ca, 0.0)), getTo(q - vec2(ca, 0.0)), showTo);
  float alpha = max(a.a, max(r.a, b.a));
  gl_FragColor = vec4(min(vec3(r.r, a.g, b.b), vec3(alpha)), alpha);
}`,
  ripple: `void main() {
  vec2 d = uv - 0.5;
  d.x *= ratio;
  float dist = length(d);
  float amp = 0.035 * sin(3.14159 * progress);
  vec2 off = normalize(d + 1e-5) * sin(dist * 40.0 - progress * 25.0) * amp;
  off.x /= ratio;
  vec2 q = uv + off;
  gl_FragColor = mix(getFrom(q), getTo(q), smoothstep(0.2, 0.8, progress));
}`,
  burn: `void main() {
  vec2 p = uv * vec2(ratio, 1.0) * 3.0;
  float n = vnoise(p) * 0.6 + vnoise(p * 2.3) * 0.3 + vnoise(p * 5.1) * 0.1;
  float e = progress * 1.3 - 0.15;
  float m = smoothstep(e - 0.015, e + 0.015, n);
  float edge = smoothstep(0.045, 0.0, abs(n - e)) * step(0.001, progress) * step(progress, 0.999);
  vec4 c = mix(getTo(uv), getFrom(uv), m);
  float a = max(c.a, edge);
  gl_FragColor = vec4(min(c.rgb + color * edge, vec3(a)), a);
}`,
  spin: `mat2 rot(float a) { float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }
void main() {
  vec2 c = uv - 0.5;
  c.x *= ratio;
  vec2 qf = rot(progress * 3.14159) * c * (1.0 + progress * 2.0);
  vec2 qt = rot((progress - 1.0) * 3.14159) * c * (1.0 + (1.0 - progress) * 2.0);
  qf.x /= ratio; qt.x /= ratio;
  qf += 0.5; qt += 0.5;
  vec4 f = inside(qf) ? getFrom(qf) : vec4(0.0);
  vec4 t = inside(qt) ? getTo(qt) : vec4(0.0);
  gl_FragColor = mix(f, t, smoothstep(0.35, 0.65, progress));
}`,
}

interface Gl {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  progs: Map<string, WebGLProgram>
  tex: WebGLTexture[]
  blank: HTMLCanvasElement
}

let glState: Gl | null | undefined

function initGl(): Gl | null {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, preserveDrawingBuffer: true })
  if (!gl) return null
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const tex = [0, 1, 2].map(() => {
    const t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  })
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  const blank = document.createElement('canvas')
  blank.width = blank.height = 2
  return { canvas, gl, progs: new Map(), tex, blank }
}

function program(g: Gl, name: ShaderFx | 'luma'): WebGLProgram | null {
  const hit = g.progs.get(name)
  if (hit) return hit
  const { gl } = g
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn('[lyro] transition shader', gl.getShaderInfoLog(s)); return null }
    return s
  }
  const vs = sh(gl.VERTEX_SHADER, 'attribute vec2 pos; varying vec2 uv; void main() { uv = pos * 0.5 + 0.5; gl_Position = vec4(pos, 0.0, 1.0); }')
  const fs = sh(gl.FRAGMENT_SHADER, HEAD + FRAG[name])
  if (!vs || !fs) return null
  const p = gl.createProgram()!
  gl.attachShader(p, vs)
  gl.attachShader(p, fs)
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null
  g.progs.set(name, p)
  return p
}

function glTransition(W: number, H: number, from: CanvasImageSource | null, to: CanvasImageSource, name: ShaderFx | 'luma', progress: number, time: number,
  t: TransitionPreset, luma: CanvasImageSource | null): HTMLCanvasElement | null {
  if (glState === undefined) glState = initGl()
  const g = glState
  if (!g) return null
  const { gl, canvas } = g
  const prog = program(g, name)
  if (!prog) return null
  if (canvas.width !== W) canvas.width = W
  if (canvas.height !== H) canvas.height = H
  gl.viewport(0, 0, W, H)
  gl.useProgram(prog)
  const srcs: (CanvasImageSource | null)[] = [from ?? g.blank, to, luma ?? g.blank]
  srcs.forEach((src, i) => {
    gl.activeTexture(gl.TEXTURE0 + i)
    gl.bindTexture(gl.TEXTURE_2D, g.tex[i])
    if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource)
  })
  const u = (n: string) => gl.getUniformLocation(prog, n)
  gl.uniform1i(u('from'), 0)
  gl.uniform1i(u('to'), 1)
  gl.uniform1i(u('luma'), 2)
  gl.uniform1f(u('progress'), progress)
  gl.uniform1f(u('ratio'), W / H)
  gl.uniform1f(u('time'), time)
  gl.uniform1f(u('softness'), t.softness)
  gl.uniform1f(u('invert'), t.invert ? 1 : 0)
  gl.uniform2f(u('res'), W, H)
  const c = parseInt(t.color.slice(1), 16)
  gl.uniform3f(u('color'), ((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255)
  const loc = gl.getAttribLocation(prog, 'pos')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  return canvas
}
