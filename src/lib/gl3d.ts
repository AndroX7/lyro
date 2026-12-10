/**
 * Real 3D for the blood effects and the "eliminated" skull, rendered with WebGL2 into small sprites
 * that the 2D renderer then just copies (so the editor, exports and OBS keep one canvas pipeline).
 *
 *  - blood (drops, drips, splats, claw marks): a liquid surface. Each shape is a height field seen
 *    from the front; normals come from its slopes, and it is lit as wet blood: diffuse from the
 *    top-left, a sharp specular glint, fresnel at the rim, lighter where it is thin.
 *  - skull: a signed-distance model (cranium, cheekbones, jaw, sockets, nose, teeth), ray-marched
 *    with soft shadows and ambient occlusion, so it can really turn in 3D.
 *
 * Every sprite is rendered once per look (shape, size bucket, colour) and cached, with its cast
 * shadow added in 2D. Without WebGL2 (some OBS setups) everything returns null and the callers fall
 * back to the 2D-shaded versions.
 */

let gl: WebGL2RenderingContext | null | undefined
let glCanvas: HTMLCanvasElement
let quad: WebGLBuffer | null = null
const programs: Record<string, { prog: WebGLProgram; loc: Record<string, WebGLUniformLocation | null> } | null> = {}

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
    glCanvas.addEventListener('webglcontextlost', () => { gl = null; for (const k in programs) delete programs[k]; cache.clear() })
    gl = g
  } catch { gl = null }
  return gl
}

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform vec3 uColor;
uniform vec4 uP;
uniform float uSeed;
uniform int uKind;
out vec4 o;
float hash(float n) { return fract(sin(n * 127.1 + 311.7 + uSeed * 17.31) * 43758.5453); }
float noise(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(hash(i), hash(i + 1.), f); }
float smin(float a, float b, float k) { float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
`

/* ---------- blood: height fields ---------- */

const BLOOD = COMMON + `
// tapered capsule from a (radius ra) to b (radius rb), 2D
float sdCap(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
  return length(pa - ba * h) - mix(ra, rb, h);
}

// x: height in pixels, y: 0..1 relative height (thin -> thick), z: extra darkness, w: inside (>0)
vec4 F(vec2 px) {
  vec2 q = px / uSize;
  float W = uSize.x;
  if (uKind == 0) {            // drop: a bead of liquid
    vec2 c = q * 2. - 1.;
    float f = 1. - dot(c, c);
    float s = sqrt(max(f, 0.));
    return vec4(s * W * .42, s, 0., f);
  }
  if (uKind == 1) {            // a run of blood: round across, the same all the way down
    float x = q.x * 2. - 1.;
    float f = 1. - x * x;
    float s = sqrt(max(f, 0.));
    return vec4(s * W * .5, s, 0., f);
  }
  if (uKind == 2) {            // where a run leaves the edge: a fillet flowing out of it, narrowing into the run
    float y = q.y;
    float hw = .52 + .48 * pow(1. - y, 3.);
    float x = (q.x * 2. - 1.) / hw;
    float f = 1. - x * x;
    // thin where it leaves the edge, swelling as it gathers into the run
    float s = sqrt(max(f, 0.)) * hw * mix(.12, 1., smoothstep(0., .7, y));
    // relative thickness on the run's scale (its centre = 1), so the two meet without a seam
    return vec4(s * W * .5, s / .52, 0., f * smoothstep(0., .12, y) * 4.);
  }
  if (uKind == 3) {            // splat: an uneven pool, pointed streaks with beads, drops around
    vec2 c = (q * 2. - 1.) * 3.75;
    float ang = atan(c.y, c.x) / 6.2831853 + .5;
    float rr = .82 + .3 * noise(ang * 16.) ;
    rr *= 1. + .28 * smoothstep(.62, .9, noise(ang * 9. + 50.));
    float d = length(c) - rr;
    for (int j = 0; j < 4; j++) {
      float fj = float(j);
      float a = hash(fj * 5.7 + 40.) * 6.2831853, far = 1.7 + hash(fj + 41.) * 1.4, w = .16 + .12 * hash(fj * 2.2 + 42.);
      vec2 dir = vec2(cos(a), sin(a));
      d = smin(d, sdCap(c, dir * .6, dir * far, w, .03), .12);
      d = smin(d, length(c - dir * far) - w * .55, .08);
    }
    for (int j = 0; j < 7; j++) {
      float fj = float(j);
      float a = hash(fj * 1.9) * 6.2831853, dist = 1.4 + 1.6 * hash(fj * 2.3), r = .07 + .16 * hash(fj * 3.1);
      d = min(d, length(c - vec2(cos(a), sin(a)) * dist) - r);
    }
    float s = sqrt(clamp(-d / .32, 0., 1.));
    return vec4(s * .3 * W / 7.5, s, 0., -d);
  }
  // 4: claw mark: a ragged slash filled with blood, ridged at both edges with a deeper groove
  float y = q.y;
  float w = pow(max(sin(3.14159 * pow(y, .75)), 0.), .8) * (.82 + .36 * noise(y * 14.)) / 1.18;
  float x = (q.x * 2. - 1.) + (noise(y * 20. + 7.) - .5) * .12;
  float u = abs(x) / max(w, 1e-3);
  float f = (1. - u * u) * step(.002, w);
  float s = sqrt(max(f, 0.)) * (.45 + .55 * smoothstep(.1, .75, u));
  float dark = smoothstep(.62, 1., y) * .45 + (1. - smoothstep(0., .4, u)) * .3;
  return vec4(s * w * W * .5 * .9, s, dark, f);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec4 c = F(px);
  float e = .75;
  float hx = F(px + vec2(e, 0.)).x - F(px - vec2(e, 0.)).x;
  float hy = F(px + vec2(0., e)).x - F(px - vec2(0., e)).x;
  vec3 n = normalize(vec3(-hx / (2. * e), -hy / (2. * e), 1.));
  // screen space, y down: the light comes from the top-left, in front
  vec3 L = normalize(vec3(-.45, -.6, .68));
  vec3 V = vec3(0., 0., 1.);
  vec3 H = normalize(L + V);
  float dif = max(dot(n, L), 0.);
  float spec = pow(max(dot(n, H), 0.), 80.);
  float fres = pow(1. - max(n.z, 0.), 3.);
  vec3 thin = min(uColor * 1.45 + .03, vec3(1.));
  vec3 thick = uColor * .5;
  vec3 alb = mix(thin, thick, clamp(c.y, 0., 1.)) * (1. - c.z);
  vec3 col = alb * (.2 + .95 * dif);
  // light passing through the blood and bouncing back from below-right
  col += uColor * .3 * pow(max(dot(n, normalize(vec3(.6, .7, .35))), 0.), 2.);
  // a soft window reflection, then the sharp glint
  vec3 r = reflect(-V, n);
  col += vec3(1., .92, .92) * .22 * smoothstep(.25, .9, -r.y) * smoothstep(-.2, .6, -r.x) * fres;
  col += vec3(1.) * spec * 1.1;
  float aa = max(fwidth(c.w), 1e-4) * 1.2;
  float alpha = smoothstep(0., aa, c.w);
  o = vec4(min(col, vec3(1.)) * alpha, alpha);
}`

/* ---------- skull: ray-marched distance field ---------- */

const SKULL = COMMON + `
uniform float uAng;
float sdE(vec3 p, vec3 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.) / k1; }
float sdRB(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float socket(vec3 q) { return sdE(q - vec3(.21, -.03, .5), vec3(.15, .165, .24)); }

float map(vec3 p) {
  vec3 q = vec3(abs(p.x), p.yz);
  float d = sdE(p - vec3(0., .2, -.06), vec3(.66, .62, .72));                     // cranium
  d = smin(d, sdRB(p - vec3(0., -.2, .13), vec3(.4, .22, .36), .15), .18);        // face
  d = smin(d, sdE(q - vec3(.33, -.17, .27), vec3(.17, .11, .17)), .08);           // cheekbones
  d = smin(d, sdRB(p - vec3(0., -.53, .15), vec3(.27, .15, .27), .09), .12);      // jaw
  d = smax(d, -sdE(q - vec3(.7, -.03, .02), vec3(.12, .2, .26)), .1);             // temples
  d = smax(d, -socket(q), .05);                                                   // eye sockets
  d = smax(d, -sdE(p - vec3(0., -.25, .5), vec3(.06, .1, .2)), .025);             // nose
  // teeth: a slit between the rows and gaps between the teeth, on the front of the jaw
  float front = -(p.z - .28);
  float slit = max(max(abs(p.y + .47) - .011, abs(p.x) - .25), front);
  float gx = abs(mod(p.x + .04, .08) - .04) - .007;
  float gaps = max(max(gx, abs(p.y + .47) - .11), max(abs(p.x) - .25, front));
  d = max(d, -min(slit, gaps));
  return d;
}

vec3 normal(vec3 p) {
  vec2 e = vec2(.0015, 0.);
  return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx)));
}
float shadow(vec3 ro, vec3 rd) {
  float res = 1., t = .02;
  for (int i = 0; i < 32; i++) {
    float h = map(ro + rd * t);
    res = min(res, 10. * h / t);
    t += clamp(h, .01, .15);
    if (res < .01 || t > 2.5) break;
  }
  return clamp(res, 0., 1.);
}
float ao(vec3 p, vec3 n) {
  float occ = 0., sca = 1.;
  for (int i = 0; i < 5; i++) {
    float h = .01 + .07 * float(i);
    occ += (h - map(p + n * h)) * sca;
    sca *= .8;
  }
  return clamp(1. - 2.2 * occ, 0., 1.);
}

void main() {
  vec2 uv = (gl_FragCoord.xy / uSize) * 2. - 1.;
  float ca = cos(uAng), sa = sin(uAng);
  mat3 rot = mat3(ca, 0., -sa, 0., 1., 0., sa, 0., ca);   // turns the skull about its vertical axis
  vec3 ro = vec3(0., -.06, 3.2);
  vec3 rd = normalize(vec3(uv * .33, -1.));
  float t = 1.8;
  bool hit = false;
  for (int i = 0; i < 110; i++) {
    float h = map(rot * (ro + rd * t));
    if (h < .0008) { hit = true; break; }
    t += h * .9;
    if (t > 4.6) break;
  }
  if (!hit) { o = vec4(0.); return; }
  vec3 pw = ro + rd * t;
  vec3 p = rot * pw;
  vec3 n = transpose(rot) * normal(p);
  vec3 L = normalize(vec3(-.55, .65, .75));
  float dif = max(dot(n, L), 0.) * shadow(pw + n * .004, L);
  float occ = ao(p, rot * n);
  vec3 bone = vec3(.94, .9, .82);
  // stains in the deep parts, and real darkness inside the sockets
  bone = mix(bone, vec3(.55, .47, .38), (1. - occ) * .6);
  vec3 q = vec3(abs(p.x), p.yz);
  float inSocket = 1. - smoothstep(-.02, .03, socket(q));
  vec3 col = bone * (.16 + .95 * dif) * mix(1., .35, 1. - occ);
  col += bone * .18 * max(dot(n, normalize(vec3(.7, .1, .6))), 0.) * occ;       // fill light
  col += vec3(1., .22, .16) * .55 * pow(clamp(1. - dot(n, -rd), 0., 1.), 3.);  // red rim from the glow behind
  vec3 H = normalize(L - rd);
  col += vec3(1.) * .25 * pow(max(dot(n, H), 0.), 28.) * occ;
  col *= mix(1., .08, inSocket);
  o = vec4(clamp(col, 0., 1.), 1.);
}`

function program(name: string, frag: string) {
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
  for (const u of ['uSize', 'uColor', 'uP', 'uSeed', 'uKind', 'uAng']) loc[u] = g.getUniformLocation(prog, u)
  return (programs[name] = { prog, loc })
}

function rgb01(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16) || 0
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]
}

/** Draw one sprite with WebGL at `scale`× its size and return it downsampled into a 2D canvas. */
function renderGL(name: string, frag: string, w: number, h: number, set: (g: WebGL2RenderingContext, loc: Record<string, WebGLUniformLocation | null>) => void, scale = 2) {
  const g = context()
  if (!g) return null
  const p = program(name, frag)
  if (!p) return null
  const W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale))
  if (glCanvas.width !== W || glCanvas.height !== H) { glCanvas.width = W; glCanvas.height = H }
  g.viewport(0, 0, W, H)
  g.clearColor(0, 0, 0, 0)
  g.clear(g.COLOR_BUFFER_BIT)
  g.useProgram(p.prog)
  g.bindBuffer(g.ARRAY_BUFFER, quad)
  g.enableVertexAttribArray(0)
  g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0)
  g.uniform2f(p.loc.uSize, W, H)
  set(g, p.loc)
  g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
  const out = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) })
  const x = out.getContext('2d')!
  x.imageSmoothingQuality = 'high'
  x.drawImage(glCanvas, 0, 0, out.width, out.height)
  return out
}

/** A rendered sprite: `canvas` holds the shape (w × h) plus `pad` px of room on every side for its shadow. */
export interface Sprite3d { canvas: HTMLCanvasElement; pad: number; w: number; h: number }

const cache = new Map<string, Sprite3d | null>()
function cached(key: string, make: () => Sprite3d | null) {
  let s = cache.get(key)
  if (s === undefined) {
    if (cache.size > 400) cache.clear()
    s = make()
    cache.set(key, s)
  }
  return s
}

/** add a soft shadow cast down-right (and optionally a glow), around a sprite */
function withShadow(src: HTMLCanvasElement, unit: number, glow?: string): Sprite3d {
  const pad = Math.ceil(unit * 0.32)
  const c = Object.assign(document.createElement('canvas'), { width: src.width + pad * 2, height: src.height + pad * 2 })
  const x = c.getContext('2d')!
  x.save()
  x.shadowColor = 'rgba(0,0,0,.5)'
  x.shadowBlur = unit * 0.07
  x.shadowOffsetX = unit * 0.06
  x.shadowOffsetY = unit * 0.09
  x.drawImage(src, pad, pad)
  x.restore()
  if (glow) {
    x.save()
    x.shadowColor = glow
    x.shadowBlur = unit * 0.1
    x.drawImage(src, pad, pad)
    x.restore()
  }
  x.drawImage(src, pad, pad)
  return { canvas: c, pad, w: src.width, h: src.height }
}

export const BLOOD_DROP = 0, BLOOD_RUN = 1, BLOOD_NECK = 2, BLOOD_SPLAT = 3, BLOOD_CLAW = 4

/**
 * A blood shape (`kind`) rendered at w × h px in `color`, with its cast shadow.
 * `seed` varies splats and claws.
 */
export function bloodSprite(kind: number, w: number, h: number, color: string, seed = 0): Sprite3d | null {
  w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h))
  return cached(`b${kind}|${w}x${h}|${color}|${seed}`, () => {
    const c = renderGL('blood', BLOOD, w, h, (g, loc) => {
      const [r, gg, b] = rgb01(color)
      g.uniform3f(loc.uColor, r, gg, b)
      g.uniform1i(loc.uKind, kind)
      g.uniform1f(loc.uSeed, seed)
    }, w * h > 160_000 ? 1 : 2)
    return c && withShadow(c, Math.min(w, h) * (kind === BLOOD_SPLAT ? 0.35 : kind === BLOOD_CLAW ? 1.2 : 1))
  })
}

export const SKULL_PX = 256

/**
 * The skull turned `ang` radians about its vertical axis (0 = facing front), SKULL_PX square with its
 * red glow and cast shadow. Angles are rounded so a turn-in animation reuses a few dozen renders.
 */
export function skullSprite3d(ang: number): HTMLCanvasElement | null {
  const a = Math.round(ang / 0.04) * 0.04
  const s = cached(`skull|${a.toFixed(2)}`, () => {
    const inner = Math.round(SKULL_PX * 0.8)
    const c = renderGL('skull', SKULL, inner, inner, (g, loc) => g.uniform1f(loc.uAng, a))
    if (!c) return null
    const out = Object.assign(document.createElement('canvas'), { width: SKULL_PX, height: SKULL_PX })
    const x = out.getContext('2d')!
    const o = (SKULL_PX - inner) / 2
    x.save()
    x.shadowColor = 'rgba(255,32,32,.75)'
    x.shadowBlur = 26
    x.drawImage(c, o, o)
    x.restore()
    x.save()
    x.shadowColor = 'rgba(0,0,0,.6)'
    x.shadowBlur = 12
    x.shadowOffsetX = 6
    x.shadowOffsetY = 9
    x.drawImage(c, o, o)
    x.restore()
    x.drawImage(c, o, o)
    return { canvas: out, pad: 0, w: SKULL_PX, h: SKULL_PX }
  })
  return s?.canvas ?? null
}
