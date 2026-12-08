import { useEffect, useRef } from 'react'

/**
 * Full-screen animated WebGL background shared by the landing page and the docs: a slow
 * domain-warped aurora, twinkling stars and a perspective grid floor rolling towards the viewer.
 * It follows the pointer and the scroll position, renders at reduced resolution (it is soft
 * anyway), pauses when the tab is hidden and draws a single frame for reduced motion.
 */

const VS = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`

const FS = `
precision highp float;
uniform vec2 res;
uniform float t, scroll, grid, energy;
uniform vec2 mouse;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * res) / res.y;
  vec3 col = vec3(0.027, 0.031, 0.043);

  // aurora: noise warped by noise, drifting slowly; scrolling slides it up
  vec2 q = p * 1.5 + vec2(0.0, scroll * 0.8);
  float tt = t * 0.05;
  vec2 w = vec2(fbm(q + vec2(tt, -tt * 0.5)), fbm(q + vec2(5.2, 1.3) - tt));
  float n = fbm(q + 2.4 * w + vec2(tt * 1.5, 0.0));
  vec3 orange = vec3(1.0, 0.42, 0.24), amber = vec3(1.0, 0.71, 0.28), violet = vec3(0.47, 0.3, 0.96), blue = vec3(0.22, 0.52, 1.0);
  vec3 aur = mix(violet, orange, smoothstep(0.35, 0.78, n));
  aur = mix(aur, amber, smoothstep(0.68, 0.92, n) * 0.55);
  aur = mix(aur, blue, smoothstep(0.55, 0.05, w.x) * 0.45);
  float band = smoothstep(0.25, 0.95, n) * smoothstep(-0.55, 0.45, p.y + 0.1 * sin(p.x * 2.0 + t * 0.2));
  col += aur * band * (0.42 + 0.25 * energy);

  // stars above the horizon
  vec2 sc = floor(gl_FragCoord.xy / 3.0);
  float s = hash(sc);
  float tw = 0.5 + 0.5 * sin(t * (1.0 + s * 3.0) + s * 40.0);
  col += vec3(0.85, 0.9, 1.0) * step(0.9975, s) * tw * 0.7 * smoothstep(-0.1, 0.3, p.y);

  // pointer light
  float md = length(p - mouse);
  col += orange * 0.16 * exp(-md * md * 5.0) * (0.6 + 0.4 * energy);

  // perspective grid floor
  float hz = -0.16 - scroll * 0.25;
  if (p.y < hz) {
    float d = hz - p.y;
    vec2 g = vec2(p.x / d, 1.0 / d) * vec2(0.9, 0.55);
    g.y += t * 0.45;
    vec2 f = abs(fract(g) - 0.5);
    float px = 1.2 / res.y;
    vec2 dg = vec2(px / d * 0.9, px / (d * d) * 0.55);
    vec2 l = 1.0 - smoothstep(vec2(0.0), dg * 1.6, 0.5 - f);
    float fade = smoothstep(0.015, 0.35, d) * (1.0 - smoothstep(0.6, 1.1, d));
    float line = max(l.x, l.y) * fade * grid;
    col += mix(orange, violet, smoothstep(-0.6, 0.6, p.x)) * line * 0.5;
    col *= 0.85 + 0.15 * smoothstep(0.0, 0.5, d);
  }
  // horizon glow
  col += mix(orange, amber, 0.4) * exp(-abs(p.y - hz) * 16.0) * 0.28 * grid;

  // vignette + grain
  vec2 uv = gl_FragCoord.xy / res;
  col *= 0.55 + 0.45 * pow(16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y), 0.22);
  col += (hash(gl_FragCoord.xy + fract(t) * 100.0) - 0.5) * 0.018;
  gl_FragColor = vec4(col, 1.0);
}`

interface Props {
  /** strength of the grid floor, 0..1 */
  grid?: number
  /** render scale; the picture is soft so a fraction of full resolution is plenty */
  quality?: number
  className?: string
}

export function Backdrop({ grid = 1, quality = 0.6, className = 'backdrop' }: Props) {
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
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.classList.add('failed'); return }
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const u = (n: string) => gl.getUniformLocation(prog, n)
    const U = { res: u('res'), t: u('t'), scroll: u('scroll'), mouse: u('mouse'), grid: u('grid'), energy: u('energy') }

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
    let raf = 0
    const frame = (now: number) => {
      if (!reduced) raf = requestAnimationFrame(frame)
      if (document.hidden) return
      const dpr = Math.min(1.5, devicePixelRatio || 1) * quality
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
      gl.uniform1f(U.energy, energy)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    raf = requestAnimationFrame(frame)
    const redraw = () => { if (reduced) requestAnimationFrame(frame) }
    addEventListener('resize', redraw)
    return () => { cancelAnimationFrame(raf); removeEventListener('pointermove', onMove); removeEventListener('resize', redraw) }
  }, [grid, quality])
  return <canvas ref={ref} className={className} aria-hidden="true" />
}
