import { FW_CHARGE, FW_SLOTS, FW_TRAIL } from './fireworks'

/**
 * The fireworks' shaders (drawn by WeatherEngine, see weatherGl.ts). Three passes, each one draw call:
 *
 *  - light: the sky lit by every burst (and the rockets), the smoke they leave lit by it, a glow along
 *    the bottom; soft, so drawn at a quarter of the resolution into a texture and stretched up;
 *  - burst: per shell a quad with the flash, the shockwave ring (with a colour fringe) and a lens streak;
 *  - sparks: per shell its rocket's trail sparks, its head, the anticipation sparks and its stars, each a
 *    quad stretched along its motion: a flipbook sprite at the head, a fading streak behind.
 *
 * Every spark's position is worked out in the vertex shader from the time since its shell's launch,
 * with linear drag and gravity in closed form: nothing is simulated, so any clock gives its frame.
 * Their random numbers come from the shell's seed (not from the slot it is in), so a shell looks the
 * same whichever slot it gets.
 */

const SLOT_UNIFORMS = `
uniform vec4 u_p[${FW_SLOTS}];  // burst x, y (px), radius (px), seconds since the burst (< 0 before)
uniform vec4 u_q[${FW_SLOTS}];  // launch x (px), rise (s), hang (s), seed
uniform vec4 u_c1[${FW_SLOTS}]; // colour, kind + 8 * stars (< 0: slot unused)
uniform vec4 u_c2[${FW_SLOTS}]; // second colour, flags (1 crackle, 2 two-colour centre, 4 two-tone, 8 a layer of the grand firework: no rocket of its own)
`

const HASH = `
vec4 hash41(float p) {
  vec4 p4 = fract(vec4(p) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}`

export const SPARK_VS = `
precision highp float;
attribute vec4 a_v; // slot, spark index, corner along (-1 head / 1 tail), corner across (-1..1)
uniform vec2 u_res;
uniform float u_unit, u_crackle;
${SLOT_UNIFORMS}
varying vec2 v_l;
varying vec2 v_cell;
varying float v_len, v_s, v_a, v_trail;
varying vec3 v_col;
${HASH}
const float TAU = 6.28318530718;
const float TRAIL = ${FW_TRAIL}.0;
const float CHARGE = ${FW_CHARGE}.0;

// per kind: life (s), drag, trail time (s), gravity (share of the height / s^2), star size
void kindOf(float k, out float life, out float drag, out float trail, out float grav, out float sz) {
  if (k < 0.5) { life = 1.45; drag = 2.7; trail = 0.05; grav = 0.15; sz = 1.0; }
  else if (k < 1.5) { life = 1.9; drag = 2.3; trail = 0.22; grav = 0.16; sz = 0.85; }
  else if (k < 2.5) { life = 1.5; drag = 2.9; trail = 0.06; grav = 0.12; sz = 1.05; }
  else if (k < 3.5) { life = 3.1; drag = 3.3; trail = 0.5; grav = 0.36; sz = 0.75; }
  else if (k < 4.5) { life = 2.3; drag = 1.5; trail = 0.32; grav = 0.30; sz = 2.1; }
  else { life = 1.6; drag = 2.9; trail = 0.05; grav = 0.10; sz = 1.0; }
}

vec2 rocketAt(float tl, vec4 p, vec4 q, out vec2 vel) {
  float y0 = u_res.y + 8.0 * u_unit;
  if (q.y <= 0.0) { vel = vec2(0.0, -1.0); return p.xy; }
  float u = clamp(tl / q.y, 0.0, 1.0);
  float e = 1.0 - (1.0 - u) * (1.0 - u);
  vec2 from = vec2(q.x, y0);
  vel = (p.xy - from) * 2.0 * (1.0 - u) / q.y;
  // a little wobble on the way up, settling as it slows
  float wob = sin(tl * 17.0 + q.w * 40.0) * 1.5 * u_unit * (1.0 - u);
  return mix(from, p.xy, e) + vec2(wob, 0.0);
}

void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_a = 0.0; }

void main() {
  int slot = int(a_v.x + 0.5);
  float idx = a_v.y;
  vec4 p = u_p[slot], q = u_q[slot], c1 = u_c1[slot], c2 = u_c2[slot];
  if (c1.w < 0.0) { hide(); return; }
  float kind = mod(c1.w, 8.0), count = floor(c1.w / 8.0);
  float life, drag, trail, grav, sz;
  kindOf(kind, life, drag, trail, grav, sz);
  float R = p.z, a = p.w;
  float tl = a + q.y + q.z;
  vec4 h = hash41(idx * 7.13 + q.w * 1000.0 + 1.0);
  // a layer of the grand firework rides on its main shell: only its stars
  if (mod(c2.w, 16.0) >= 8.0 && idx < TRAIL + 1.0 + CHARGE) { hide(); return; }
  float base = (6.0 + 4.5 * clamp(R / (0.17 * u_res.y), 0.4, 2.0)) * u_unit;

  vec2 pos, vel;
  float s, alpha, len;
  vec3 col;
  float frame = mod(floor(tl * 22.0 + h.w * 12.0), 12.0);
  v_trail = 0.75;

  if (idx < TRAIL) {
    // ---- the rocket's trail: sparks shed along the way up, falling and fading
    if (q.y <= 0.0) { hide(); return; }
    float born = q.y * (idx + h.x) / TRAIL;
    float age = tl - born, l = 0.35 + 0.4 * h.y;
    if (age < 0.0 || age > l) { hide(); return; }
    vec2 v0;
    vec2 at = rocketAt(born, p, q, v0);
    vec2 kick = vec2((h.z - 0.5) * 60.0, 20.0 + 30.0 * h.w) * u_unit;
    pos = at + kick * age + vec2(0.0, 0.5 * 0.25 * u_res.y * age * age);
    vel = kick + vec2(0.0, 0.25 * u_res.y * age);
    float k = age / l;
    s = base * 0.75 * (1.0 - 0.6 * k);
    alpha = (1.0 - k) * (0.75 + 0.6 * step(0.35, hash41(floor(tl * 30.0) + idx).x));
    col = mix(vec3(1.0, 0.86, 0.6), c1.rgb, 0.25);
    len = 0.0;
  } else if (idx < TRAIL + 1.0) {
    // ---- the rocket's head: climbing, then hanging at the top (anticipation): swelling, pulsing, a last pinch
    if (a >= 0.0) { hide(); return; }
    pos = rocketAt(min(tl, q.y), p, q, vel);
    float hp = q.y > 0.0 && tl < q.y ? 0.0 : clamp((tl - q.y) / q.z, 0.0, 1.0);
    float pulse = 0.5 + 0.5 * sin(hp * TAU * 3.0);
    float pinch = 1.0 - smoothstep(0.78, 1.0, hp) * 0.5;
    s = base * (q.y > 0.0 ? 1.2 : 0.7) * (1.0 + 2.2 * hp * hp + 0.4 * pulse * hp) * pinch;
    alpha = (q.y > 0.0 ? 1.2 : smoothstep(0.0, 0.5, hp)) * (1.0 + 1.5 * hp);
    col = mix(vec3(1.0, 0.9, 0.7), mix(vec3(1.0), c1.rgb, 0.35 + 0.25 * pulse), hp);
    if (hp > 0.0) vel = vec2(0.0, -1.0);
    len = q.y > 0.0 && hp == 0.0 ? min(length(vel) * 0.13, R * 0.7) : 0.0;
    v_trail = 0.9;
    frame = mod(floor(tl * 30.0), 12.0);
  } else if (idx < TRAIL + 1.0 + CHARGE) {
    // ---- anticipation: sparks drawn into the shell just before it bursts
    if (a >= 0.0 || tl < q.y) { hide(); return; }
    float hp = clamp((tl - q.y) / q.z, 0.0, 1.0);
    float an = (idx - TRAIL - 1.0) / CHARGE * TAU + h.x;
    vec2 dir = vec2(cos(an), sin(an));
    float d = R * (0.22 + 0.1 * h.y) * pow(1.0 - hp, 1.4);
    pos = p.xy + dir * d;
    vel = -dir;
    s = base * 0.6;
    alpha = smoothstep(0.0, 0.3, hp) * (1.0 - smoothstep(0.9, 1.0, hp)) * 1.5;
    col = mix(vec3(1.0), c1.rgb, 0.45);
    len = R * 0.12 * (1.0 - hp);
  } else {
    // ---- the burst's stars
    float j = idx - TRAIL - 1.0 - CHARGE;
    if (a < 0.0 || j >= count) { hide(); return; }
    float ls = life * (0.75 + 0.37 * h.z);
    float u = a / ls;
    if (u >= 1.0) { hide(); return; }
    vec3 d3;
    float speed = 1.0;
    bool pistil = false;
    if (kind > 1.5 && kind < 2.5) {
      // ring, tilted in 3D
      float th = j / count * TAU + q.w * TAU;
      vec3 r = vec3(cos(th), sin(th), 0.0);
      float tilt = 0.5 + 1.0 * fract(q.w * 7.3), roll = fract(q.w * 3.1) * 3.14159;
      r = vec3(r.x, r.y * cos(tilt), r.y * sin(tilt));
      d3 = vec3(r.x * cos(roll) - r.y * sin(roll), r.x * sin(roll) + r.y * cos(roll), r.z);
      speed = 0.97 + 0.06 * h.x;
    } else if (kind > 4.5) {
      // heart
      float th = j / count * TAU;
      float st = sin(th);
      vec2 hv = vec2(16.0 * st * st * st, -(13.0 * cos(th) - 5.0 * cos(2.0 * th) - 2.0 * cos(3.0 * th) - cos(4.0 * th))) / 17.0;
      float ro = (fract(q.w * 5.0) - 0.5) * 0.5;
      d3 = vec3(hv.x * cos(ro) - hv.y * sin(ro), hv.x * sin(ro) + hv.y * cos(ro), 0.0);
      speed = 0.98 + 0.04 * h.x;
    } else if (kind > 3.5) {
      // palm: a few thick comets
      float th = (j + 0.3 * h.x) / count * TAU + q.w * TAU;
      float z = (h.y - 0.5) * 0.6;
      d3 = vec3(cos(th), sin(th), 0.0) * sqrt(1.0 - z * z) + vec3(0.0, 0.0, z);
    } else {
      // a sphere of stars, evenly spread (golden spiral)
      float z = 1.0 - 2.0 * (j + 0.5) / count;
      float r = sqrt(max(0.0, 1.0 - z * z)), ph = j * 2.39996323 + q.w * TAU;
      d3 = vec3(r * cos(ph), r * sin(ph), z);
      speed = kind > 2.5 ? 0.8 + 0.25 * h.x : 0.9 + 0.14 * h.x;
      pistil = mod(c2.w, 4.0) >= 2.0 && j < count * 0.28;
      if (pistil) speed *= 0.42;
    }
    // linear drag and gravity, in closed form
    float e = exp(-drag * a);
    float g = grav * u_res.y;
    vec2 d = d3.xy * R * speed;
    pos = p.xy + d * (1.0 - e) + vec2(0.0, g * (a - (1.0 - e) / drag) / drag);
    vel = d * drag * e + vec2(0.0, g * (1.0 - e) / drag);
    float depth = d3.z * 0.5 + 0.5;
    vec3 tint = pistil ? c2.rgb : mix(c1.rgb, c2.rgb, kind > 2.5 && kind < 3.5 ? 0.0 : h.y * 0.3);
    // two-tone shells: one colour on each side
    if (mod(c2.w, 8.0) >= 4.0 && !pistil) tint = d3.x + 0.15 * sin(d3.y * 3.0) > 0.0 ? c1.rgb : c2.rgb;
    // willow burns gold
    if (kind > 2.5 && kind < 3.5) tint = mix(tint, vec3(1.0, 0.72, 0.32), 0.75);
    // white-hot at first, then its colour, cooling to an ember as it burns out
    col = mix(vec3(1.0, 0.96, 0.88), tint * 1.15, smoothstep(0.0, 0.16, u));
    col = mix(col, tint * vec3(1.0, 0.5, 0.22) + vec3(0.12, 0.03, 0.0), smoothstep(0.7, 1.0, u));
    s = base * sz * (1.3 - 0.45 * u) * (1.0 + 0.3 * exp(-a / 0.08)) * (0.85 + 0.3 * depth);
    // (fading in as they leave the flash: all together at the centre they would pile up into a disc)
    alpha = (1.0 + 1.2 * exp(-a / 0.1)) * smoothstep(0.0, 0.05, a) * (1.0 - smoothstep(0.72, 1.0, u)) * (0.72 + 0.28 * depth);
    // a twinkle as it burns low
    alpha *= 1.0 - 0.35 * smoothstep(0.5, 0.8, u) * step(0.5, hash41(floor(a * 26.0) + j * 3.1 + q.w * 50.0).x);
    if (mod(c2.w, 2.0) >= 1.0 && u_crackle > 0.5 && !pistil) {
      // crackle: each star bursts into a sharp pop and is gone
      float tp = 0.5 + 0.4 * h.w;
      if (u > tp + 0.07) { hide(); return; }
      if (u > tp) {
        frame = 12.0 + floor(h.x * 4.0);
        s *= 1.9;
        alpha *= 1.6 * (1.0 - (u - tp) / 0.07);
        col = mix(col, vec3(1.0, 0.95, 0.85), 0.7);
        vel = vec2(0.0);
      }
    }
    len = min(length(vel) * trail, R * 0.55);
    v_trail = kind > 2.5 && kind < 4.5 ? 0.95 : 0.7;
  }

  // a quad stretched along the motion: the sprite at the head, the streak behind it
  float sp = length(vel);
  vec2 dir = sp > 1e-3 ? vel / sp : vec2(0.0, -1.0);
  vec2 n = vec2(-dir.y, dir.x);
  float along = a_v.z < 0.0 ? -s : len + s;
  vec2 P = pos - dir * along + n * a_v.w * s;
  v_l = vec2(along, a_v.w * s);
  v_len = len; v_s = s; v_a = alpha; v_col = col;
  v_cell = vec2(mod(frame, 4.0), floor(frame / 4.0)) * 0.25;
  vec2 cl = P / u_res * 2.0 - 1.0;
  gl_Position = vec4(cl.x, -cl.y, 0.0, 1.0);
}`

export const SPARK_FS = `
precision mediump float;
uniform sampler2D u_book;
uniform float u_amount;
varying vec2 v_l;
varying vec2 v_cell;
varying float v_len, v_s, v_a, v_trail;
varying vec3 v_col;
void main() {
  if (v_a <= 0.0) discard;
  // the flipbook frame around the head
  vec2 qv = vec2(v_l.x, v_l.y) / v_s;
  float head = 0.0;
  // (a circle inside the cell: its square edge never shows, and no mip level bleeds in from the next frame)
  float rq = length(qv);
  if (rq < 1.0) head = texture2D(u_book, v_cell + (qv * 0.47 + 0.5) * 0.25).a * (1.0 - smoothstep(0.75, 1.0, rq));
  // the streak: thin, fading out behind
  float tr = 0.0;
  if (v_len > 0.5 && v_l.x > 0.0 && v_l.x < v_len) {
    float k = 1.0 - v_l.x / v_len;
    tr = exp(-pow(v_l.y / (v_s * 0.22), 2.0)) * k * k * v_trail;
  }
  vec3 c = 1.0 - exp(-v_col * (head * 1.25 + tr) * v_a * u_amount * 1.3);
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}`

export const BURST_VS = `
precision highp float;
attribute vec3 a_v; // slot, corner x, corner y (-1..1)
uniform vec2 u_res;
${SLOT_UNIFORMS}
varying vec2 v_d, v_e;
varying float v_R, v_a, v_h;
varying vec3 v_c1, v_c2;
void main() {
  int slot = int(a_v.x + 0.5);
  vec4 p = u_p[slot];
  float hang = u_q[slot].z;
  // (a layer of the grand firework has no anticipation of its own)
  float lo = mod(u_c2[slot].w, 16.0) >= 8.0 ? 0.0 : -hang;
  if (u_c1[slot].w < 0.0 || p.w < lo || p.w > 0.9) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_a = -9.0; return; }
  v_h = hang;
  // wide enough for the lens streak, tall enough for the ring
  vec2 ext = vec2(2.3, 1.3) * p.z;
  vec2 P = p.xy + a_v.yz * ext;
  v_d = a_v.yz * ext;
  v_e = a_v.yz;
  v_R = p.z; v_a = p.w;
  v_c1 = u_c1[slot].rgb; v_c2 = u_c2[slot].rgb;
  vec2 cl = P / u_res * 2.0 - 1.0;
  gl_Position = vec4(cl.x, -cl.y, 0.0, 1.0);
}`

export const BURST_FS = `
precision mediump float;
uniform float u_amount;
varying vec2 v_d, v_e;
varying float v_R, v_a, v_h;
varying vec3 v_c1, v_c2;
void main() {
  if (v_a < -8.0) discard;
  float a = v_a, R = v_R;
  float r = length(v_d);
  vec3 tint = mix(v_c1, v_c2, 0.3);
  vec2 e = abs(v_e);
  float win = (1.0 - smoothstep(0.7, 1.0, e.x)) * (1.0 - smoothstep(0.7, 1.0, e.y));
  if (a < 0.0) {
    // anticipation: a glow swelling and pulsing faster, and a ring of light drawn in, pinching shut
    float hp = clamp(1.0 + a / max(v_h, 0.01), 0.0, 1.0);
    float pulse = 0.65 + 0.35 * sin(hp * hp * 6.28318 * 4.0);
    float glow = exp(-pow(r / (R * (0.06 + 0.1 * hp)), 2.0)) * hp * hp * pulse * 0.9;
    float Ri = R * 0.55 * (1.0 - hp);
    float implode = exp(-pow((r - Ri) / (R * 0.012 + R * 0.03 * (1.0 - hp)), 2.0)) * smoothstep(0.0, 0.4, hp) * (1.0 - smoothstep(0.85, 1.0, hp)) * 0.5;
    vec3 ca = (mix(vec3(1.0), v_c1, 0.45) * glow + mix(vec3(1.0), tint, 0.5) * implode) * win;
    ca = min(ca * u_amount, vec3(1.0));
    gl_FragColor = vec4(ca, max(ca.r, max(ca.g, ca.b)));
    return;
  }
  // the flash: a white-hot core and a wider bloom
  float flash = exp(-a / 0.05) * exp(-pow(r / (0.13 * R), 2.0)) * 2.2 + exp(-a / 0.09) * exp(-r / (0.22 * R)) * 0.7 + exp(-a / 0.2) * exp(-pow(r / (0.8 * R), 2.0)) * 0.22;
  // the shockwave: a thin ring racing out ahead of the stars, slowing, widening and fading, with a faint
  // colour fringe, and a softer ripple trailing it
  float Rr = R * 1.12 * (1.0 - exp(-a * 8.0));
  float w = R * (0.007 + 0.035 * a);
  float fade = (1.0 - smoothstep(0.06, 0.5, a)) * smoothstep(0.0, 0.015, a);
  float ringR = exp(-pow((r - Rr * 1.012) / w, 2.0)), ringG = exp(-pow((r - Rr) / w, 2.0)), ringB = exp(-pow((r - Rr * 0.988) / w, 2.0));
  float ripple = exp(-pow((r - Rr * 0.8) / (w * 2.5), 2.0)) * 0.22;
  vec3 ring = (vec3(ringR, ringG, ringB) + ripple) * mix(vec3(1.0), tint, 0.5) * fade * 0.6;
  // the pressure wave inside it: a faint wash of light
  float wash = exp(-a / 0.22) * (1.0 - smoothstep(Rr * 0.55, Rr, r)) * 0.1;
  // a lens streak through the flash
  float streak = exp(-abs(v_d.y) / (0.012 * R)) * exp(-abs(v_d.x) / (1.1 * R)) * exp(-a / 0.11) * 0.8;
  vec3 c = vec3(1.0, 0.97, 0.92) * flash + ring + tint * wash + mix(vec3(1.0), tint, 0.6) * streak;
  // nothing reaches the quad's edge; a soft roll-off instead of clipping (no flat white disc)
  c = 1.0 - exp(-c * win * u_amount * 1.15);
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}`

/** the light pass; `nl` lights and `ns` puffs of smoke (fewer on devices with few fragment uniforms) */
export const lightFs = (nl: number, ns: number) => `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_t, u_amount, u_smokeOn;
uniform vec4 u_li[${nl * 2}]; // per light: x, y, radius (shares of the height), strength; colour, whiteness
uniform vec4 u_sm[${ns}];     // per puff: x, y, radius, density
float h1(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 3.7) * 0.3 + noise(p * 4.3 + 7.1) * 0.15; }
void main() {
  float aspect = u_res.x / u_res.y;
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec2 P = vec2(uv.x * aspect, uv.y);
  // the smoke here
  float smoke = 0.0;
  if (u_smokeOn > 0.5) {
    for (int i = 0; i < ${ns}; i++) {
      vec4 s = u_sm[i];
      if (s.w <= 0.0) continue;
      vec2 d = P - vec2(s.x * aspect, s.y);
      float g = exp(-dot(d, d) / (s.z * s.z));
      if (g < 0.01) continue;
      float n = fbm(P * 5.0 + vec2(s.x * 31.0, u_t * 0.05 + s.y * 17.0));
      smoke += s.w * g * smoothstep(0.25, 0.85, n);
    }
  }
  vec3 sky = vec3(0.0), lit = vec3(0.0), sum = vec3(0.0);
  for (int i = 0; i < ${nl}; i++) {
    vec4 L = u_li[i * 2], C = u_li[i * 2 + 1];
    if (L.w <= 0.0) continue;
    vec3 col = mix(C.rgb, vec3(1.0), C.w * 0.5) * L.w;
    vec2 d = P - vec2(L.x * aspect, L.y);
    float q = dot(d, d) / (L.z * L.z);
    // a bright pool around the burst, and a long faint reach across the sky
    sky += col * (exp(-q) * 0.5 + 0.12 / (1.0 + 6.0 * q));
    lit += col * (1.4 / (1.0 + 2.5 * q));
    sum += col;
  }
  vec3 c = sky * 0.55 + lit * smoke * 0.9 + vec3(0.03, 0.03, 0.04) * smoke;
  // the ground lit along the bottom, and the whole sky brightening a touch at each flash
  c += sum * exp(-(1.0 - uv.y) / 0.1) * 0.12 + sum * 0.025 * (1.0 - uv.y * 0.5);
  // a little noise so the wide, faint glow shows no bands
  c += (h1(gl_FragCoord.xy) - 0.5) / 255.0;
  c = clamp(c * u_amount, 0.0, 1.0);
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}`
