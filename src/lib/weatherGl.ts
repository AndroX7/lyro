import type { Weather } from '../types'
import { WEATHER_LOOP, gustsAt, stormAt, windAt } from './weather'
import { weatherAtlas } from './weatherAtlas'
import { BOLT_STRIDE, MAX_FLASHES, MAX_STRIKES, boltGeometry, stormGlow, thunderAt } from './thunder'
import { FW_PER, FW_SLOTS, fireworkBook, fireworksBuffers, fireworksFrame } from './fireworks'
import { BURST_FS, BURST_VS, SPARK_FS, SPARK_VS, lightFs } from './fireworksGl'

/**
 * The weather effects, drawn with WebGL.
 *
 * Particles (snow, leaves, flowers, light motes) are quads whose every property — where they are,
 * how they tumble in 3D, how they fade — is computed in the vertex shader from the clock and a few
 * random numbers fixed per particle. The CPU uploads a dozen uniforms per frame and issues one draw
 * call, however many particles there are; nothing is simulated, so the same clock gives the same
 * frame (editor, OBS, exports) and the loop is seamless.
 *
 * The atmosphere (mist, the summer sun / rays / clouds, the snowstorm haze) is a full-screen noise
 * shader rendered at half resolution into a texture and stretched up (it is soft anyway), which
 * quarters its cost.
 *
 * Each overlay frame draws up to two passes: "back" (under the text and elements) and "front" (over
 * them); depth mode sends far particles to the back pass and near ones to the front, for a sense of 3D.
 */

const MAX = 2600
/** particles per season at 1080p with amount = 1 */
const BASE: Record<string, number> = { winter: 1100, fall: 150, spring: 170, summer: 110 }
/** depth from which a particle counts as near (front pass in depth mode) */
const NEAR = 0.58

const PARTICLE_VS = `
precision highp float;
attribute vec4 a_seed;
attribute vec3 a_corner; // corner xy (-1..1), particle index
uniform vec2 u_res;
uniform float u_unit, u_t, u_loop, u_count, u_size, u_speed, u_wind, u_opacity, u_storm;
uniform int u_season;
uniform vec2 u_depth;
uniform vec4 u_gustA, u_gustB;
uniform vec4 u_flowers;
uniform float u_garden, u_palette, u_motes;
varying vec2 v_uv;
varying float v_alpha;
varying vec3 v_tint;

const float TAU = 6.28318530718;

vec2 cellUv(float c, vec2 q) {
  float cx = mod(c, 4.0), cy = floor(c / 4.0);
  return (vec2(cx, cy) + q) * 0.25;
}
mat3 rotX(float a) { float s = sin(a), c = cos(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotY(float a) { float s = sin(a), c = cos(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rotZ(float a) { float s = sin(a), c = cos(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
vec2 swirl(vec2 p, vec4 g) {
  if (g.w == 0.0) return p;
  vec2 r = p - g.xy;
  float a = g.w * exp(-dot(r, r) / (g.z * g.z));
  float s = sin(a), c = cos(a);
  return g.xy + vec2(c * r.x - s * r.y, s * r.x + c * r.y);
}
float wrapX(float x, float m) { float span = u_res.x + 2.0 * m; return mod(x, span) - m; }

void main() {
  vec2 corner = a_corner.xy;
  float idx = a_corner.z;
  float d = a_seed.x;
  v_tint = vec3(1.0);
  v_alpha = 0.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (idx >= u_count || d < u_depth.x || d >= u_depth.y) return;
  float tl = u_t / u_loop;
  vec2 pos;
  vec2 off;
  float cell;
  float alpha;

  if (u_season == 0) {
    // ---- winter: flakes; some only fall during a storm, when everything streaks with the wind
    bool stormOnly = a_seed.w > 0.74;
    float m = 60.0 * u_unit * u_size;
    float fallH = u_res.y + 2.0 * m;
    float falls = max(1.0, floor(u_speed * (0.8 + 2.2 * d) * u_loop / 8.0 + 0.5));
    float ph = fract(tl * falls + a_seed.y);
    float sway = sin(TAU * (ph * (1.0 + floor(a_seed.z * 3.0)) + a_seed.w)) * (6.0 + 18.0 * d) * u_unit;
    float drift = u_wind * ph * fallH * (0.45 + 0.6 * d);
    pos = vec2(wrapX(a_seed.z * (u_res.x + 2.0 * m) + sway + drift, m), -m + ph * fallH);
    float r = (2.0 + 7.5 * pow(d, 1.6)) * u_size * u_unit;
    bool big = d > 0.9 && r > 5.0 * u_unit;
    cell = big ? (a_seed.y > 0.5 ? 1.0 : 2.0) : (a_seed.z > 0.6 ? 3.0 : 0.0);
    float k = big ? r * 2.6 : r * 2.0;
    // a storm stretches flakes along their way (motion blur)
    vec2 vel = normalize(vec2(u_wind * (0.45 + 0.6 * d) * 1.0, 1.0));
    float stretch = 1.0 + u_storm * (1.5 + 2.5 * d) * (big ? 0.3 : 1.0);
    float spin = big ? TAU * (tl * floor(1.0 + a_seed.w * 3.0) + a_seed.z) : 0.0;
    vec2 c = (rotZ(spin) * vec3(corner, 0.0)).xy;
    vec2 side = vec2(-vel.y, vel.x);
    off = (side * c.x + vel * c.y * stretch) * k * 0.5;
    alpha = (0.35 + 0.6 * d) * (stormOnly ? u_storm : 1.0);
  } else if (u_season == 1) {
    // ---- fall: leaves fluttering down, tumbling in 3D, swirled by gusts
    float m = 120.0 * u_unit * u_size;
    float fallH = u_res.y + 2.0 * m;
    float falls = max(1.0, floor(u_speed * (0.5 + 0.9 * d) * u_loop / 10.0 + 0.5));
    float ph = fract(tl * falls + a_seed.y);
    float sway = sin(TAU * (ph * (2.0 + floor(a_seed.z * 3.0)) + a_seed.w)) * (30.0 + 60.0 * d) * u_unit * u_size;
    float drift = u_wind * ph * fallH * 0.5;
    pos = vec2(wrapX(a_seed.z * (u_res.x + 2.0 * m) + sway + drift, m), -m + ph * fallH);
    pos = swirl(swirl(pos, u_gustA), u_gustB);
    float size = (20.0 + 34.0 * d) * u_unit * u_size;
    float n = floor(a_seed.w * 4.0);
    // palettes: mixed = all four; red = maple / oak; gold = ginkgo / birch
    cell = u_palette == 1.0 ? 4.0 + mod(n, 2.0) : u_palette == 2.0 ? 6.0 + mod(n, 2.0) : 4.0 + n;
    float spins = floor(1.0 + a_seed.z * 2.0);
    // spin freely in the picture plane, rock back and forth in depth (never fully edge-on: no 'sticks')
    mat3 R = rotZ(TAU * (ph * spins + a_seed.y))
      * rotY(sin(TAU * (ph * (1.0 + floor(a_seed.w * 2.0)) + a_seed.z)) * 1.05)
      * rotX(sin(TAU * (ph * 2.0 + a_seed.w)) * 0.95);
    vec3 c3 = R * vec3(corner * size, 0.0);
    float persp = 900.0 / (900.0 - c3.z);
    off = c3.xy * persp;
    vec3 nrm = R * vec3(0.0, 0.0, 1.0);
    // light from the front: a leaf edge-on darkens, its back side is a little duller
    float shade = (0.5 + 0.5 * abs(nrm.z)) * (nrm.z < 0.0 ? 0.82 : 1.0);
    vec3 warm = u_palette == 1.0 ? vec3(1.08, 0.88, 0.82) : u_palette == 2.0 ? vec3(1.05, 1.02, 0.8) : vec3(1.0);
    v_tint = shade * mix(vec3(1.0), warm * (0.88 + 0.24 * a_seed.y), 0.8);
    alpha = 0.78 + 0.22 * d;
  } else if (u_season == 2) {
    // ---- spring: blossoms and petals drifting; a garden blooming along the bottom edge
    float kinds = u_flowers.x + u_flowers.y + u_flowers.z + u_flowers.w;
    float pick = floor(a_seed.y * max(kinds, 1.0));
    float k = 0.0;
    float acc = 0.0;
    for (int i = 0; i < 4; i++) {
      float on = i == 0 ? u_flowers.x : i == 1 ? u_flowers.y : i == 2 ? u_flowers.z : u_flowers.w;
      if (on > 0.5) { if (acc == pick) k = float(i); acc += 1.0; }
    }
    bool garden = u_garden > 0.5 && a_seed.w < 0.16;
    if (garden) {
      // grows open (with a small overshoot), sways, closes, then blooms again elsewhere
      float cycles = max(1.0, floor(u_loop / (5.0 + 4.0 * d)));
      float life = fract(tl * cycles + a_seed.y);
      float gen = floor(tl * cycles + a_seed.y);
      float x = fract(a_seed.z + gen * 0.618034) * u_res.x;
      float grow = smoothstep(0.0, 0.16, life);
      float pop = grow + sin(clamp(life / 0.16, 0.0, 1.0) * 3.14159) * 0.18;
      float scale = pop * (1.0 - smoothstep(0.82, 1.0, life));
      float size = (24.0 + 28.0 * d) * u_unit * u_size;
      pos = vec2(x, u_res.y - (8.0 + 70.0 * a_seed.x * a_seed.x) * u_unit);
      float tilt = sin(TAU * (tl * cycles * 2.0 + a_seed.z)) * 0.18 + (1.0 - grow) * 1.4;
      off = (rotZ(tilt) * vec3(corner * size * scale, 0.0)).xy;
      cell = 8.0 + k;
      alpha = scale > 0.001 ? 1.0 : 0.0;
    } else {
      float m = 90.0 * u_unit * u_size;
      float fallH = u_res.y + 2.0 * m;
      float falls = max(1.0, floor(u_speed * (0.35 + 0.6 * d) * u_loop / 10.0 + 0.5));
      float ph = fract(tl * falls + a_seed.y);
      float sway = sin(TAU * (ph * (1.0 + floor(a_seed.z * 2.0)) + a_seed.w)) * (40.0 + 50.0 * d) * u_unit * u_size;
      float drift = u_wind * ph * fallH * 0.45;
      pos = vec2(wrapX(a_seed.z * (u_res.x + 2.0 * m) + sway + drift, m), -m + ph * fallH);
      // loose petals for sakura and daisy, whole small flowers otherwise
      bool petal = a_seed.z > 0.45 && k < 2.0;
      cell = petal ? 12.0 + k : 8.0 + k;
      float size = (petal ? 10.0 + 10.0 * d : 15.0 + 17.0 * d) * u_unit * u_size;
      mat3 R = rotZ(TAU * (ph + a_seed.y))
        * rotY(sin(TAU * (ph * (1.0 + floor(a_seed.w * 2.0)) + a_seed.z)) * 0.9)
        * rotX(sin(TAU * (ph * 1.5 + a_seed.w)) * 0.8);
      vec3 c3 = R * vec3(corner * size, 0.0);
      off = c3.xy * (900.0 / (900.0 - c3.z));
      vec3 nrm = R * vec3(0.0, 0.0, 1.0);
      v_tint = vec3(0.72 + 0.28 * abs(nrm.z));
      alpha = 0.8 + 0.2 * d;
    }
  } else {
    // ---- summer: warm light motes rising slowly, a few twinkling
    if (u_motes < 0.5) return;
    float m = 40.0 * u_unit * u_size;
    float riseH = u_res.y + 2.0 * m;
    float rises = max(1.0, floor(u_speed * (0.3 + 0.5 * d) * u_loop / 12.0 + 0.5));
    float ph = fract(tl * rises + a_seed.y);
    float sway = sin(TAU * (ph * 2.0 + a_seed.w)) * 40.0 * u_unit;
    pos = vec2(wrapX(a_seed.z * (u_res.x + 2.0 * m) + sway + u_wind * ph * riseH * 0.3, m), u_res.y + m - ph * riseH);
    // small warm glints and some twinkling sparkles (soft discs read as smudges on a see-through overlay)
    bool spark = a_seed.w > 0.86;
    bool disc = false;
    cell = spark ? 15.0 : disc ? 14.0 : 3.0;
    float size = (spark ? 10.0 + 14.0 * d : disc ? 14.0 + 16.0 * d : 3.0 + 6.0 * d) * u_unit * u_size;
    v_tint = spark || disc ? vec3(1.0) : vec3(1.0, 0.93, 0.72);
    float tw = spark ? 0.35 + 0.65 * pow(0.5 + 0.5 * sin(TAU * (tl * 6.0 * rises + a_seed.y * 7.0)), 3.0) : 1.0;
    off = (rotZ(spark ? TAU * tl * 2.0 : 0.0) * vec3(corner * size, 0.0)).xy;
    // motes fade in from the bottom and out near the top
    alpha = (disc ? 0.45 : 0.55 + 0.45 * d) * tw * smoothstep(0.0, 0.15, ph) * (1.0 - smoothstep(0.75, 1.0, ph));
  }
  v_alpha = alpha * u_opacity;
  v_uv = cellUv(cell, corner * vec2(0.5, -0.5) + 0.5);
  vec2 px = pos + off;
  gl_Position = vec4(px.x / u_res.x * 2.0 - 1.0, 1.0 - px.y / u_res.y * 2.0, 0.0, 1.0);
}`

const PARTICLE_FS = `
precision mediump float;
uniform sampler2D u_atlas;
varying vec2 v_uv;
varying float v_alpha;
varying vec3 v_tint;
void main() {
  vec4 c = texture2D(u_atlas, v_uv);
  gl_FragColor = vec4(c.rgb * v_tint, c.a) * v_alpha;
}`

const QUAD_VS = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`

/** mist, the summer sky and the storm haze (premultiplied output) */
const ATMOS_FS = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_t, u_loop;
uniform float u_mist, u_density, u_cover, u_mspeed, u_reach, u_feather, u_thick;
uniform vec3 u_c1, u_c2, u_c3;
uniform float u_sky, u_sunX, u_rays, u_clouds, u_haze, u_skyA, u_wind;
const float TAU = 6.28318530718;

float h3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n3(p); p = p * 2.03 + vec3(1.7, 9.2, 4.1); a *= 0.5; } return s; }
float fbm3(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * n3(p); p = p * 2.07 + vec3(5.1, 1.3, 7.7); a *= 0.5; } return s; }

void main() {
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y); // 0,0 top left
  float ar = u_res.x / u_res.y;
  float th = TAU * fract(u_t / u_loop);
  vec4 outc = vec4(0.0);

  if (u_sky > 0.5) {
    // the sun just above the top edge, its glow, slowly turning rays and a few lens ghosts
    vec2 sun = vec2(u_sunX, -0.08);
    vec2 d = (uv - sun) * vec2(ar, 1.0);
    float r = length(d);
    vec3 warm = vec3(1.0, 0.9, 0.68);
    float glow = exp(-r * 2.6) * 0.75 + exp(-r * 9.0) * 0.6;
    float a = atan(d.y, d.x);
    float rays = 0.0;
    if (u_rays > 0.5) {
      rays = pow(0.5 + 0.5 * sin(a * 13.0 + sin(a * 4.0 + th) * 1.6 + th), 6.0) * 0.55 + pow(0.5 + 0.5 * sin(a * 7.0 - th * 2.0 + 1.3), 8.0) * 0.4;
      rays *= smoothstep(1.6, 0.05, r) * (0.75 + 0.25 * sin(th * 3.0 + a * 2.0));
    }
    vec3 col = warm * (glow + rays * 0.5);
    float al = clamp(glow * 0.85 + rays * 0.32, 0.0, 1.0);
    // a warm wash near the top
    float wash = (1.0 - smoothstep(0.0, 0.55, uv.y)) * 0.12;
    col += vec3(1.0, 0.84, 0.55) * wash;
    al = max(al, wash);
    // lens ghosts on the line from the sun through the centre
    for (int i = 1; i <= 3; i++) {
      float k = float(i) * 0.34;
      vec2 gpos = mix(sun, vec2(0.5, 0.55), k);
      float gd = length((uv - gpos) * vec2(ar, 1.0));
      float ring = smoothstep(0.05 + 0.02 * float(i), 0.0, gd) * (0.08 + 0.03 * float(i));
      col += vec3(0.8, 0.95, 1.0) * ring;
      al = max(al, ring);
    }
    outc = vec4(col * al, al) * u_skyA;
    // thin white clouds drifting along the top (wrapped around a cylinder so they loop seamlessly)
    if (u_clouds > 0.5 && uv.y < 0.42) {
      float ang = TAU * (uv.x * 0.5 + fract(u_t / u_loop) * (u_wind >= 0.0 ? 1.0 : -1.0));
      vec3 q = vec3(cos(ang) * 1.6, sin(ang) * 1.6, uv.y * 5.5);
      float n = fbm(q * 1.3 + vec3(0.0, 0.0, th * 0.05));
      float c = smoothstep(0.42, 0.7, n) * (1.0 - smoothstep(0.1, 0.38, uv.y)) * 0.95 * u_skyA;
      vec3 cc = mix(vec3(0.93, 0.96, 1.0), vec3(1.0), smoothstep(0.45, 0.75, n));
      outc = vec4(cc * c, c) + outc * (1.0 - c);
    }
  }

  if (u_mist > 0.5) {
    // drifting, swirling fog: domain-warped noise moving round a circle in noise space (so it loops)
    vec2 p = uv * vec2(ar, 1.0) * 1.6;
    vec2 o1 = vec2(cos(th), sin(th)) * 0.6 * u_mspeed;
    vec2 o2 = vec2(cos(2.0 * th + 1.0), sin(th * 2.0)) * 0.35 * u_mspeed;
    float w1 = fbm3(vec3(p + o1, 1.7));
    float w2 = fbm3(vec3(p + o2 + 5.2, 3.1));
    float f = fbm(vec3(p * 1.2 + vec2(w1, w2) * 1.6 + o2, 4.3));
    float mask;
    // reach: how far in from where it gathers (0 = a thin band, 1 = all the way); the inner boundary
    // wavers with the fog itself so it never looks like a shape, and feather softens it
    float edge = u_reach + (w1 - 0.5) * (0.12 + 0.25 * u_feather);
    float soft = 0.04 + 0.5 * u_feather;
    if (u_cover < 0.5) {
      // edges: distance in from the sides and the bottom (the top counts half as much), 0 at an edge, 1 at the centre
      float dx = min(uv.x, 1.0 - uv.x) * 2.0;
      float dy = (1.0 - uv.y) * 1.15;
      float dt = uv.y * 2.3;
      float dn = min(min(dx, dy), dt);
      mask = 1.0 - smoothstep(edge - soft, edge + soft * 0.35, dn);
      // thicker right at the edge
      mask *= 0.75 + 0.25 * (1.0 - smoothstep(0.0, max(edge, 0.05), dn));
    } else if (u_cover < 1.5) {
      // ground: rises from the bottom up to the reach share of the height
      mask = 1.0 - smoothstep(edge - soft, edge + soft * 0.35, 1.0 - uv.y);
    } else {
      // everywhere: a clear patch in the middle that shrinks as reach grows (none at full reach)
      float dc = length((uv - 0.5) * vec2(1.0, 1.15)) / 0.7;
      float hole = 1.0 - edge;
      mask = 0.85 * smoothstep(hole - soft, hole + soft * 0.35, dc);
    }
    // a soft body, plus thin bright tendrils (ridged noise along the warped flow) like curling smoke
    // thickness: thin = only the densest swirls show (wispy, lots of clear gaps); thick = the gaps fill in
    float tk = u_thick - 0.4;
    float body = smoothstep(0.3 - 0.32 * tk, 0.78 - 0.4 * tk, f);
    float rid = 1.0 - abs(2.0 * fbm3(vec3(p * 2.3 + vec2(w2, w1) * 2.2 - o1 * 0.7, 6.1)) - 1.0);
    float wisp = pow(smoothstep(0.35, 1.0, rid), 2.2) * smoothstep(0.25, 0.6, f + 0.15);
    float a = clamp(body * 0.75 + wisp * 0.6, 0.0, 1.0);
    // and the inside gets heavier (thin keeps it airy)
    a = 1.0 - pow(1.0 - a, max(0.35, 1.0 + 2.2 * tk));
    a *= mask * min(1.0, u_density * 1.35);
    // colours: a gradient up the screen, shifted by the swirls; the tendrils glow towards the light colour
    float g = clamp(1.0 - uv.y + (w2 - 0.5) * 0.8, 0.0, 1.0);
    vec3 col = g < 0.5 ? mix(u_c1, u_c2, g * 2.0) : mix(u_c2, u_c3, (g - 0.5) * 2.0);
    col = mix(col, u_c3, clamp(wisp * 0.6, 0.0, 1.0));
    col = mix(col, vec3(1.0), pow(clamp(f, 0.0, 1.0), 4.0) * 0.25 + wisp * 0.1);
    vec4 m = vec4(col * a, a);
    outc = m + outc * (1.0 - m.a);
  }

  if (u_haze > 0.001) {
    // snowstorm: white streaks blowing across
    vec3 q = vec3(uv.x * 2.2 + cos(th) * 1.5, uv.y * 7.0 + sin(th) * 1.5, th * 0.3);
    float n = fbm3(q);
    float a = smoothstep(0.38, 0.9, n) * u_haze * 0.55 * u_skyA;
    vec4 h = vec4(vec3(0.94, 0.97, 1.0) * a, a);
    outc = h + outc * (1.0 - h.a);
  }
  gl_FragColor = outc;
}`

/**
 * Aurora wave: four layers of glossy ribbons along the bottom, back (taller, dimmer, slower) to front.
 * Each ribbon is a sheet seen edge-on: lit by its slope (a fake normal, for depth), with a bright
 * specular rim on its crest, a sheen band just under it, a highlight travelling along it and a glow
 * above. Analytic (sines + cheap 1D noise), full resolution so the rims stay crisp, and skipped above
 * its reach. All motion uses whole multiples of the loop angle, so it loops seamlessly.
 */
/** the aurora is drawn only over the bottom band it can reach (u_top: its top edge in clip space) */
const AURORA_VS = `
attribute vec2 a_pos;
uniform float u_top;
varying vec2 v_uv;
void main() {
  float y = mix(-1.0, u_top, a_pos.y * 0.5 + 0.5);
  v_uv = vec2(a_pos.x * 0.5 + 0.5, y * 0.5 + 0.5);
  gl_Position = vec4(a_pos.x, y, 0.0, 1.0);
}`

const AURORA_FS = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_t, u_loop, u_reach, u_shape, u_soft, u_glow, u_speed, u_amount;
uniform vec3 u_c1, u_c2, u_c3;
const float TAU = 6.28318530718;

float h1(float n) { return fract(sin(n) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
vec3 grad(float g) { g = clamp(g, 0.0, 1.0); return g < 0.5 ? mix(u_c1, u_c2, g * 2.0) : mix(u_c2, u_c3, (g - 0.5) * 2.0); }

/** height (0 = bottom, 1 = top) of ribbon i's crest at x */
float crest(float x, float fi, float th) {
  float cx = x * 2.0 - 1.0;
  // sides: a valley rising at both edges (like a wave curling up); centre: a hill; even: level
  float bowl = u_shape < 0.5 ? 0.25 + 0.75 * cx * cx : u_shape < 1.5 ? 0.62 : 1.0 - 0.75 * cx * cx;
  float s = max(1.0, floor(u_speed + 0.5));
  float w = 0.07 * sin(x * TAU * (0.9 + 0.3 * fi) + th * (1.0 + fi) * s + fi * 1.9)
          + 0.035 * sin(x * TAU * 2.2 - th * 2.0 * s + fi * 2.7)
          + 0.05 * (n1(x * 5.0 + fi * 11.0 + sin(th + fi) * 1.4) - 0.5);
  return u_reach * (bowl * (1.18 - 0.2 * fi) + w);
}

void main() {
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  float yb = 1.0 - uv.y;
  // nothing to draw above the tallest crest and its glow (the glow reaches further when soft)
  float cut = u_reach * 1.35 + 0.08 + 0.42 * u_soft + 0.12 * u_glow;
  if (yb > cut) { gl_FragColor = vec4(0.0); return; }
  float th = TAU * fract(u_t / u_loop);
  float aa = 1.5 / u_res.y + u_soft * 0.012;
  float px = 1.0 / u_res.x;
  vec4 acc = vec4(0.0);
  // a soft floor of light under everything
  float floorA = (1.0 - smoothstep(0.0, u_reach * 0.7, yb)) * 0.28 * u_glow;
  acc = vec4(grad(0.5) * floorA, floorA * 0.8);
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float front = fi / 3.0;
    float top = crest(uv.x, fi, th);
    float slope = (crest(uv.x + 6.0 * px, fi, th) - top) / (6.0 * px) * (u_res.y / u_res.x);
    float d = top - yb;               // > 0 inside the ribbon (below its crest)
    float thick = u_reach * (0.22 + 0.12 * fi);
    float v = clamp(d / thick, 0.0, 1.0);
    // colour runs along the ribbon, each layer a little shifted, drifting slowly
    vec3 base = grad(uv.x * 0.9 + 0.05 + (fi - 1.5) * 0.08 + 0.06 * sin(th + fi * 1.3));
    // lit from the upper right: surfaces tilted towards it are brighter (depth)
    float lit = 0.62 + 0.38 * clamp(0.5 + slope * 1.6, 0.0, 1.0);
    // inside: solid at the crest, falling into shadow below (the dark folds between ribbons)
    float body = smoothstep(-aa, aa, d) * (1.0 - smoothstep(0.35, 1.0, v) * 0.85);
    vec3 col = base * lit * (0.3 + 0.7 * (1.0 - v));
    // specular rim on the crest, a sheen band below it, a highlight travelling along
    float trav = 0.55 + 0.9 * pow(0.5 + 0.5 * sin(uv.x * TAU * 1.4 - th * 2.0 + fi * 2.1), 6.0);
    float rim = exp(-max(d, 0.0) / (0.003 + 0.01 * u_soft)) * smoothstep(-aa * 2.0, 0.0, d);
    float sheen = exp(-pow((d - thick * 0.16) / (thick * 0.07 + 0.002), 2.0));
    col += mix(base, vec3(1.0), 0.65) * rim * u_glow * trav * 1.1;
    col += vec3(1.0) * sheen * 0.22 * u_glow * lit;
    float a = clamp(body + rim * u_glow * 0.6, 0.0, 1.0);
    // back layers sit deeper: dimmer and a touch see-through
    float depth = 0.45 + 0.55 * front;
    vec4 layer = vec4(col * a * depth, a * (0.55 + 0.45 * front));
    // a glow just above the crest
    float halo = exp(min(d, 0.0) / (0.025 + 0.07 * u_soft)) * (d < 0.0 ? 1.0 : 0.0) * 0.32 * u_glow * depth;
    layer += vec4(mix(base, vec3(1.0), 0.3) * halo, halo * 0.75) * (1.0 - layer.a);
    acc = layer + acc * (1.0 - layer.a);
  }
  // fade out before the cut, so there is never a line where drawing stops
  gl_FragColor = acc * u_amount * (1.0 - smoothstep(cut - 0.1, cut, yb));
}`

/**
 * Lightning: every strike's bolt is in one static buffer (see thunder.ts); per frame a dozen uniforms
 * say how far each has grown and how bright it is, and segments of strikes not showing (or forks over
 * the branches setting, or not grown yet) collapse to nothing in the vertex shader. Each segment is a
 * quad around a capsule: a white-hot core, the glow colour around it, and a wide haze, drawn with MAX
 * blending so the joints and crossing forks never add up into beads. Bolts live in 3D: each at its own
 * depth (far = smaller, dimmer, hazier) and turning slowly, with perspective.
 */
const BOLT_VS = `
precision highp float;
attribute vec3 a_a, a_b;
attribute vec4 a_c, a_d;
uniform vec2 u_res;
uniform float u_width, u_glow, u_branch;
uniform vec4 u_st[${MAX_STRIKES}];
uniform vec4 u_sp[${MAX_STRIKES}];
varying vec2 v_p;
varying float v_len, v_w, v_r, v_b, v_far;

vec2 place(vec3 q, vec4 sp, float shift, float L) {
  float c = cos(sp.z), s = sin(sp.z);
  float x = q.x * c + q.z * s, z = -q.x * s + q.z * c;
  // the channel shifts a little on each re-strike
  x += sin(q.y * 31.0 + shift) * 0.012 * q.y + sin(q.y * 73.0 + shift * 1.7) * 0.004;
  return vec2(sp.x * u_res.x + x * L / (1.0 + z * 0.55), max(q.y, -0.04) * L);
}

void main() {
  int i = int(a_c.z + 0.5);
  vec4 st = u_st[i], sp = u_sp[i];
  if (st.x < 0.003 || a_d.z > u_branch || a_d.x >= st.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_b = 0.0; return; }
  float k = mix(1.0, 0.6, sp.y);
  // the strike's length in px (a bolt: down by the reach; a crawler: across the top)
  float L = sp.w;
  vec3 bq = mix(a_a, a_b, clamp((st.y - a_d.x) / max(a_d.y - a_d.x, 1e-5), 0.0, 1.0));
  vec2 A = place(a_a, sp, st.z, L), B = place(bq, sp, st.z, L);
  vec2 dv = B - A;
  float len = length(dv);
  vec2 dir = len > 1e-3 ? dv / len : vec2(0.0, 1.0);
  vec2 n = vec2(-dir.y, dir.x);
  float w = max(0.8, 2.5 * u_width * (u_res.y / 1080.0) * a_c.w * k);
  float R = w * (8.0 + 22.0 * u_glow);
  vec2 P = mix(A, B, a_c.x) + dir * (a_c.x * 2.0 - 1.0) * R + n * a_c.y * R;
  v_p = vec2(dot(P - A, dir), a_c.y * R);
  v_len = len; v_w = w; v_r = R;
  v_b = st.x * a_d.w * mix(1.0, 0.72, sp.y);
  v_far = sp.y;
  vec2 cl = P / u_res * 2.0 - 1.0;
  gl_Position = vec4(cl.x, -cl.y, 0.0, 1.0);
}`

const BOLT_FS = `
precision highp float;
varying vec2 v_p;
varying float v_len, v_w, v_r, v_b, v_far;
uniform vec3 u_c1, u_c2, u_c3;
uniform float u_glow, u_amount;
void main() {
  float d = length(vec2(v_p.x - clamp(v_p.x, 0.0, v_len), v_p.y));
  float core = 1.0 - smoothstep(v_w * 0.4, v_w * 1.05, d);
  float glow = exp(-d / (v_r * 0.12)) * (0.55 + 0.45 * u_glow);
  // the haze fades to nothing before the quad's edge, so it never shows a rim
  float haze = exp(-d / (v_r * 0.3)) * (0.25 + 0.5 * u_glow) * (1.0 - smoothstep(0.55 * v_r, v_r, d));
  vec3 mid = mix(u_c2, u_c3, v_far * 0.65);
  vec3 col = u_c3 * haze + mid * glow + mix(u_c1, vec3(1.0), 0.3) * core * (1.0 - 0.4 * v_far);
  col = min(col * v_b * u_amount, vec3(1.0));
  gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
}`

/** each strike lights up the top of the screen around where it lands (no clouds: just light) */
const FLASH_VS = `
attribute vec2 a_pos;
uniform float u_bot;
varying vec2 v_uv;
void main() {
  float y = mix(u_bot, 1.0, a_pos.y * 0.5 + 0.5);
  v_uv = vec2(a_pos.x * 0.5 + 0.5, y * 0.5 + 0.5);
  gl_Position = vec4(a_pos.x, y, 0.0, 1.0);
}`

const FLASH_FS = `
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_reach, u_amount, u_glowAmb;
uniform vec3 u_c2, u_c3;
uniform vec4 u_fl[${MAX_FLASHES}];
void main() {
  float aspect = u_res.x / u_res.y;
  float top = 1.0 - v_uv.y;
  vec3 col = vec3(0.0);
  float sum = 0.0;
  for (int i = 0; i < ${MAX_FLASHES}; i++) {
    vec4 f = u_fl[i];
    float rx = (v_uv.x - f.x) * aspect / (0.7 - 0.2 * f.z);
    float ry = top / (u_reach * 0.8 + 0.1);
    col += mix(u_c2, u_c3, 0.45 + 0.4 * f.z) * exp(-(rx * rx * 1.6 + ry * ry * 2.4)) * f.y * (1.0 - 0.45 * f.z);
    sum += f.y;
  }
  // and a thin band of light along the whole top edge
  col += u_c3 * exp(-top / 0.07) * min(sum, 1.5) * 0.22;
  // the storm's own glow, rumbling along the top between strikes
  col += mix(u_c2, u_c3, 0.65) * exp(-top / (u_reach * 0.45 + 0.06)) * u_glowAmb;
  sum += u_glowAmb;
  // a little noise so the wide, faint glow shows no bands
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0 * step(0.004, sum);
  col = clamp(col * u_amount * 0.95, 0.0, 1.0);
  gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
}`

const BLIT_FS = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
void main() { gl_FragColor = texture2D(u_tex, v_uv); }`

type Uniforms = Record<string, WebGLUniformLocation | null>

interface Prog { p: WebGLProgram; u: Uniforms; a: Record<string, number> }

export interface PassContent {
  /** draw particles with depth in [lo, hi) */
  particles: [number, number] | null
  /** the back pass draws the atmosphere under the particles; the front pass over them (mist veils them) */
  atmosFirst: boolean
  mist: boolean
  aurora: boolean
  thunder: boolean
  fireworks: boolean
  sky: boolean
  haze: boolean
  /** an export: everything must be drawn now (nothing waits for idle time) */
  instant?: boolean
}

/** the size the weather is drawn at: at most 2560 wide (see render) */
const cwOf = (W: number) => Math.max(1, Math.round(W * Math.min(1, 2560 / W)))
const chOf = (W: number, H: number) => Math.max(1, Math.round(H * Math.min(1, 2560 / W)))

/**
 * One WebGL context and its canvas. The overlay renderer has one; the season previews in the
 * inspector another (so the big canvas is never resized for a thumbnail).
 */
export class WeatherEngine {
  private canvas: HTMLCanvasElement
  private gl: WebGLRenderingContext | null = null
  private failed = false
  private particle!: Prog
  private atmos!: Prog
  private aurora!: Prog
  private blit!: Prog
  private bolt!: Prog
  private flash!: Prog
  private bolts: { vb: WebGLBuffer; ib: WebGLBuffer; n: number } | null = null
  private minmax: EXT_blend_minmax | null = null
  private st = new Float32Array(MAX_STRIKES * 4)
  private sp = new Float32Array(MAX_STRIKES * 4)
  private fl = new Float32Array(MAX_FLASHES * 4)
  private seeds!: WebGLBuffer
  private corners!: WebGLBuffer
  private quad!: WebGLBuffer
  private atlasTex!: WebGLTexture
  private fbo: { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number } | null = null
  /** fireworks: built at first use (a failure there leaves the rest of the weather working) */
  private fw: { spark: Prog; burst: Prog; light: Prog; sparkBuf: WebGLBuffer; burstBuf: WebGLBuffer; book: WebGLTexture; fbo: { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number } | null } | null = null
  private fwFailed = false
  /** lights and puffs of smoke the light pass takes (fewer where the GPU has few fragment uniforms) */
  private fwLights = 12
  private fwSmoke = 10
  private fwb = fireworksBuffers(12, 10)

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.gl = null; this.fbo = null; this.bolts = null; this.fw = null })
    this.canvas.addEventListener('webglcontextrestored', () => { this.failed = false })
  }

  /** false when WebGL is not available (the caller falls back) */
  get ok() { return !!this.init() }

  private init(): WebGLRenderingContext | null {
    if (this.gl) return this.gl
    if (this.failed) return null
    const gl = this.canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' })
    if (!gl) { this.failed = true; return null }
    try {
      this.particle = program(gl, PARTICLE_VS, PARTICLE_FS)
      this.atmos = program(gl, QUAD_VS, ATMOS_FS)
      this.aurora = program(gl, AURORA_VS, AURORA_FS)
      this.blit = program(gl, QUAD_VS, BLIT_FS)
      this.bolt = program(gl, BOLT_VS, BOLT_FS)
      this.flash = program(gl, FLASH_VS, FLASH_FS)
    } catch (e) {
      console.warn('[lyro] weather shaders', e)
      this.failed = true
      return null
    }
    // per particle: 6 vertices (two triangles), each with the particle's 4 random numbers and its corner
    const seeds = new Float32Array(MAX * 6 * 4), corners = new Float32Array(MAX * 6 * 3)
    const q = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]]
    const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
    for (let i = 0; i < MAX; i++) {
      const r = [hash(i * 1.37), hash(i * 2.71), hash(i * 3.31), hash(i * 5.9)]
      for (let v = 0; v < 6; v++) {
        seeds.set(r, (i * 6 + v) * 4)
        corners.set([q[v][0], q[v][1], i], (i * 6 + v) * 3)
      }
    }
    this.seeds = buffer(gl, seeds)
    this.corners = buffer(gl, corners)
    this.quad = buffer(gl, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]))
    this.atlasTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, weatherAtlas())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.generateMipmap(gl.TEXTURE_2D)
    this.minmax = gl.getExtension('EXT_blend_minmax')
    this.bolts = null
    this.fw = null
    this.gl = gl
    return gl
  }

  /** the fireworks' programs, buffers and flipbook, made once (null if this GPU cannot draw them) */
  private fireworks(gl: WebGLRenderingContext) {
    if (this.fw || this.fwFailed) return this.fw
    try {
      // the light pass loops over its lights and smoke: as many as the fragment uniforms allow
      const fu = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number
      if (fu < 48) { this.fwLights = 6; this.fwSmoke = 5 }
      const spark = program(gl, SPARK_VS, SPARK_FS)
      const burst = program(gl, BURST_VS, BURST_FS)
      const light = program(gl, QUAD_VS, lightFs(this.fwLights, this.fwSmoke))
      // per slot, per spark: 6 vertices (two triangles) with the slot, the spark and the corner
      const v = new Float32Array(FW_SLOTS * FW_PER * 6 * 4)
      const q = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]]
      let o = 0
      for (let sl = 0; sl < FW_SLOTS; sl++) for (let i = 0; i < FW_PER; i++) for (const [x, y] of q) { v[o++] = sl; v[o++] = i; v[o++] = x; v[o++] = y }
      const bv = new Float32Array(FW_SLOTS * 6 * 3)
      o = 0
      for (let sl = 0; sl < FW_SLOTS; sl++) for (const [x, y] of q) { bv[o++] = sl; bv[o++] = x; bv[o++] = y }
      const book = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, book)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fireworkBook())
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.generateMipmap(gl.TEXTURE_2D)
      this.fw = { spark, burst, light, sparkBuf: buffer(gl, v), burstBuf: buffer(gl, bv), book, fbo: null }
    } catch (e) {
      console.warn('[lyro] fireworks shaders', e)
      this.fwFailed = true
    }
    return this.fw
  }

  private target(gl: WebGLRenderingContext, w: number, h: number) {
    if (this.fbo && this.fbo.w === w && this.fbo.h === h) return this.fbo
    if (this.fbo) { gl.deleteFramebuffer(this.fbo.fb); gl.deleteTexture(this.fbo.tex) }
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const fb = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    this.fbo = { fb, tex, w, h }
    return this.fbo
  }

  /**
   * Draw one pass of the weather for an overlay of W × H at `clock` seconds. Returns the canvas to
   * draw (stretched to W × H), or null when this pass has nothing in it.
   */
  render(w: Weather, W: number, H: number, clock: number, pass: PassContent): HTMLCanvasElement | null {
    const atmos = pass.mist || pass.sky || pass.haze
    if (!pass.particles && !atmos && !pass.aurora && !pass.thunder && !pass.fireworks) return null
    // the fireworks in the air now (worked out once for the frame)
    const fwNow = pass.fireworks ? fireworksFrame(w.fireworks, clock, cwOf(W), chOf(W, H), w.wind, this.fwb, this.fwLights, this.fwSmoke) : null
    const fwAny = !!fwNow?.any
    // lightning alone, between strikes and with no glow of its own: nothing to draw (no full-screen copy for the caller)
    const thunderIdle = !pass.thunder || (w.thunder.flash <= 0 && !thunderAt(w.thunder, clock, cwOf(W), chOf(W, H), this.st, this.sp, this.fl))
    if (!pass.particles && !atmos && !pass.aurora && thunderIdle && !fwAny) return null
    const gl = this.init()
    if (!gl) return null
    // very large overlays are drawn at most 2560 wide and stretched (the effects are soft)
    const cw = cwOf(W), ch = chOf(W, H)
    if (this.canvas.width !== cw) this.canvas.width = cw
    if (this.canvas.height !== ch) this.canvas.height = ch
    const t = ((clock % WEATHER_LOOP) + WEATHER_LOOP) % WEATHER_LOOP

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, cw, ch)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    const drawAtmos = () => {
      // half resolution into a texture, then stretched onto the canvas
      const fw = Math.max(1, Math.round(cw / 2)), fh = Math.max(1, Math.round(ch / 2))
      const fbo = this.target(gl, fw, fh)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fb)
      gl.viewport(0, 0, fw, fh)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.disable(gl.BLEND)
      const P = this.atmos
      gl.useProgram(P.p)
      quadAttrib(gl, this.quad, P.a.a_pos)
      const m = w.mist
      const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255] as const }
      gl.uniform2f(P.u.u_res, cw, ch)
      gl.uniform1f(P.u.u_t, t)
      gl.uniform1f(P.u.u_loop, WEATHER_LOOP)
      gl.uniform1f(P.u.u_mist, pass.mist ? 1 : 0)
      gl.uniform1f(P.u.u_density, m.density)
      gl.uniform1f(P.u.u_cover, m.cover === 'edges' ? 0 : m.cover === 'bottom' ? 1 : 2)
      gl.uniform1f(P.u.u_mspeed, m.speed)
      gl.uniform1f(P.u.u_reach, m.reach)
      gl.uniform1f(P.u.u_feather, m.feather)
      gl.uniform1f(P.u.u_thick, m.thickness)
      gl.uniform3f(P.u.u_c1, ...rgb(m.c1))
      gl.uniform3f(P.u.u_c2, ...rgb(m.c2))
      gl.uniform3f(P.u.u_c3, ...rgb(m.c3))
      gl.uniform1f(P.u.u_sky, pass.sky ? 1 : 0)
      gl.uniform1f(P.u.u_sunX, w.sun === 'left' ? 0.12 : w.sun === 'right' ? 0.88 : 0.5)
      gl.uniform1f(P.u.u_rays, w.rays ? 1 : 0)
      gl.uniform1f(P.u.u_clouds, w.clouds ? 1 : 0)
      gl.uniform1f(P.u.u_haze, pass.haze ? stormAt(w, clock) : 0)
      gl.uniform1f(P.u.u_wind, w.wind)
      // mist keeps its own strength (density); the season's opacity applies to the sky and the haze
      gl.uniform1f(P.u.u_skyA, w.opacity)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, cw, ch)
      gl.enable(gl.BLEND)
      const B = this.blit
      gl.useProgram(B.p)
      quadAttrib(gl, this.quad, B.a.a_pos)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, fbo.tex)
      gl.uniform1i(B.u.u_tex, 0)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    const drawParticles = () => {
      if (!pass.particles || !w.season) return
      const P = this.particle
      gl.useProgram(P.p)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.seeds)
      gl.enableVertexAttribArray(P.a.a_seed)
      gl.vertexAttribPointer(P.a.a_seed, 4, gl.FLOAT, false, 0, 0)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.corners)
      gl.enableVertexAttribArray(P.a.a_corner)
      gl.vertexAttribPointer(P.a.a_corner, 3, gl.FLOAT, false, 0, 0)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTex)
      const unit = ch / 1080
      const n = particleCount(w, cw, ch)
      const season = w.season === 'winter' ? 0 : w.season === 'fall' ? 1 : w.season === 'spring' ? 2 : 3
      const [ga, gb] = gustsAt(w, clock, cw, ch)
      gl.uniform1i(P.u.u_atlas, 0)
      gl.uniform2f(P.u.u_res, cw, ch)
      gl.uniform1f(P.u.u_unit, unit)
      gl.uniform1f(P.u.u_t, t)
      gl.uniform1f(P.u.u_loop, WEATHER_LOOP)
      gl.uniform1f(P.u.u_count, n)
      gl.uniform1f(P.u.u_size, w.size)
      gl.uniform1f(P.u.u_speed, w.speed)
      gl.uniform1f(P.u.u_wind, windAt(w, clock))
      gl.uniform1f(P.u.u_opacity, w.opacity)
      gl.uniform1f(P.u.u_storm, stormAt(w, clock))
      gl.uniform1i(P.u.u_season, season)
      gl.uniform2f(P.u.u_depth, pass.particles[0], pass.particles[1])
      gl.uniform4f(P.u.u_gustA, ga.x, ga.y, ga.r, ga.a)
      gl.uniform4f(P.u.u_gustB, gb.x, gb.y, gb.r, gb.a)
      const f = (k: string) => (w.flowers.includes(k as never) ? 1 : 0)
      gl.uniform4f(P.u.u_flowers, f('sakura'), f('daisy'), f('plumeria'), f('lavender'))
      gl.uniform1f(P.u.u_garden, w.garden ? 1 : 0)
      gl.uniform1f(P.u.u_palette, w.leaves === 'red' ? 1 : w.leaves === 'gold' ? 2 : 0)
      gl.uniform1f(P.u.u_motes, w.motes ? 1 : 0)
      gl.drawArrays(gl.TRIANGLES, 0, n * 6)
    }

    const drawAurora = () => {
      if (!pass.aurora) return
      // straight onto the canvas at full resolution (cheap enough, and the rims stay sharp)
      const A = this.aurora, a = w.aurora
      gl.useProgram(A.p)
      quadAttrib(gl, this.quad, A.a.a_pos)
      const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255] as const }
      gl.uniform2f(A.u.u_res, cw, ch)
      gl.uniform1f(A.u.u_t, t)
      gl.uniform1f(A.u.u_loop, WEATHER_LOOP)
      gl.uniform1f(A.u.u_reach, a.reach)
      gl.uniform1f(A.u.u_shape, a.shape === 'sides' ? 0 : a.shape === 'even' ? 1 : 2)
      gl.uniform1f(A.u.u_soft, a.feather)
      gl.uniform1f(A.u.u_glow, a.glow)
      gl.uniform1f(A.u.u_speed, a.speed)
      gl.uniform1f(A.u.u_amount, a.intensity)
      gl.uniform3f(A.u.u_c1, ...rgb(a.c1))
      gl.uniform3f(A.u.u_c2, ...rgb(a.c2))
      gl.uniform3f(A.u.u_c3, ...rgb(a.c3))
      // same reach as the shader's cut: nothing above it is shaded at all
      const cut = Math.min(1, a.reach * 1.35 + 0.08 + 0.42 * a.feather + 0.12 * a.glow)
      gl.uniform1f(A.u.u_top, cut * 2 - 1)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    const drawThunder = () => {
      if (!pass.thunder) return
      const th = w.thunder
      const striking = thunderAt(th, clock, cw, ch, this.st, this.sp, this.fl)
      const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255] as const }
      // the light on the top edge first, only over the band it can reach
      const amb = stormGlow(th, clock)
      if (th.flash > 0) {
        const F = this.flash
        gl.useProgram(F.p)
        quadAttrib(gl, this.quad, F.a.a_pos)
        gl.uniform2f(F.u.u_res, cw, ch)
        gl.uniform1f(F.u.u_reach, th.reach)
        gl.uniform1f(F.u.u_amount, th.flash * th.intensity)
        gl.uniform3f(F.u.u_c2, ...rgb(th.c2))
        gl.uniform3f(F.u.u_c3, ...rgb(th.c3))
        gl.uniform4fv(F.u['u_fl[0]'], this.fl)
        gl.uniform1f(F.u.u_glowAmb, amb)
        gl.uniform1f(F.u.u_bot, 1 - 2 * Math.min(1, th.reach * 1.6 + 0.3))
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
      if (!striking) return
      if (!this.bolts) {
        // exports draw it right away; on screen it is built when the browser is idle
        const geo = boltGeometry(!!pass.instant)
        if (!geo) return
        const { data, index } = geo
        const vb = buffer(gl, data)
        const ib = gl.createBuffer()!
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib)
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW)
        this.bolts = { vb, ib, n: index.length }
      }
      const P = this.bolt
      gl.useProgram(P.p)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bolts.vb)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bolts.ib)
      const attr = (name: string, size: number, off: number) => {
        const loc = P.a[name]
        if (loc == null || loc < 0) return
        gl.enableVertexAttribArray(loc)
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, BOLT_STRIDE * 4, off * 4)
      }
      attr('a_a', 3, 0); attr('a_b', 3, 3); attr('a_c', 4, 6); attr('a_d', 4, 10)
      gl.uniform2f(P.u.u_res, cw, ch)
      gl.uniform1f(P.u.u_width, th.width)
      gl.uniform1f(P.u.u_glow, th.glow)
      gl.uniform1f(P.u.u_branch, th.branches)
      gl.uniform1f(P.u.u_amount, th.intensity)
      gl.uniform3f(P.u.u_c1, ...rgb(th.c1))
      gl.uniform3f(P.u.u_c2, ...rgb(th.c2))
      gl.uniform3f(P.u.u_c3, ...rgb(th.c3))
      gl.uniform4fv(P.u['u_st[0]'], this.st)
      gl.uniform4fv(P.u['u_sp[0]'], this.sp)
      // MAX: where segments meet or forks cross, the light does not pile up
      if (this.minmax) gl.blendEquation(this.minmax.MAX_EXT)
      gl.drawElements(gl.TRIANGLES, this.bolts.n, gl.UNSIGNED_SHORT, 0)
      if (this.minmax) gl.blendEquation(gl.FUNC_ADD)
      for (const n of ['a_a', 'a_b', 'a_c', 'a_d']) { const loc = P.a[n]; if (loc != null && loc >= 0) gl.disableVertexAttribArray(loc) }
    }

    const drawFireworks = () => {
      if (!fwNow || !fwAny) return
      const F = this.fireworks(gl)
      if (!F) return
      const f = w.fireworks, b = this.fwb
      const slots = (P: Prog) => {
        gl.uniform4fv(P.u['u_p[0]'], b.p)
        gl.uniform4fv(P.u['u_q[0]'], b.q)
        gl.uniform4fv(P.u['u_c1[0]'], b.c1)
        gl.uniform4fv(P.u['u_c2[0]'], b.c2)
      }
      // light adds up
      gl.blendFunc(gl.ONE, gl.ONE)
      // 1. the light on the sky and the smoke: a quarter of the resolution, stretched up (it is soft)
      if ((f.light > 0 || f.smoke > 0) && (fwNow.lights > 0 || fwNow.smoke > 0)) {
        const fw = Math.max(1, Math.round(cw / 4)), fh = Math.max(1, Math.round(ch / 4))
        if (!F.fbo || F.fbo.w !== fw || F.fbo.h !== fh) {
          if (F.fbo) { gl.deleteFramebuffer(F.fbo.fb); gl.deleteTexture(F.fbo.tex) }
          const tex = gl.createTexture()!
          gl.bindTexture(gl.TEXTURE_2D, tex)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
          const fb = gl.createFramebuffer()!
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
          F.fbo = { fb, tex, w: fw, h: fh }
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, F.fbo.fb)
        gl.viewport(0, 0, fw, fh)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.disable(gl.BLEND)
        const L = F.light
        gl.useProgram(L.p)
        quadAttrib(gl, this.quad, L.a.a_pos)
        gl.uniform2f(L.u.u_res, cw, ch)
        gl.uniform1f(L.u.u_t, t)
        gl.uniform1f(L.u.u_amount, f.intensity)
        gl.uniform1f(L.u.u_smokeOn, f.smoke > 0 && fwNow.smoke > 0 ? 1 : 0)
        gl.uniform4fv(L.u['u_li[0]'], b.lights.subarray(0, this.fwLights * 8))
        gl.uniform4fv(L.u['u_sm[0]'], b.smoke.subarray(0, this.fwSmoke * 4))
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.viewport(0, 0, cw, ch)
        gl.enable(gl.BLEND)
        const B = this.blit
        gl.useProgram(B.p)
        quadAttrib(gl, this.quad, B.a.a_pos)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, F.fbo.tex)
        gl.uniform1i(B.u.u_tex, 0)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
      if (fwNow.slots > 0) {
        // 2. the flashes and shockwaves
        const U = F.burst
        gl.useProgram(U.p)
        gl.bindBuffer(gl.ARRAY_BUFFER, F.burstBuf)
        gl.enableVertexAttribArray(U.a.a_v)
        gl.vertexAttribPointer(U.a.a_v, 3, gl.FLOAT, false, 0, 0)
        gl.uniform2f(U.u.u_res, cw, ch)
        gl.uniform1f(U.u.u_amount, f.intensity)
        slots(U)
        gl.drawArrays(gl.TRIANGLES, 0, fwNow.slots * 6)
        gl.disableVertexAttribArray(U.a.a_v)
        // 3. the sparks (only the slots in use: they are filled from the first)
        const S = F.spark
        gl.useProgram(S.p)
        gl.bindBuffer(gl.ARRAY_BUFFER, F.sparkBuf)
        gl.enableVertexAttribArray(S.a.a_v)
        gl.vertexAttribPointer(S.a.a_v, 4, gl.FLOAT, false, 0, 0)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, F.book)
        gl.uniform1i(S.u.u_book, 0)
        gl.uniform2f(S.u.u_res, cw, ch)
        gl.uniform1f(S.u.u_unit, ch / 1080)
        gl.uniform1f(S.u.u_crackle, f.crackle ? 1 : 0)
        gl.uniform1f(S.u.u_amount, f.intensity)
        slots(S)
        gl.drawArrays(gl.TRIANGLES, 0, fwNow.slots * FW_PER * 6)
        gl.disableVertexAttribArray(S.a.a_v)
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    }

    // back: sky / mist, the aurora, lightning, fireworks, then far particles; front: near particles, the aurora, mist / haze, lightning, fireworks
    if (pass.atmosFirst) { if (atmos) drawAtmos(); drawAurora(); drawThunder(); drawFireworks(); drawParticles() }
    else { drawParticles(); drawAurora(); if (atmos) drawAtmos(); drawThunder(); drawFireworks() }
    return this.canvas
  }
}

/** how many particles: by amount, scaled with the canvas area (a 4K overlay as dense as 1080p), capped */
export function particleCount(w: Weather, W: number, H: number) {
  if (!w.season) return 0
  const base = BASE[w.season] * (w.season === 'winter' && w.storms ? 1.35 : 1)
  return Math.max(0, Math.min(MAX, Math.round(w.amount * base * Math.sqrt((W * H) / (1920 * 1080)))))
}

/** What each pass draws for these settings. */
export function passesOf(w: Weather): { back: PassContent; front: PassContent } {
  const p = !!w.season
  const mist = w.mist.on
  // the summer sky (sun glow, rays, clouds) always sits behind the text
  const sky = w.season === 'summer'
  const haze = w.season === 'winter' && w.storms
  const aurora = w.aurora.on
  const thunder = w.thunder.on
  const fw = w.fireworks.on
  const back: PassContent = { particles: null, atmosFirst: true, mist: mist && !w.mist.front, aurora: aurora && !w.aurora.front, thunder: thunder && !w.thunder.front, fireworks: fw && !w.fireworks.front, sky, haze: false }
  const front: PassContent = { particles: null, atmosFirst: false, mist: mist && w.mist.front, aurora: aurora && w.aurora.front, thunder: thunder && w.thunder.front, fireworks: fw && w.fireworks.front, sky: false, haze }
  if (p) {
    if (w.layer === 'behind') { back.particles = [0, 1.01]; front.haze = false; back.haze = haze }
    else if (w.layer === 'front') front.particles = [0, 1.01]
    else { back.particles = [0, NEAR]; front.particles = [NEAR, 1.01] }
  }
  return { back, front }
}

/* ---------- WebGL helpers ---------- */

function program(gl: WebGLRenderingContext, vs: string, fs: string): Prog {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    return s
  }
  const p = gl.createProgram()!
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs))
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link')
  const u: Uniforms = {}, a: Record<string, number> = {}
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const info = gl.getActiveUniform(p, i)!
    u[info.name] = gl.getUniformLocation(p, info.name)
  }
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) {
    const info = gl.getActiveAttrib(p, i)!
    a[info.name] = gl.getAttribLocation(p, info.name)
  }
  return { p, u, a }
}

function buffer(gl: WebGLRenderingContext, data: Float32Array) {
  const b = gl.createBuffer()!
  gl.bindBuffer(gl.ARRAY_BUFFER, b)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  return b
}

function quadAttrib(gl: WebGLRenderingContext, buf: WebGLBuffer, loc: number) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
}

