import type { ItemsAura, ItemsLayer } from '../types'
import { itemsLayout } from './itemsDraw'

/**
 * A Player's Item's card effect: an aura, fire, water or wind wrapped around the whole card, in the
 * card's own colours (its edges' and its flames', with the panel's for depth).
 *
 * Drawn by one shared WebGL context: a full-screen fragment shader shapes the effect around the card's
 * silhouette (a rounded box, by its signed distance) out of 3D noise, and lights it with a normal taken
 * from the noise itself, so it reads as a volume rather than a flat glow. It is soft, so it is worked out
 * at a fraction of the screen's pixels (capped) and scaled up; one drawImage puts it under the card.
 * Nothing runs while the card is off screen (the card is not drawn then).
 *
 * The motion loops exactly every `auraPeriod` seconds (two moments of the noise cross-faded), so GIF /
 * MP4 exports loop seamlessly, and the same clock gives the same frame in the editor, exports and OBS.
 */

export const AURA_KINDS: { kind: ItemsAura['kind']; label: string; hint: string }[] = [
  { kind: 'aura', label: 'Aura', hint: 'A pulsing glow with energy wisps rising off the card' },
  { kind: 'fire', label: 'Fire', hint: 'Flames licking up around the card, tallest over its top' },
  { kind: 'water', label: 'Water', hint: 'A glossy layer of water flowing round the card, with caustics' },
  { kind: 'wind', label: 'Wind', hint: 'Streaks of wind sweeping along the card' },
]

export const AURA_DEFAULTS: ItemsAura = { kind: 'aura', size: 1, amount: 1, speed: 1 }

/** seconds one loop of the motion takes */
export const auraPeriod = (a: ItemsAura) => 4 / Math.max(0.1, a.speed)

const VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() { vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); gl_Position = vec4(aPos, 0.0, 1.0); }`

// simplex noise: Ashima Arts / Stefan Gustavson (MIT)
const FS = `
precision highp float;
varying vec2 vUv;
uniform vec2 uSize;
uniform vec4 uBox;
uniform float uPad, uR, uRad, uT, uP, uAmt, uSpd;
uniform int uKind;
uniform vec3 uC1, uC2, uC3;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * snoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return s;
}
float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

// the moving noise of each kind at time t (q: position in reach units)
float field(vec2 q, float t) {
  float s = uSpd;
  // fire: stretched upwards into tongues, rising
  if (uKind == 1) return fbm(vec3(q.x * 2.6, q.y * 0.9 + t * 1.5 * s, t * 0.55 * s));
  if (uKind == 2) return fbm(vec3(q.x * 1.3 - t * 0.45 * s, q.y * 2.0, t * 0.35 * s));
  // wind: long thin bands sweeping sideways
  if (uKind == 3) return fbm(vec3(q.x * 0.3 - t * 1.6 * s, q.y * 4.5, t * 0.3 * s));
  return fbm(vec3(q.x * 1.2, q.y * 1.2 + t * 0.6 * s, t * 0.25 * s));
}
// looping: the same moment a period apart, cross-faded across the period
float loopField(vec2 q) { float k = uT / uP; return mix(field(q, uT), field(q, uT - uP), k); }

void main() {
  vec2 px = vUv * (uSize + 2.0 * uPad) - uPad;
  // the card's body (its panel, flames included across): the effect hugs it
  vec2 c = uBox.xy + uBox.zw * 0.5;
  vec2 hb = uBox.zw * 0.5;
  float d = sdBox(px - c, hb, uRad);
  float t = d / uR;
  if (t < -0.12 || t > 1.7) { gl_FragColor = vec4(0.0); return; }
  // which way is out (up = 1 over the card's top)
  vec2 nrm = normalize(vec2(sdBox(px + vec2(1.0, 0.0) - c, hb, uRad) - sdBox(px - vec2(1.0, 0.0) - c, hb, uRad),
                            sdBox(px + vec2(0.0, 1.0) - c, hb, uRad) - sdBox(px - vec2(0.0, 1.0) - c, hb, uRad)) + 1e-5);
  float up = -nrm.y;
  // noise scaled to the reach (a long card gets the same size of flames along it)
  vec2 q = px / (uR * 2.2);
  float n = loopField(q);
  // a normal from the noise itself: lit from the top left, it reads as a volume
  float e = 0.03;
  float gx = loopField(q + vec2(e, 0.0)) - n, gy = loopField(q + vec2(0.0, e)) - n;
  vec3 N = normalize(vec3(-gx / e * 0.4, -gy / e * 0.4, 1.0));
  vec3 L = normalize(vec3(-0.45, -0.6, 0.75));
  float diff = clamp(dot(N, L), 0.0, 1.0);
  float spec = pow(clamp(dot(reflect(-L, N), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 22.0);
  vec3 col; float a;
  if (uKind == 1) {
    // fire: hotter at the card, reaching furthest over its top; dark → flames → edge colour → white core
    float reach = mix(0.45, 1.5, smoothstep(-0.4, 1.0, up));
    // tongues: the noise cuts deep notches into the falloff; hottest right at the card
    float heat = clamp(1.0 - max(t, 0.0) / reach + (n - 0.1) * 0.95, 0.0, 1.0);
    heat *= heat;
    a = smoothstep(0.04, 0.32, heat);
    vec3 deep = mix(uC3, uC2, 0.5);
    col = heat < 0.5 ? mix(deep, uC2, heat / 0.5) : heat < 0.85 ? mix(uC2, uC1, (heat - 0.5) / 0.35) : mix(uC1, vec3(1.0), (heat - 0.85) / 0.15 * 0.6);
    col *= 0.6 + 0.6 * diff;
    col += spec * 0.25 * heat;
  } else if (uKind == 2) {
    // water: a glossy layer hugging the card, its surface rippling; caustics inside, a bright rim
    float th = 0.42 + 0.22 * n;
    a = smoothstep(th, th - 0.1, t) * smoothstep(-0.12, -0.04, t) * 0.9;
    float cau = pow(1.0 - abs(n), 7.0);
    float rim = smoothstep(th - 0.16, th - 0.02, t);
    col = mix(mix(uC3, uC2, 0.45), uC1, 0.3 + 0.45 * diff) + cau * 0.45 + rim * 0.25 * uC1;
    col += spec * 0.95;
    a = max(a, spec * a);
  } else if (uKind == 3) {
    // wind: translucent streaks sweeping along the card, thinning out away from it
    // thin bright ridges where the stretched noise crosses zero, thinning out away from the card
    float ridge = pow(1.0 - clamp(abs(n) * 3.2, 0.0, 1.0), 3.0);
    float streak = ridge * exp(-max(t, 0.0) * 3.2) * smoothstep(-0.12, 0.02, t);
    a = streak * 0.9;
    col = mix(uC1, vec3(1.0), 0.35 + 0.4 * diff) + spec * 0.35;
  } else {
    // aura: a soft pulsing glow and wisps of energy rising off it
    float pulse = 0.78 + 0.22 * sin(uT / uP * 12.566);
    float glow = exp(-max(t, 0.0) * 2.4) * pulse;
    float wisps = smoothstep(0.1, 0.75, n * 0.5 + 0.5 - max(t, 0.0) * 0.55 + up * 0.15) * smoothstep(1.5, 0.0, t);
    a = clamp(glow * 0.62 + wisps * 0.7, 0.0, 1.0) * smoothstep(-0.12, -0.02, t);
    col = mix(uC2, uC1, clamp(glow, 0.0, 1.0)) * (0.75 + 0.45 * diff) + spec * 0.4;
  }
  a = clamp(a * uAmt, 0.0, 1.0);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0) * a, a);
}`

let canvas: HTMLCanvasElement | null = null
let gl: WebGLRenderingContext | null = null
let failed = false
let prog: WebGLProgram | null = null
const U: Record<string, WebGLUniformLocation | null> = {}

function init(): WebGLRenderingContext | null {
  if (gl) return gl
  if (failed || typeof document === 'undefined') return null
  if (!canvas) {
    canvas = document.createElement('canvas')
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; prog = null })
    canvas.addEventListener('webglcontextrestored', () => { failed = false })
  }
  const g = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' })
  if (!g) { failed = true; return null }
  const shader = (type: number, src: string) => {
    const s = g.createShader(type)!
    g.shaderSource(s, src)
    g.compileShader(s)
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) ?? 'shader')
    return s
  }
  try {
    const p = g.createProgram()!
    g.attachShader(p, shader(g.VERTEX_SHADER, VS))
    g.attachShader(p, shader(g.FRAGMENT_SHADER, FS))
    g.linkProgram(p)
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p) ?? 'link')
    prog = p
  } catch (e) {
    console.warn('[lyro] card effect shader', e)
    failed = true
    return null
  }
  g.useProgram(prog)
  const buf = g.createBuffer()
  g.bindBuffer(g.ARRAY_BUFFER, buf)
  // one triangle covering the whole viewport
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW)
  const loc = g.getAttribLocation(prog, 'aPos')
  g.enableVertexAttribArray(loc)
  g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0)
  for (const n of ['uBox', 'uSize', 'uPad', 'uR', 'uRad', 'uT', 'uP', 'uAmt', 'uSpd', 'uKind', 'uC1', 'uC2', 'uC3']) U[n] = g.getUniformLocation(prog, n)
  g.disable(g.BLEND)
  gl = g
  return g
}

const rgb = (c: string): [number, number, number] => { const n = parseInt(c.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] }
const KIND = { aura: 0, fire: 1, water: 2, wind: 3 } as const
/** pixels the effect is worked out at, at most (it is soft: scaled up, it looks the same) */
const MAX_PIXELS = 520_000

/** How far the effect reaches out of the card, and the margin drawn around it, in the card's units. */
export function auraBox(l: ItemsLayer, a: ItemsAura) {
  const reach = Math.min(l.w, l.h) * 0.32 * a.size
  return { reach, pad: Math.ceil(reach * 1.7) }
}

/**
 * The card's effect, drawn under it: (X, Y) is the card's corner, `res` the scale it is shown at. False
 * when WebGL is unavailable (a soft glow in the edge colour is drawn instead).
 */
export function drawCardAura(ctx: CanvasRenderingContext2D, l: ItemsLayer, X: number, Y: number, clock: number, res: number): boolean {
  const a = l.aura
  if (!a) return true
  const { reach, pad } = auraBox(l, a)
  const fw = l.w + pad * 2, fh = l.h + pad * 2
  const g = init()
  if (!g || !canvas) {
    // no WebGL: a plain glow round the card
    ctx.save()
    ctx.shadowColor = l.edgeC
    ctx.shadowBlur = reach * res * Math.min(1, a.amount)
    ctx.fillStyle = l.edgeC
    ctx.globalAlpha *= 0.35 * Math.min(1, a.amount)
    ctx.fillRect(X + l.w * 0.04, Y + l.h * 0.12, l.w * 0.92, l.h * 0.8)
    ctx.restore()
    return false
  }
  // half the shown pixels (soft), capped
  let s = Math.max(0.1, res * 0.5)
  if (fw * fh * s * s > MAX_PIXELS) s = Math.sqrt(MAX_PIXELS / (fw * fh))
  const cw = Math.max(1, Math.round(fw * s)), ch = Math.max(1, Math.round(fh * s))
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch
  g.viewport(0, 0, cw, ch)
  const P = auraPeriod(a)
  g.uniform2f(U.uSize, l.w, l.h)
  // the body: the panel's height, across the flames (they are part of the card)
  const lay = itemsLayout(l)
  const inset = lay.flame * 0.35
  g.uniform4f(U.uBox, inset, lay.panel.y, l.w - inset * 2, lay.panel.h)
  g.uniform1f(U.uPad, pad)
  g.uniform1f(U.uR, reach)
  g.uniform1f(U.uRad, Math.min(lay.panel.w, lay.panel.h) * 0.12)
  g.uniform1f(U.uT, ((clock % P) + P) % P)
  g.uniform1f(U.uP, P)
  g.uniform1f(U.uAmt, a.amount)
  g.uniform1f(U.uSpd, a.speed)
  g.uniform1i(U.uKind, KIND[a.kind])
  g.uniform3fv(U.uC1, rgb(l.edgeC))
  g.uniform3fv(U.uC2, rgb(l.accentC))
  g.uniform3fv(U.uC3, rgb(l.panelC))
  g.clearColor(0, 0, 0, 0)
  g.clear(g.COLOR_BUFFER_BIT)
  g.drawArrays(g.TRIANGLES, 0, 3)
  ctx.drawImage(canvas, X - pad, Y - pad, fw, fh)
  return true
}
