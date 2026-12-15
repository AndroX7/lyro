import type { Doc, FrameLayer, GenFx, Layer, TextLayer } from '../types'
import { layerX, layerY } from './geometry'

/**
 * Generator repair effects, around a generator's icon:
 *  - broken (the count has not reached its target): a failing machine. Smoke curls up off it, sparks
 *    burst out of its edge now and then, falling under gravity, and a dim ember glow flickers behind.
 *  - fixed (target reached): it glows up bright green. The moment it gets fixed, a white-green flash,
 *    a shockwave ring and a burst of rays; then a breathing aura, slowly turning rays, a bright rim and
 *    light motes floating up. The smoke clears over a second.
 *
 * Drawn with WebGL: every particle's position is a pure function of the clock and a few random numbers
 * fixed per particle (nothing simulated), so the editor, OBS and exports show the same frame; it all
 * repeats every GEN_LOOP seconds, so exports loop seamlessly. One small fixed-size GL canvas is shared
 * by every generator (it is never resized), drawn twice per icon: behind it and in front of it.
 */

export const GEN_LOOP = 8
const PX = 512
const NS = 44, NK = 64, NM = 30
const N = NS + NK + NM

/* ---------- the model ---------- */

const LAST_NUMBER = /(\d+)(?![\s\S]*\d)/

/** the generator count text carrying repair effects, by link */
function fxTexts(doc: Doc) {
  let m: Map<string, TextLayer> | null = null
  for (const l of doc.layers) if (l.kind === 'text' && l.link && l.genFx && l.countMode !== 'roman') (m ??= new Map()).set(l.link, l)
  return m
}

export const docHasGenFx = (doc: Doc) => doc.layers.some(l => l.kind === 'text' && !!l.link && !!l.genFx && l.countMode !== 'roman')
  && doc.layers.some(l => l.kind === 'frame' && l.visible && !!l.link)

/** Has this generator reached its target? Counting down from a higher start, or up from a lower one. */
export function isFixed(t: TextLayer, fx: GenFx) {
  const start = t.countFrom ?? 5
  const m = t.text.match(LAST_NUMBER)
  const n = m ? Number(m[1]) : start
  return start > fx.fixAt ? n <= fx.fixAt : start < fx.fixAt ? n >= fx.fixAt : n === fx.fixAt
}

/* ---------- when it got fixed (for the glow-up burst) ---------- */

/** per generator: its state last seen and when it last turned fixed (performance.now ms) */
const seen = new Map<string, { fixed: boolean; at: number }>()
/** test glow-ups from the inspector: until when */
const testUntil = new Map<string, number>()
const TEST_MS = 4500

/** Play the glow-up on this generator now (the inspector's test button), whatever its count. */
export function testGlowUp(link: string) {
  const now = performance.now()
  testUntil.set(link, now + TEST_MS)
  seen.set(link, { fixed: true, at: now })
}

function stateOf(link: string, fixed: boolean, instant: boolean) {
  const now = performance.now()
  if (instant) return { fixed, age: 1e3 }
  const test = testUntil.get(link)
  if (test != null) {
    if (now < test) return { fixed: true, age: (now - (seen.get(link)?.at ?? now)) / 1000 }
    testUntil.delete(link)
    seen.set(link, { fixed, at: -Infinity })
  }
  const s = seen.get(link)
  // a generator first seen already fixed (a project opening, OBS loading) does not replay the burst
  if (!s) { seen.set(link, { fixed, at: -Infinity }); return { fixed, age: 1e3 } }
  if (s.fixed !== fixed) { s.fixed = fixed; s.at = fixed ? now : -Infinity }
  return { fixed, age: fixed ? (now - s.at) / 1000 : 1e3 }
}

/* ---------- shaders ---------- */

const COMMON = `
precision highp float;
const float TAU = 6.28318530718;
uniform float u_t, u_E, u_size, u_broken, u_fixed, u_age, u_pass, u_smoke, u_sparks;
uniform vec2 u_box;
uniform float u_round;
float h(float n) { return fract(sin(n) * 43758.5453); }
/** where the k-th burst of channel ch bursts out of the icon's edge (shared by the sparks and their flash) */
vec2 burstAt(float k, float ch, out float skip) {
  float bs = k * 13.7 + ch * 5.1;
  skip = h(bs) < 0.2 ? 1.0 : 0.0;
  float th = mix(0.1, 0.9, h(bs + 1.0)) * 3.14159;
  return vec2(cos(th) * u_box.x, sin(th) * u_box.y) * 0.96;
}
`

const PART_VS = COMMON + `
attribute vec4 a_seed;
attribute vec3 a_corner;
varying vec2 v_uv, v_q;
varying float v_a, v_kind, v_heat;
varying vec4 v_s;
void main() {
  float i = a_corner.z;
  vec2 c = a_corner.xy;
  v_uv = c; v_s = a_seed; v_heat = 0.0;
  vec2 pos = vec2(0.0), ax = vec2(1.0, 0.0), ay = vec2(0.0, 1.0);
  float sx = 0.0, sy = 0.0, alpha = 0.0;
  bool show = true;
  if (i < ${NS}.0) {
    // smoke: puffs rising off the top of the machine, growing and thinning; half behind it, half in front
    v_kind = 0.0;
    show = u_broken > 0.0 && (a_seed.w < 0.45) == (u_pass < 0.5) && h(i * 7.7) < u_smoke;
    float L = 4.0, q = (u_t + a_seed.x * L) / L, a = fract(q), k = floor(q);
    float r1 = h(i * 1.3 + k * 7.1), r2 = h(i * 2.9 + k * 3.7);
    vec2 p0 = vec2((r1 - 0.5) * 1.2 * u_box.x, (0.25 + r2 * 0.5) * u_box.y);
    pos = p0 + vec2(sin(a * 2.6 + a_seed.y * TAU) * 0.22 + (r1 - 0.5) * 0.6 * a, a * 2.2) * u_size;
    sx = sy = (0.28 + a * 0.95) * u_size;
    alpha = smoothstep(0.0, 0.12, a) * (1.0 - smoothstep(0.45, 1.0, a)) * u_broken;
    float ang = a_seed.z * TAU + a * 1.5;
    ax = vec2(cos(ang), sin(ang)); ay = vec2(-ax.y, ax.x);
    v_heat = 1.0 - a;
  } else if (i < ${NS + NK}.0) {
    // sparks: two channels of bursts (one every two seconds each), out of the edge and falling
    v_kind = 1.0;
    float j = i - ${NS}.0, ch = mod(j, 2.0);
    float tt = u_t - ch * 1.0 - a_seed.x * 0.08;
    float k = floor(tt / 2.0), bt = tt - k * 2.0;
    k = mod(k, 4.0);
    float skip;
    vec2 e = burstAt(k, ch, skip);
    float life = 0.45 + a_seed.y * 0.65;
    show = u_pass > 0.5 && u_broken > 0.0 && h(j * 5.3) < u_sparks && skip < 0.5 && bt < life && bt >= 0.0;
    vec2 dir = normalize(normalize(e) * 1.1 + vec2((a_seed.z - 0.5) * 1.8, 0.35 + a_seed.w * 0.9));
    vec2 v = dir * (1.3 + a_seed.w * 2.4) * sqrt(u_size);
    vec2 g = vec2(0.0, -4.6) * sqrt(u_size);
    vec2 head = e + v * bt + 0.5 * g * bt * bt;
    vec2 vel = v + g * bt;
    float vl = max(length(vel), 1e-3);
    ax = vel / vl; ay = vec2(-ax.y, ax.x);
    sx = 0.03 + vl * 0.045; sy = 0.026 + 0.014 * a_seed.z;
    pos = head - ax * sx;
    float lf = bt / life;
    alpha = (1.0 - lf * lf) * u_broken;
    v_heat = 1.0 - lf;
  } else {
    // light motes rising around a fixed generator, twinkling
    v_kind = 2.0;
    show = u_fixed > 0.0 && (a_seed.w < 0.5) == (u_pass < 0.5);
    float L = 4.0, q = (u_t + a_seed.x * L) / L, a = fract(q), k = floor(q);
    float th = h(i * 1.7 + k * 9.1) * TAU, rr = 1.0 + h(i * 4.1 + k) * 0.45 * u_size;
    pos = vec2(cos(th) * u_box.x * rr, sin(th) * u_box.y * rr) + vec2(sin(a * 4.0 + a_seed.y * TAU) * 0.08, a * 1.5 * u_size);
    sx = sy = (0.07 + a_seed.z * 0.08) * u_size;
    alpha = sin(a * 3.14159) * (0.65 + 0.35 * sin(u_t * TAU * 2.0 + a_seed.y * 20.0)) * u_fixed;
  }
  if (!show || alpha <= 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_a = 0.0; return; }
  v_a = alpha;
  vec2 P = pos + ax * c.x * sx + ay * c.y * sy;
  v_q = P / u_E;
  gl_Position = vec4(v_q, 0.0, 1.0);
}`

const PART_FS = `
precision highp float;
varying vec2 v_uv, v_q;
varying float v_a, v_kind, v_heat;
varying vec4 v_s;
uniform vec3 u_glow, u_spark;
float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y);
}
/** 1 inside, fading to 0 at the edge of the square the effects are drawn in (so it never shows) */
float inside(vec2 q) { return 1.0 - smoothstep(0.72, 0.98, max(abs(q.x), abs(q.y))); }
void main() {
  vec2 uv = v_uv;
  float d = length(uv);
  vec3 col;
  float a;
  float fade = inside(v_q);
  if (v_kind < 0.5) {
    // a puff of smoke: lumpy edge, darker in the middle, lit warm from below near the machine
    float n = noise(uv * 2.3 + v_s.xy * 17.0) * 0.6 + noise(uv * 5.0 + v_s.zw * 11.0) * 0.4;
    float m = 1.0 - smoothstep(0.25, 1.0, d + (n - 0.5) * 0.75);
    col = mix(vec3(0.07, 0.07, 0.08), vec3(0.36, 0.35, 0.37), n * (0.6 + 0.4 * (1.0 - d)));
    col += u_spark * 0.4 * v_heat * v_heat * v_heat * smoothstep(0.3, -1.0, uv.y);
    a = m * v_a * 0.6 * fade;
    gl_FragColor = vec4(col * a, a);
    return;
  }
  if (v_kind < 1.5) {
    // a spark: a streak, white-hot at its head, the spark colour, cooling to deep red
    float across = 1.0 - smoothstep(0.0, 1.0, abs(uv.y));
    float along = smoothstep(-1.0, 0.7, uv.x) * (1.0 - smoothstep(0.8, 1.0, uv.x));
    float core = across * along;
    vec3 cool = mix(vec3(0.75, 0.1, 0.02), u_spark, smoothstep(0.0, 0.55, v_heat));
    col = mix(cool, vec3(1.0, 0.97, 0.88), smoothstep(0.55, 1.0, v_heat) * pow(across, 3.0) * smoothstep(0.0, 1.0, uv.x));
    col = min(col * core * v_a * 1.5 * fade, vec3(1.0));
    gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
    return;
  }
  // a mote: a soft glowing dot with a little four-point star
  float g = exp(-d * d * 7.0);
  float star = max(0.0, 1.0 - abs(uv.x * uv.y) * 30.0) * max(0.0, 1.0 - d);
  col = min(mix(u_glow, vec3(1.0), g * g) * (g + star * 0.7) * v_a * fade, vec3(1.0));
  gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
}`

const FIELD_VS = `
attribute vec2 a_pos;
uniform float u_E;
varying vec2 v_p;
void main() { v_p = a_pos * u_E; gl_Position = vec4(a_pos, 0.0, 1.0); }`

const FIELD_FS = COMMON + `
varying vec2 v_p;
uniform vec3 u_glow, u_spark;
/** signed distance to the icon's outline (a rounded box; a circle when it is round), in icon radii */
float edge(vec2 p) {
  vec2 q = abs(p) - u_box + u_round;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_round;
}
void main() {
  vec2 p = v_p;
  float r = 1.0 + edge(p);
  float an = atan(p.y, p.x);
  vec3 col = vec3(0.0);
  float pulse = 0.8 + 0.2 * sin(u_t * TAU / 2.0);
  if (u_fixed > 0.0) {
    float burst = u_age < 2.0 ? 1.0 - u_age / 2.0 : 0.0;
    float out1 = max(r - 1.0, 0.0) / u_size;
    if (u_pass < 0.5) {
      // behind: a breathing aura, slowly turning rays, and the flash of the moment it got fixed
      float halo = exp(-out1 * 2.0) * smoothstep(0.55, 0.98, r);
      float rays = pow(0.5 + 0.5 * sin(an * 9.0 + u_t * TAU / 8.0), 10.0) + 0.8 * pow(0.5 + 0.5 * sin(an * 5.0 - u_t * TAU / 4.0 + 1.3), 12.0);
      rays *= exp(-out1 * 1.25) * smoothstep(0.9, 1.1, r);
      float b = halo * 0.8 * pulse + rays * (0.32 + 1.1 * burst) * pulse + burst * burst * exp(-out1 * 1.4) * 1.3;
      col = mix(u_glow, vec3(1.0), clamp(halo * halo * 0.35 + burst * 0.35, 0.0, 1.0)) * b;
    } else {
      // in front: a bright rim on the icon's edge, the shockwave, and the icon blooming white-green
      float rim = exp(-pow((r - 1.0) / 0.05, 2.0)) * 0.8 * pulse;
      float R = 1.0 + u_age * 1.7 * u_size, w = 0.06 + u_age * 0.12;
      float shock = exp(-pow((r - R) / w, 2.0)) * burst * 1.4;
      float bloom = burst * burst * burst * (1.0 - smoothstep(0.7, 1.05, r)) * 0.85;
      col = u_glow * (rim + shock) + mix(u_glow, vec3(1.0), 0.65) * bloom;
    }
    col *= u_fixed;
  }
  if (u_broken > 0.0) {
    if (u_pass < 0.5) {
      // behind: a dim ember glow, flickering like a machine about to give out
      float fl = 0.6 + 0.25 * sin(u_t * TAU * 3.0) * sin(u_t * TAU * 7.0 + 1.0) + 0.15 * sin(u_t * TAU * 13.0);
      float halo = exp(-max(r - 0.95, 0.0) * 2.8 / u_size) * smoothstep(0.55, 0.97, r);
      col += mix(vec3(0.9, 0.16, 0.04), u_spark, 0.45) * halo * 0.4 * fl * u_broken;
    } else {
      // in front: a flash where each burst of sparks comes out
      for (int c = 0; c < 2; c++) {
        float ch = float(c);
        float tt = u_t - ch * 1.0, k = floor(tt / 2.0), bt = tt - k * 2.0, skip;
        vec2 e = burstAt(mod(k, 4.0), ch, skip);
        float f = exp(-length(p - e) * 6.0) * exp(-bt * 9.0) * (1.0 - skip) * u_sparks;
        col += mix(u_spark, vec3(1.0, 0.96, 0.85), f) * f * 1.4 * u_broken;
      }
    }
  }
  // everything fades out before the edge of the square it is drawn in
  col = min(col * (1.0 - smoothstep(0.72, 0.98, max(abs(p.x), abs(p.y)) / u_E)), vec3(1.0));
  gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
}`

/* ---------- the engine ---------- */

interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null>; a: Record<string, number> }

let canvas: HTMLCanvasElement | null = null
let gl: WebGLRenderingContext | null = null
let failed = false
let part: Prog, field: Prog
let seeds: WebGLBuffer, corners: WebGLBuffer, quad: WebGLBuffer

function program(g: WebGLRenderingContext, vs: string, fs: string): Prog {
  const sh = (type: number, src: string) => {
    const s = g.createShader(type)!
    g.shaderSource(s, src)
    g.compileShader(s)
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) ?? 'shader')
    return s
  }
  const p = g.createProgram()!
  g.attachShader(p, sh(g.VERTEX_SHADER, vs))
  g.attachShader(p, sh(g.FRAGMENT_SHADER, fs))
  g.linkProgram(p)
  if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p) ?? 'link')
  const u: Prog['u'] = {}, a: Prog['a'] = {}
  for (let i = 0; i < g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i++) { const n = g.getActiveUniform(p, i)!.name; u[n] = g.getUniformLocation(p, n) }
  for (let i = 0; i < g.getProgramParameter(p, g.ACTIVE_ATTRIBUTES); i++) { const n = g.getActiveAttrib(p, i)!.name; a[n] = g.getAttribLocation(p, n) }
  return { p, u, a }
}

function init(): WebGLRenderingContext | null {
  if (gl) return gl
  if (failed || typeof document === 'undefined') return null
  canvas = document.createElement('canvas')
  canvas.width = canvas.height = PX
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null })
  canvas.addEventListener('webglcontextrestored', () => { failed = false })
  const g = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' })
  if (!g) { failed = true; return null }
  try {
    part = program(g, PART_VS, PART_FS)
    field = program(g, FIELD_VS, FIELD_FS)
  } catch (e) {
    console.warn('[lyro] generator effect shaders', e)
    failed = true
    return null
  }
  const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
  const sd = new Float32Array(N * 6 * 4), cr = new Float32Array(N * 6 * 3)
  const q = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]]
  for (let i = 0; i < N; i++) {
    const r = [hash(i * 1.91), hash(i * 3.17), hash(i * 4.33), hash(i * 6.7)]
    for (let v = 0; v < 6; v++) { sd.set(r, (i * 6 + v) * 4); cr.set([q[v][0], q[v][1], i], (i * 6 + v) * 3) }
  }
  const buf = (d: Float32Array) => { const b = g.createBuffer()!; g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, d, g.STATIC_DRAW); return b }
  seeds = buf(sd); corners = buf(cr); quad = buf(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]))
  gl = g
  return g
}

const rgbCache = new Map<string, [number, number, number]>()
function rgb(hex: string) {
  let c = rgbCache.get(hex)
  if (!c) { const n = parseInt(hex.slice(1), 16); c = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; rgbCache.set(hex, c) }
  return c
}

/** the icon's outline in icon radii: half extents and corner radius */
function outline(l: FrameLayer, R: number): [number, number, number] {
  const hx = l.w / 2 / R, hy = l.h / 2 / R
  const round = l.shape === 'circle' ? Math.min(hx, hy) : l.shape === 'rounded' ? Math.min(hx, hy, l.radius / R) : l.shape === 'rect' ? 0 : Math.min(hx, hy) * 0.5
  return [hx, hy, round]
}

/** Draw one pass (behind the icon or in front of it) of this icon's effects onto ctx. */
function drawPass(ctx: CanvasRenderingContext2D, l: FrameLayer, x: number, y: number, fx: GenFx, st: { fixed: boolean; age: number }, clock: number, pass: 0 | 1) {
  const g = init()
  if (!g || !canvas) return
  const R = Math.max(l.w, l.h) / 2
  if (R <= 0) return
  const E = 2.6 + 1.2 * fx.size
  const t = ((clock % GEN_LOOP) + GEN_LOOP) % GEN_LOOP
  // the smoke thins away over a second once fixed (and the glow fades in)
  const broken = st.fixed ? Math.max(0, 1 - st.age / 1.1) : 1
  const fixed = st.fixed ? Math.min(1, st.age / 0.25 + (st.age > 50 ? 1 : 0)) : 0
  if (broken <= 0 && fixed <= 0) return
  if (!st.fixed && fx.smoke <= 0 && fx.sparks <= 0 && pass === 1) return
  const [hx, hy, round] = outline(l, R)
  g.viewport(0, 0, PX, PX)
  g.clearColor(0, 0, 0, 0)
  g.clear(g.COLOR_BUFFER_BIT)
  g.enable(g.BLEND)
  g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA)
  const set = (P: Prog) => {
    g.useProgram(P.p)
    const u = P.u
    g.uniform1f(u.u_t, t); g.uniform1f(u.u_E, E); g.uniform1f(u.u_size, fx.size)
    g.uniform1f(u.u_broken, broken); g.uniform1f(u.u_fixed, fixed); g.uniform1f(u.u_age, Math.min(st.age, 1e3))
    g.uniform1f(u.u_pass, pass); g.uniform1f(u.u_smoke, fx.smoke); g.uniform1f(u.u_sparks, fx.sparks)
    g.uniform2f(u.u_box, hx, hy); g.uniform1f(u.u_round, round)
    if (u.u_glow) g.uniform3f(u.u_glow, ...rgb(fx.glowC))
    if (u.u_spark) g.uniform3f(u.u_spark, ...rgb(fx.sparkC))
  }
  // the light first, the particles over it
  set(field)
  g.bindBuffer(g.ARRAY_BUFFER, quad)
  g.enableVertexAttribArray(field.a.a_pos)
  g.vertexAttribPointer(field.a.a_pos, 2, g.FLOAT, false, 0, 0)
  g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
  set(part)
  g.bindBuffer(g.ARRAY_BUFFER, seeds)
  g.enableVertexAttribArray(part.a.a_seed)
  g.vertexAttribPointer(part.a.a_seed, 4, g.FLOAT, false, 0, 0)
  g.bindBuffer(g.ARRAY_BUFFER, corners)
  g.enableVertexAttribArray(part.a.a_corner)
  g.vertexAttribPointer(part.a.a_corner, 3, g.FLOAT, false, 0, 0)
  g.drawArrays(g.TRIANGLES, 0, N * 6)
  const S = E * R * 2
  ctx.drawImage(canvas, x + l.w / 2 - S / 2, y + l.h / 2 - S / 2, S, S)
}

/** Per frame: the repair effects of each generator icon in the doc (null when there are none). */
export function genFxFrame(doc: Doc, instant: boolean) {
  const texts = fxTexts(doc)
  if (!texts) return null
  const out = new Map<string, { fx: GenFx; st: { fixed: boolean; age: number } }>()
  for (const [link, t] of texts) out.set(link, { fx: t.genFx!, st: stateOf(link, isFixed(t, t.genFx!), instant) })
  return out
}

/** Draw the effects of icon `l` (a generator's frame), behind it (pass 0) or in front of it (pass 1). */
export function drawGenFx(ctx: CanvasRenderingContext2D, l: Layer, W: number, H: number, frame: ReturnType<typeof genFxFrame>, clock: number, pass: 0 | 1) {
  if (!frame || l.kind !== 'frame' || !l.link) return
  const g = frame.get(l.link)
  if (!g) return
  drawPass(ctx, l, layerX(l, W), layerY(l, H), g.fx, g.st, clock, pass)
}
