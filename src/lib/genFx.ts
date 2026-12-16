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
 * Style 'gears' adds three meshed gears in front of the icon. While broken they are jammed: they strain,
 * shudder and snap back, their teeth glowing hot where they grind (the sparks burst out there). As the
 * count nears the target they start creeping round, catching now and then, faster with every step;
 * once fixed they spin up and run smoothly, lit by the glow.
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

/* ---------- the gears ---------- */

const TAU = Math.PI * 2
/** teeth of gears A, B, C (A drives B, B drives C) and their module (pitch radius = module × teeth / 2), in icon radii */
const ZA = 12, ZB = 8, ZC = 6, MOD = 0.065
const RA = MOD * ZA / 2, RB = MOD * ZB / 2, RC = MOD * ZC / 2
/** directions A → B and B → C */
const ALPHA = 25 / 180 * Math.PI, BETA = -70 / 180 * Math.PI
const GA: [number, number] = [-0.32, -0.32]
const GB: [number, number] = [GA[0] + (RA + RB) * Math.cos(ALPHA), GA[1] + (RA + RB) * Math.sin(ALPHA)]
const GC: [number, number] = [GB[0] + (RB + RC) * Math.cos(BETA), GB[1] + (RB + RC) * Math.sin(BETA)]
/** starting phases that put a tooth of one gear into a gap of the next (stays meshed whatever the rotation) */
const PB = ALPHA + Math.PI - (Math.PI - ALPHA * ZA) / ZB
const PC = BETA + Math.PI - (Math.PI - (BETA - PB) * ZB) / ZC
/** where the teeth grind (sparks burst out here while jammed) */
const MESH_AB: [number, number] = [GA[0] + RA * Math.cos(ALPHA), GA[1] + RA * Math.sin(ALPHA)]
const MESH_BC: [number, number] = [GB[0] + RB * Math.cos(BETA), GB[1] + RB * Math.sin(BETA)]
/** the square the gears are drawn in: centre and half size, in icon radii */
const GVIEW = { x: -0.045, y: -0.25, half: 0.86 }
/** gear A's speed when running smoothly: a turn every 4 s (two per GEN_LOOP, so exports loop) */
const FULL = TAU / 4

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** 0 jammed … 1 running smoothly. They start creeping once half way to the target, faster with every step. */
function driveOf(k: number, fixed: boolean) {
  if (fixed) return 1
  return k < 0.5 ? 0 : 0.08 + 0.3 * ((k - 0.5) / 0.5) ** 1.2
}

/** a jammed gear trying to turn: strains forward with a shudder, then snaps back (period 2 s); 0..1 is how hard */
function strain(t: number) {
  const u = ((t / 2) % 1 + 1) % 1
  if (u < 0.55) { const s = smooth(0, 0.55, u); return { off: 0.1 * s + 0.012 * Math.sin(t * TAU * 14) * smooth(0.1, 0.55, u), heat: s } }
  if (u < 0.85) { const v = u - 0.55; return { off: 0.1 * Math.exp(-v * 22) * Math.cos(v * 55), heat: Math.exp(-v * 14) } }
  return { off: 0, heat: 0 }
}

/** per generator in the editor / OBS: gear A's angle and speed, eased so speed changes never jump */
const runs = new Map<string, { rot: number; spd: number; jam: number; at: number }>()

/**
 * Gear A's angle. Live, it is integrated (the speed eases to the new one when the count changes); in exports
 * it is a pure function of the clock that turns a whole number of teeth per GEN_LOOP, so the loop is seamless.
 */
function gearRot(link: string, drive: number, jam: number, instant: boolean, clock: number) {
  if (instant) {
    const n = drive > 0 ? Math.max(1, Math.round(24 * drive)) : 0
    return { rot: n * (TAU / ZA) * (((clock % GEN_LOOP) + GEN_LOOP) % GEN_LOOP) / GEN_LOOP, jam, drive }
  }
  const now = performance.now()
  const target = FULL * drive
  let r = runs.get(link)
  if (!r) { r = { rot: 0, spd: target, jam, at: now }; runs.set(link, r) }
  const dt = Math.min(0.1, Math.max(0, (now - r.at) / 1000))
  r.at = now
  // the jamming eases off (or back in) too, so a count change never makes the gears jump
  r.jam += (jam - r.jam) * (1 - Math.exp(-dt / 0.4))
  // spinning up takes a while, slowing down less
  r.spd += (target - r.spd) * (1 - Math.exp(-dt / (target > r.spd ? 1.2 : 0.5)))
  if (Math.abs(target - r.spd) < 1e-4) r.spd = target
  // 4π: a whole number of turns of every gear (B turns 1.5×, C 2× as fast)
  r.rot = (r.rot + r.spd * dt) % (TAU * 2)
  return { rot: r.rot, jam: r.jam, drive: Math.min(1, r.spd / FULL) }
}

export interface GearState { a: number; b: number; c: number; heat: number; jam: number; drive: number }

function gearState(link: string, k: number, fixed: boolean, instant: boolean, clock: number): GearState {
  const target = driveOf(k, fixed)
  const { rot: base, jam, drive } = gearRot(link, target, fixed ? 0 : Math.max(0, 1 - target / 0.3), instant, clock)
  const seed = (link.charCodeAt(0) + link.length * 7) % 10 / 10
  const st = strain(clock + seed * 2)
  // creeping along: catches now and then, less as it speeds up (none jammed or at full speed)
  const hitch = -0.05 * Math.min(1, drive * 8) * (1 - drive) * Math.max(0, Math.sin((clock + seed) * TAU)) ** 6
  const rot = base + st.off * jam + hitch
  return { a: rot, b: PB - rot * ZA / ZB, c: PC + rot * ZA / ZC, heat: st.heat * jam, jam, drive: target }
}

/* ---------- shaders ---------- */

const COMMON = `
precision highp float;
const float TAU = 6.28318530718;
uniform float u_t, u_E, u_size, u_broken, u_fixed, u_age, u_pass, u_smoke, u_sparks;
uniform vec2 u_box;
uniform float u_round;
/** gears style: where the teeth grind (the sparks burst out there instead of the icon's edge) */
uniform vec4 u_mesh;
uniform float u_gears;
float h(float n) { return fract(sin(n) * 43758.5453); }
/** where the k-th burst of channel ch bursts out of the icon's edge (shared by the sparks and their flash) */
vec2 burstAt(float k, float ch, out float skip) {
  float bs = k * 13.7 + ch * 5.1;
  skip = h(bs) < 0.2 ? 1.0 : 0.0;
  if (u_gears > 0.5) return ch < 0.5 ? u_mesh.xy : u_mesh.zw;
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

const GEAR_VS = `
attribute vec2 a_pos;
uniform vec3 u_view;
varying vec2 v_p;
void main() { v_p = u_view.xy + a_pos * u_view.z; gl_Position = vec4(a_pos, 0.0, 1.0); }`

const GEAR_FS = `
precision highp float;
const float TAU = 6.28318530718;
varying vec2 v_p;
/** angles of gears A, B, C */
uniform vec3 u_ph;
uniform vec2 u_ca, u_cb, u_cc;
uniform vec4 u_mesh;
uniform vec3 u_gear, u_glow, u_spark;
uniform float u_px, u_broken, u_fixed, u_heat, u_t;
float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y);
}
/** signed distance to a gear: trapezoid teeth on a rim, spokes, a hub and its axle hole */
float gear(vec2 q, float r, float z, float ph) {
  const float ADD = 0.055, DED = 0.05;
  float L = length(q);
  float a = atan(q.y, q.x) - ph;
  float f = fract(a * z / TAU + 0.5) - 0.5;
  // a tooth: wider at its root than its tip (as a fraction of the pitch), measured along the arc
  float fw = mix(0.29, 0.19, clamp((L - r + DED) / (ADD + DED), 0.0, 1.0));
  float tooth = max(L - r - ADD, (abs(f) - fw) * TAU * L / z);
  float d = min(tooth, L - r + DED);
  // the face: a rim, then spokes out to a hub (small gears are solid)
  float rin = r - DED - max(0.07, r * 0.2), hub = max(0.085, r * 0.33);
  float ns = z > 10.0 ? 5.0 : 4.0;
  float ds = (fract(a * ns / TAU + 0.5) - 0.5) * TAU / ns;
  float spoke = L * abs(sin(ds)) - r * 0.1;
  if (rin > hub + 0.02) d = max(d, -max(max(hub - L, L - rin), -spoke));
  return max(d, r * 0.12 - L);
}
vec4 shade(vec2 p, vec2 c, float r, float z, float ph) {
  vec2 q = p - c;
  if (length(q) > r + 0.08) return vec4(0.0);
  float d = gear(q, r, z, ph);
  float e = u_px;
  vec2 g = vec2(gear(q + vec2(e, 0.0), r, z, ph) - d, gear(q + vec2(0.0, e), r, z, ph) - d) / e;
  float gl = length(g);
  float dn = d / max(gl, 1.0);
  float cov = clamp(0.5 - dn / u_px, 0.0, 1.0);
  if (cov <= 0.0) return vec4(0.0);
  // a bevelled edge: the surface tilts outwards over the last few hundredths
  float hgt = clamp(-dn / 0.032, 0.0, 1.0);
  vec2 gd = g / max(gl, 1e-4);
  vec3 n = normalize(vec3(gd * (1.0 - hgt) * 1.7, 1.0));
  vec3 Ld = normalize(vec3(-0.5, 0.65, 0.75));
  float dif = max(dot(n, Ld), 0.0);
  float spec = pow(max(dot(n, normalize(Ld + vec3(0.0, 0.0, 1.0))), 0.0), 36.0);
  float L = length(q);
  // machined rings and a brushed sheen that stays facing the light as the gear turns
  float rings = 0.5 + 0.5 * sin(L * 300.0);
  float sheen = pow(abs(sin(atan(q.y, q.x) - 2.25)), 6.0);
  // rust while broken: it turns with the gear
  float cs = cos(ph), sn = sin(ph);
  vec2 lq = vec2(cs * q.x + sn * q.y, -sn * q.x + cs * q.y);
  float rn = noise(lq * 10.0 + c * 17.0) * 0.65 + noise(lq * 23.0 - c * 5.0) * 0.35;
  float rust = smoothstep(0.42, 0.78, rn) * 0.75 * u_broken;
  vec3 base = mix(u_gear, vec3(0.4, 0.19, 0.08), rust);
  // (the rings only on the flat face: on the bevel they would stripe the teeth)
  float face = smoothstep(0.6, 1.0, hgt);
  vec3 col = base * (0.24 + 0.9 * dif) + base * sheen * (0.28 + 0.08 * rings * face) * (1.0 - rust)
    + vec3(1.0) * spec * 0.75 * (1.0 - rust) + rings * face * 0.015;
  // fixed: the glow lights the edges and teeth
  float pulse = 0.8 + 0.2 * sin(u_t * TAU / 2.0);
  col += u_glow * u_fixed * ((1.0 - hgt) * 0.85 * pulse + 0.07);
  // jammed: hot where the teeth grind
  float hot = exp(-length(p - u_mesh.xy) * 14.0) + exp(-length(p - u_mesh.zw) * 14.0);
  col += mix(vec3(1.0, 0.25, 0.04), u_spark, 0.5) * hot * u_heat * 1.6;
  return vec4(min(col, vec3(1.0)) * cov, cov);
}
float shadowOf(vec2 p, vec2 c, float r, float z, float ph) {
  vec2 q = p - c;
  if (length(q) > r + 0.13) return 0.0;
  return 1.0 - smoothstep(-0.03, 0.05, gear(q, r, z, ph));
}
void main() {
  vec2 p = v_p;
  vec2 o = p - vec2(0.03, -0.045);
  float sh = max(max(shadowOf(o, u_ca, ${RA.toFixed(4)}, ${ZA}.0, u_ph.x), shadowOf(o, u_cb, ${RB.toFixed(4)}, ${ZB}.0, u_ph.y)), shadowOf(o, u_cc, ${RC.toFixed(4)}, ${ZC}.0, u_ph.z));
  vec4 col = vec4(0.0, 0.0, 0.0, sh * 0.5);
  vec4 c = shade(p, u_cc, ${RC.toFixed(4)}, ${ZC}.0, u_ph.z); col = c + col * (1.0 - c.a);
  c = shade(p, u_cb, ${RB.toFixed(4)}, ${ZB}.0, u_ph.y); col = c + col * (1.0 - c.a);
  c = shade(p, u_ca, ${RA.toFixed(4)}, ${ZA}.0, u_ph.x); col = c + col * (1.0 - c.a);
  gl_FragColor = col;
}`

/* ---------- the engine ---------- */

interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null>; a: Record<string, number> }

let canvas: HTMLCanvasElement | null = null
let gl: WebGLRenderingContext | null = null
let failed = false
let part: Prog, field: Prog, gearP: Prog | null = null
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

let gearFailed = false

/**
 * The three gears, in front of the icon. Rendered on their own into a corner of the GL canvas sized to how
 * big they show on screen (128–512 px: crisp on a big icon, cheap on a small one), then copied over.
 */
function drawGears(ctx: CanvasRenderingContext2D, l: FrameLayer, x: number, y: number, R: number, fx: GenFx, gs: GearState, broken: number, fixed: number, t: number) {
  const g = gl!
  if (!gearP) {
    if (gearFailed) return
    try { gearP = program(g, GEAR_VS, GEAR_FS) } catch (e) { console.warn('[lyro] gear shader', e); gearFailed = true; return }
  }
  const m = ctx.getTransform()
  const side = GVIEW.half * 2 * R
  const v = Math.min(PX, Math.max(128, Math.ceil(side * Math.hypot(m.a, m.b) / 64) * 64))
  g.viewport(0, 0, v, v)
  g.clearColor(0, 0, 0, 0)
  g.clear(g.COLOR_BUFFER_BIT)
  g.disable(g.BLEND)
  const P = gearP, u = P.u
  g.useProgram(P.p)
  g.uniform3f(u.u_view, GVIEW.x, GVIEW.y, GVIEW.half)
  g.uniform3f(u.u_ph, gs.a, gs.b, gs.c)
  g.uniform2f(u.u_ca, GA[0], GA[1]); g.uniform2f(u.u_cb, GB[0], GB[1]); g.uniform2f(u.u_cc, GC[0], GC[1])
  g.uniform4f(u.u_mesh, MESH_AB[0], MESH_AB[1], MESH_BC[0], MESH_BC[1])
  g.uniform3f(u.u_gear, ...rgb(fx.gearC)); g.uniform3f(u.u_glow, ...rgb(fx.glowC)); g.uniform3f(u.u_spark, ...rgb(fx.sparkC))
  g.uniform1f(u.u_px, GVIEW.half * 2 / v)
  g.uniform1f(u.u_broken, broken); g.uniform1f(u.u_fixed, fixed); g.uniform1f(u.u_heat, gs.heat * broken * fx.sparks); g.uniform1f(u.u_t, t)
  g.bindBuffer(g.ARRAY_BUFFER, quad)
  g.enableVertexAttribArray(P.a.a_pos)
  g.vertexAttribPointer(P.a.a_pos, 2, g.FLOAT, false, 0, 0)
  g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
  const cx = x + l.w / 2, cy = y + l.h / 2
  ctx.drawImage(canvas!, 0, PX - v, v, v, cx + (GVIEW.x - GVIEW.half) * R, cy - (GVIEW.y + GVIEW.half) * R, side, side)
}

/** Draw one pass (behind the icon or in front of it) of this icon's effects onto ctx. */
function drawPass(ctx: CanvasRenderingContext2D, l: FrameLayer, x: number, y: number, fx: GenFx, st: { fixed: boolean; age: number }, gs: GearState | null, clock: number, pass: 0 | 1) {
  const g = init()
  if (!g || !canvas) return
  const R = Math.max(l.w, l.h) / 2
  if (R <= 0) return
  const E = 2.6 + 1.2 * fx.size
  const t = ((clock % GEN_LOOP) + GEN_LOOP) % GEN_LOOP
  // the smoke thins away over a second once fixed (and the glow fades in)
  const broken = st.fixed ? Math.max(0, 1 - st.age / 1.1) : 1
  const fixed = st.fixed ? Math.min(1, st.age / 0.25 + (st.age > 50 ? 1 : 0)) : 0
  // gears: in front of the icon, under the smoke and sparks
  if (gs && pass === 1) drawGears(ctx, l, x, y, R, fx, gs, broken, fixed, t)
  if (broken <= 0 && fixed <= 0) return
  if (!st.fixed && fx.smoke <= 0 && fx.sparks <= 0 && pass === 1) return
  const [hx, hy, round] = outline(l, R)
  g.viewport(0, 0, PX, PX)
  g.clearColor(0, 0, 0, 0)
  g.clear(g.COLOR_BUFFER_BIT)
  // (the gears leave the quad buffer bound and blending off)
  g.enable(g.BLEND)
  g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA)
  const set = (P: Prog) => {
    g.useProgram(P.p)
    const u = P.u
    g.uniform1f(u.u_t, t); g.uniform1f(u.u_E, E); g.uniform1f(u.u_size, fx.size)
    g.uniform1f(u.u_broken, broken); g.uniform1f(u.u_fixed, fixed); g.uniform1f(u.u_age, Math.min(st.age, 1e3))
    g.uniform1f(u.u_pass, pass); g.uniform1f(u.u_smoke, fx.smoke); g.uniform1f(u.u_sparks, fx.sparks)
    g.uniform2f(u.u_box, hx, hy); g.uniform1f(u.u_round, round)
    g.uniform1f(u.u_gears, gs ? 1 : 0)
    if (gs) g.uniform4f(u.u_mesh, MESH_AB[0], MESH_AB[1], MESH_BC[0], MESH_BC[1])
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
export function genFxFrame(doc: Doc, instant: boolean, clock = 0) {
  const texts = fxTexts(doc)
  if (!texts) return null
  const out = new Map<string, { fx: GenFx; st: { fixed: boolean; age: number }; gs: GearState | null }>()
  for (const [link, t] of texts) {
    const fx = t.genFx!
    const st = stateOf(link, isFixed(t, fx), instant)
    out.set(link, { fx, st, gs: fx.style === 'gears' ? gearState(link, progressOf(t, fx), st.fixed, instant, clock) : null })
  }
  return out
}

/** how far the count has come from its start towards the target, 0..1 */
export function progressOf(t: TextLayer, fx: GenFx) {
  const start = t.countFrom ?? 5
  const m = t.text.match(LAST_NUMBER)
  const n = m ? Number(m[1]) : start
  const total = Math.abs(start - fx.fixAt)
  if (!total) return 1
  return Math.max(0, Math.min(1, (start > fx.fixAt ? start - n : n - start) / total))
}

/** for the inspector: 'jammed', 'starting' (creeping round) or 'running' */
export function gearPhase(t: TextLayer, fx: GenFx) {
  const d = driveOf(progressOf(t, fx), isFixed(t, fx))
  return d >= 1 ? 'running' : d > 0 ? 'starting' : 'jammed'
}

/** Draw the effects of icon `l` (a generator's frame), behind it (pass 0) or in front of it (pass 1). */
export function drawGenFx(ctx: CanvasRenderingContext2D, l: Layer, W: number, H: number, frame: ReturnType<typeof genFxFrame>, clock: number, pass: 0 | 1) {
  if (!frame || l.kind !== 'frame' || !l.link) return
  const g = frame.get(l.link)
  if (!g) return
  drawPass(ctx, l, layerX(l, W), layerY(l, H), g.fx, g.st, g.gs, clock, pass)
}
