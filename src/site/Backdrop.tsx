import { useEffect, useRef } from 'react'
import './backdrop.css'

/**
 * Full-screen animated WebGL background shared by the landing page and the docs: a northern-lights
 * night sky (a glowing aurora sheet ray-marched in layers, stars, a tree line on the horizon) over a
 * dark ground that reflects it, with a perspective grid rolling towards the viewer.
 * It follows the pointer and the scroll position, renders at reduced resolution (it is soft
 * anyway, and drops further when frames run slow), pauses when the tab is hidden and draws a
 * single frame for reduced motion. Without WebGL a CSS aurora (backdrop.css) takes its place.
 */

const VS = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`

const FS = `
precision highp float;
uniform vec2 res, mouse;
uniform float t, scroll, grid, energy, aurora;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash1(float n) { return fract(sin(n) * 43758.5453); }
float noise1(float x) { float i = floor(x), f = fract(x); return mix(hash1(i), hash1(i + 1.0), f * f * (3.0 - 2.0 * f)); }

// centre line of the auroral arc on its ground plane: one long sweeping fold plus smaller wiggles
float arc(float x) {
  return 5.5 + 2.6 * sin(x * 0.11 + 0.6 + t * 0.035) + 1.2 * sin(x * 0.29 - t * 0.07) + 1.4 * (noise1(x * 0.45 + t * 0.09) - 0.5);
}

// the aurora as a glowing vertical sheet hanging along that arc, sampled in thin horizontal layers
// along the view ray: yellow-green lower edge, green body, violet top, vertical rays along the fold
vec3 sky(vec3 rd, float jitter) {
  vec3 acc = vec3(0.0);
  if (rd.y <= 0.0) return acc;
  for (int i = 0; i < 26; i++) {
    float fi = (float(i) + jitter) / 26.0;
    float h = 1.0 + fi * 2.8;
    float dist = h / rd.y;
    vec2 g = rd.xz * dist;
    g.x += t * 0.1;
    float dz = g.y - arc(g.x);
    float sheet = exp(-dz * dz * 0.45);
    float rays = noise1(g.x * 2.6 + t * 0.22);
    rays = 0.25 + 0.75 * rays * rays + 0.35 * noise1(g.x * 9.0 - t * 0.35);
    vec3 c = mix(vec3(0.8, 1.0, 0.3), vec3(0.1, 0.95, 0.45), smoothstep(0.0, 0.22, fi));
    c = mix(c, vec3(0.5, 0.2, 0.85), smoothstep(0.3, 1.0, fi));
    acc += c * sheet * rays * smoothstep(0.0, 0.05, fi) * (exp(-fi * 2.6) + 0.06) * exp(-dist * 0.03);
  }
  return acc * 0.45;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * res) / res.y;
  float hz = -0.2 - scroll * 0.18;
  float jitter = hash(gl_FragCoord.xy + fract(t * 7.0) * 50.0);

  // camera ray; the pointer turns it slightly, scrolling tilts it up
  vec3 rd = normalize(vec3(p.x, p.y - hz, 0.95));
  float yaw = mouse.x * 0.12;
  rd.xz = mat2(cos(yaw), sin(yaw), -sin(yaw), cos(yaw)) * rd.xz;
  float e = p.y - hz;

  vec3 orange = vec3(1.0, 0.42, 0.24), violet = vec3(0.47, 0.3, 0.96);
  float boost = aurora * (0.85 + 0.35 * energy);
  vec3 col;
  if (e > 0.0) {
    // night sky: deep navy overhead, lighter blue towards the horizon, a warm band on the horizon
    col = mix(vec3(0.04, 0.07, 0.16), vec3(0.01, 0.018, 0.055), smoothstep(0.0, 0.7, e));
    col += orange * 0.22 * exp(-e * 11.0) + vec3(0.9, 0.3, 0.5) * 0.06 * exp(-e * 4.0);
    vec3 aur = sky(rd, jitter) * boost;
    // stars, hidden where the aurora is bright
    vec2 sg = p * 90.0, sc = floor(sg);
    float s = hash(sc);
    float tw = 0.5 + 0.5 * sin(t * (1.0 + s * 3.0) + s * 40.0);
    float star = smoothstep(0.2, 0.0, length(fract(sg) - 0.5 - (vec2(hash(sc + 3.1), hash(sc + 7.7)) - 0.5) * 0.5));
    col += vec3(0.85, 0.9, 1.0) * step(0.985, s) * star * tw * 0.8 * smoothstep(0.02, 0.15, e) * (1.0 - min(1.0, dot(aur, vec3(1.5))));
    col += 1.0 - exp(-aur * 1.6);
    // tree line silhouette on the horizon
    float x = p.x * 34.0 + mouse.x * 2.0, cell = floor(x), u = fract(x) - 0.5;
    float th = (0.02 + 0.07 * pow(hash1(cell * 1.7 + 3.0), 2.0)) * (0.55 + 0.45 * noise1(p.x * 3.0 + 4.0));
    float yy = e / th;
    float w = (1.0 - yy) * (0.3 + 0.2 * abs(fract(yy * 5.0 + hash1(cell)) - 0.5) * 2.0);
    float aa = 34.0 / res.y;
    float tree = max(step(yy, 1.0) * smoothstep(w + aa, w - aa, abs(u)), step(e, 0.012));
    col = mix(col, vec3(0.008, 0.012, 0.024), tree * min(1.0, grid * 2.0));
  } else {
    // dark ground reflecting the aurora, with the perspective grid rolling towards the viewer
    float d = -e;
    col = vec3(0.016, 0.02, 0.034);
    vec3 refl = sky(vec3(rd.x, -rd.y, rd.z), jitter) * boost;
    col += (1.0 - exp(-refl * 1.6)) * 0.22 * smoothstep(0.5, 0.0, d);
    vec2 g = vec2(p.x / d, 1.0 / d) * vec2(0.9, 0.55);
    g.y += t * 0.45;
    vec2 f = abs(fract(g) - 0.5);
    float px = 1.2 / res.y;
    vec2 dg = vec2(px / d * 0.9, px / (d * d) * 0.55);
    vec2 l = 1.0 - smoothstep(vec2(0.0), dg * 1.6, 0.5 - f);
    float fade = smoothstep(0.015, 0.35, d) * (1.0 - smoothstep(0.6, 1.1, d));
    col += mix(orange, violet, smoothstep(-0.6, 0.6, p.x)) * max(l.x, l.y) * fade * grid * 0.4;
  }
  col += orange * 0.12 * exp(-abs(e) * 30.0) * grid;

  // pointer light
  float md = length(p - mouse);
  col += vec3(0.4, 1.0, 0.6) * 0.05 * exp(-md * md * 6.0) * (0.5 + 0.5 * energy);

  // vignette + grain
  vec2 uv = gl_FragCoord.xy / res;
  col *= 0.6 + 0.4 * pow(16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y), 0.2);
  col += (hash(gl_FragCoord.xy + fract(t) * 100.0) - 0.5) * 0.02;
  gl_FragColor = vec4(col, 1.0);
}`

interface Props {
  /** strength of the grid floor, 0..1 */
  grid?: number
  /** strength of the aurora curtains, 0..1 */
  aurora?: number
  /** render scale; the picture is soft so a fraction of full resolution is plenty */
  quality?: number
  className?: string
}

export function Backdrop({ grid = 1, aurora = 1, quality = 0.6, className = 'backdrop' }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' })
    if (!gl) { canvas.classList.add('failed'); return }
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS))
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('Backdrop shader failed', gl.getProgramInfoLog(prog))
      canvas.classList.add('failed')
      return
    }
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const u = (n: string) => gl.getUniformLocation(prog, n)
    const U = { res: u('res'), t: u('t'), scroll: u('scroll'), mouse: u('mouse'), grid: u('grid'), aurora: u('aurora'), energy: u('energy') }

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const mouse = { x: 0.35, y: 0.1, tx: 0.35, ty: 0.1 }
    let energy = 0, energyT = 0
    const onMove = (e: PointerEvent) => {
      mouse.tx = (e.clientX - innerWidth / 2) / innerHeight
      mouse.ty = -(e.clientY - innerHeight / 2) / innerHeight
      energyT = 1
    }
    addEventListener('pointermove', onMove, { passive: true })

    const t0 = performance.now()
    let raf = 0, last = 0, slow = 0, scale = 1
    const frame = (now: number) => {
      if (!reduced) raf = requestAnimationFrame(frame)
      if (document.hidden) { last = 0; return }
      // a weak GPU drops the render scale instead of the frame rate
      if (last && now - last > 26) slow++
      else slow = Math.max(0, slow - 1)
      last = now
      if (slow > 40 && scale > 0.45) { scale *= 0.8; slow = 0 }
      const dpr = Math.min(1.5, devicePixelRatio || 1) * quality * scale
      const w = Math.max(1, Math.round(innerWidth * dpr)), h = Math.max(1, Math.round(innerHeight * dpr))
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      gl.viewport(0, 0, w, h)
      mouse.x += (mouse.tx - mouse.x) * 0.06
      mouse.y += (mouse.ty - mouse.y) * 0.06
      energyT *= 0.985
      energy += (energyT - energy) * 0.05
      gl.uniform2f(U.res, w, h)
      gl.uniform1f(U.t, reduced ? 8 : (now - t0) / 1000)
      gl.uniform1f(U.scroll, Math.min(2, scrollY / innerHeight))
      gl.uniform2f(U.mouse, mouse.x, mouse.y)
      gl.uniform1f(U.grid, grid)
      gl.uniform1f(U.aurora, aurora)
      gl.uniform1f(U.energy, energy)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    raf = requestAnimationFrame(frame)
    const redraw = () => { if (reduced) requestAnimationFrame(frame) }
    addEventListener('resize', redraw)
    return () => { cancelAnimationFrame(raf); removeEventListener('pointermove', onMove); removeEventListener('resize', redraw) }
  }, [grid, aurora, quality])
  return (
    <>
      <canvas ref={ref} className={className} aria-hidden="true" />
      <div className="aurora-css" aria-hidden="true"><i /><i /><i /></div>
    </>
  )
}
