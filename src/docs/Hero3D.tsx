import { useEffect, useRef } from 'react'
import { prefersReducedMotion } from './kit'

/**
 * The hero: a Lyro overlay pulled apart into its layers in 3D (plain WebGL, no library).
 * The layers fly apart on load, merge back into one picture as the page scrolls, and follow the
 * pointer / a drag. Floating labels are projected from each plane's corner.
 */

const TW = 1024, TH = 576
const PW = 1.6, PH = 0.9 // half size of a plane in world units (16:9)
const HERO_LAYERS = ['Overlay', 'Frame', 'Text', 'Image'] as const

/* ---------- textures (drawn once) ---------- */

function tex(draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = TW
  c.height = TH
  draw(c.getContext('2d')!)
  return c
}

function overlayTexture() {
  return tex(ctx => {
    const g = ctx.createLinearGradient(0, 0, TW, TH)
    g.addColorStop(0, '#15132b'); g.addColorStop(0.6, '#24123a'); g.addColorStop(1, '#3a1730')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, TW, TH)
    ctx.strokeStyle = 'rgba(255,255,255,.05)'
    for (let x = 0; x < TW; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, TH); ctx.stroke() }
    for (let y = 0; y < TH; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(TW, y); ctx.stroke() }
    // game-screen window
    ctx.fillStyle = 'rgba(0,0,0,.35)'
    ctx.beginPath(); ctx.roundRect(330, 60, 640, 360, 18); ctx.fill()
    ctx.strokeStyle = 'rgba(255,107,61,.6)'; ctx.lineWidth = 3
    ctx.beginPath(); ctx.roundRect(330, 60, 640, 360, 18); ctx.stroke()
    // lower third bar
    const bar = ctx.createLinearGradient(40, 0, 980, 0)
    bar.addColorStop(0, '#ff6b3d'); bar.addColorStop(1, '#ffb547')
    ctx.fillStyle = bar
    ctx.beginPath(); ctx.roundRect(40, 456, 944, 84, 16); ctx.fill()
    ctx.fillStyle = 'rgba(10,8,20,.75)'
    ctx.beginPath(); ctx.roundRect(48, 464, 928, 68, 12); ctx.fill()
    // corner accents
    ctx.strokeStyle = '#ffb547'; ctx.lineWidth = 6
    for (const [x, y, sx, sy] of [[24, 24, 1, 1], [TW - 24, 24, -1, 1]] as const) {
      ctx.beginPath(); ctx.moveTo(x, y + 50 * sy); ctx.lineTo(x, y); ctx.lineTo(x + 50 * sx, y); ctx.stroke()
    }
  })
}

function frameTexture() {
  return tex(ctx => {
    const cx = 180, cy = 250, r = 130
    ctx.save()
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip()
    const g = ctx.createLinearGradient(0, cy - r, 0, cy + r)
    g.addColorStop(0, '#4da3ff'); g.addColorStop(1, '#c084fc')
    ctx.fillStyle = g
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
    ctx.fillStyle = '#1b1235'
    ctx.beginPath(); ctx.arc(cx, cy - 20, 46, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(cx, cy + 130, 100, 100, 0, Math.PI, 0); ctx.fill()
    ctx.restore()
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 10
    ctx.beginPath(); ctx.arc(cx, cy, r - 5, 0, Math.PI * 2); ctx.stroke()
  })
}

function textTexture() {
  return tex(ctx => {
    ctx.textBaseline = 'alphabetic'
    ctx.font = '700 22px Inter'
    ctx.fillStyle = '#ffb547'
    ctx.fillText('NOW STREAMING', 64, 440)
    ctx.font = '400 56px "Bebas Neue"'
    ctx.shadowColor = '#ff6b3d'; ctx.shadowBlur = 22
    ctx.fillStyle = '#fff'
    ctx.fillText('LYRO LIVE  ·  RANKED NIGHT', 72, 520)
    ctx.shadowBlur = 0
  })
}

function imageTexture() {
  return tex(ctx => {
    ctx.fillStyle = '#ff3d5a'
    ctx.beginPath(); ctx.roundRect(820, 84, 136, 48, 24); ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.beginPath(); ctx.arc(848, 108, 8, 0, Math.PI * 2); ctx.fill()
    ctx.font = '800 24px Inter'; ctx.textBaseline = 'middle'
    ctx.fillText('LIVE', 866, 109)
    // chat bubbles
    const msgs: [number, string, string][] = [[200, '#3ddc97', 'gg wp!'], [262, '#4da3ff', 'that clutch 🔥'], [324, '#c084fc', 'hi from Jakarta']]
    for (const [y, c, m] of msgs) {
      ctx.fillStyle = 'rgba(12,12,20,.8)'
      ctx.beginPath(); ctx.roundRect(752, y, 230, 48, 12); ctx.fill()
      ctx.fillStyle = c
      ctx.beginPath(); ctx.arc(778, y + 24, 10, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = '#e9ebee'; ctx.font = '600 20px Inter'
      ctx.fillText(m, 800, y + 25)
    }
  })
}

/* ---------- tiny matrix kit (column-major, like GL) ---------- */

type M = Float32Array
const mul = (a: M, b: M) => {
  const o = new Float32Array(16)
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0
    for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]
    o[i * 4 + j] = s
  }
  return o
}
const perspective = (fov: number, aspect: number, n: number, f: number) => {
  const t = 1 / Math.tan(fov / 2)
  return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0])
}
const translate = (x: number, y: number, z: number) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1])
const rotX = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]) }
const rotY = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]) }
const project = (m: M, x: number, y: number, z: number) => {
  const X = m[0] * x + m[4] * y + m[8] * z + m[12]
  const Y = m[1] * x + m[5] * y + m[9] * z + m[13]
  const W = m[3] * x + m[7] * y + m[11] * z + m[15]
  return [X / W, Y / W] as const
}

/* ---------- shaders ---------- */

const PLANE_VS = `
attribute vec2 p;
uniform mat4 mvp;
varying vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = mvp * vec4(p.x * ${PW.toFixed(2)}, p.y * ${PH.toFixed(2)}, 0.0, 1.0); }`

const PLANE_FS = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tex;
uniform float alpha, edge;
uniform vec3 edgeC;
void main() {
  vec4 c = texture2D(tex, uv) * alpha;
  vec2 d = min(uv, 1.0 - uv) * vec2(640.0, 360.0);
  float b = min(d.x, d.y);
  float line = (1.0 - smoothstep(0.0, 2.5, b)) * edge;
  float glow = (1.0 - smoothstep(0.0, 26.0, b)) * 0.18 * edge;
  float fill = 0.045 * edge;
  vec4 e = vec4(edgeC, 1.0) * max(line, max(glow, fill)) * alpha;
  gl_FragColor = c + e * (1.0 - c.a);
}`

const DOT_VS = `
attribute vec3 p;
attribute float hue;
uniform mat4 vp;
uniform float t, dpr;
varying float vHue, vFade;
void main() {
  vec3 q = p;
  q.y = mod(q.y + t * (0.04 + hue * 0.05) + 4.0, 8.0) - 4.0;
  q.x += sin(t * 0.3 + p.z * 2.0) * 0.08;
  vec4 c = vp * vec4(q, 1.0);
  gl_Position = c;
  gl_PointSize = (2.0 + hue * 2.5) * dpr * (6.0 / c.w);
  vHue = hue;
  vFade = smoothstep(4.0, 3.0, abs(q.y));
}`

const DOT_FS = `
precision mediump float;
varying float vHue, vFade;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d) * vFade * 0.55;
  vec3 c = mix(vec3(1.0, 0.42, 0.24), vec3(0.3, 0.64, 1.0), step(0.6, vHue));
  gl_FragColor = vec4(c * a, a);
}`

const EDGE_COLORS: [number, number, number][] = [[1, 0.42, 0.24], [0.3, 0.64, 1], [1, 0.71, 0.28], [0.75, 0.52, 0.99]]

function compile(gl: WebGLRenderingContext, vs: string, fs: string) {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    return s
  }
  const prog = gl.createProgram()!
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs))
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
  return prog
}

const easeOut = (p: number) => 1 - (1 - Math.min(1, Math.max(0, p))) ** 3

interface Props {
  /** 0 = apart, 1 = merged (driven by scroll) */
  merge: number
  /** forced apart/merged by the buttons, null = follow the scroll */
  pinned: 'apart' | 'merged' | null
}

export function Hero3D({ merge, pinned }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelsRef = useRef<(HTMLDivElement | null)[]>([])
  const state = useRef({ merge, pinned, rx: 0, ry: 0, tx: 0, ty: 0, drag: null as null | { x: number; y: number; rx: number; ry: number }, spinX: 0, spinY: 0 })
  useEffect(() => { state.current.merge = merge; state.current.pinned = pinned }, [merge, pinned])

  useEffect(() => {
    const canvas = canvasRef.current!
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: true, alpha: true })
    // no WebGL: a soft glow stands in for the 3D scene
    const fail = () => canvas.parentElement?.classList.add('failed')
    if (!gl) { fail(); return }
    let plane: WebGLProgram, dots: WebGLProgram
    try {
      plane = compile(gl, PLANE_VS, PLANE_FS)
      dots = compile(gl, DOT_VS, DOT_FS)
    } catch {
      fail()
      return
    }
    const reduced = prefersReducedMotion()

    const quad = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

    const N = 700
    const pts = new Float32Array(N * 4)
    for (let i = 0; i < N; i++) {
      pts[i * 4] = (Math.random() - 0.5) * 12
      pts[i * 4 + 1] = (Math.random() - 0.5) * 8
      pts[i * 4 + 2] = (Math.random() - 0.5) * 8 - 2
      pts[i * 4 + 3] = Math.random()
    }
    const dotBuf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, dotBuf)
    gl.bufferData(gl.ARRAY_BUFFER, pts, gl.STATIC_DRAW)

    // textures wait for the fonts so the text layer isn't drawn with a fallback face
    const textures: WebGLTexture[] = []
    const upload = () => {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      const sources = [overlayTexture(), frameTexture(), textTexture(), imageTexture()]
      sources.forEach((src, i) => {
        const t = textures[i] ?? gl.createTexture()!
        textures[i] = t
        gl.bindTexture(gl.TEXTURE_2D, t)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      })
    }
    upload()
    void Promise.all([document.fonts.load('400 56px "Bebas Neue"'), document.fonts.load('800 24px Inter')]).then(upload, () => {})

    const P = {
      p: gl.getAttribLocation(plane, 'p'), mvp: gl.getUniformLocation(plane, 'mvp'), tex: gl.getUniformLocation(plane, 'tex'),
      alpha: gl.getUniformLocation(plane, 'alpha'), edge: gl.getUniformLocation(plane, 'edge'), edgeC: gl.getUniformLocation(plane, 'edgeC'),
    }
    const D = {
      p: gl.getAttribLocation(dots, 'p'), hue: gl.getAttribLocation(dots, 'hue'), vp: gl.getUniformLocation(dots, 'vp'),
      t: gl.getUniformLocation(dots, 't'), dpr: gl.getUniformLocation(dots, 'dpr'),
    }

    let visible = true
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting })
    io.observe(canvas)

    const t0 = performance.now()
    let raf = 0, apart = 0, last = t0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      if (!visible || document.hidden) { last = now; return }
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const t = reduced ? 2 : (now - t0) / 1000
      const s = state.current

      const dpr = Math.min(2, devicePixelRatio || 1)
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr)
      if (!w || !h) return
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      gl.viewport(0, 0, w, h)

      // how far apart the layers are: intro fly-apart, then scroll / buttons
      const intro = easeOut((t - 0.3) / 1.6)
      const target = s.pinned === 'apart' ? 1 : s.pinned === 'merged' ? 0 : intro * (1 - s.merge)
      apart += (target - apart) * (reduced ? 1 : Math.min(1, dt * 6))

      // pointer follow + drag spin with a little inertia
      if (!s.drag) {
        s.spinX *= 0.94; s.spinY *= 0.94
        s.rx += s.spinX; s.ry += s.spinY
        // springs back towards a gentle tilt that follows the pointer
        s.rx += (s.ty * 0.25 - s.rx) * Math.min(1, dt * 2)
        s.ry += (s.tx * 0.35 - s.ry) * Math.min(1, dt * 2)
      }
      const idle = reduced ? 0 : Math.sin(t * 0.5) * 0.06
      const aspect = w / h
      const narrow = aspect < 1.1
      const proj = perspective(narrow ? 0.95 : 0.62, aspect, 0.1, 50)
      const yaw = -0.62 * apart + s.ry + idle
      const pitch = 0.32 * apart - s.rx * 0.5 + 0.04
      const view = mul(translate(narrow ? 0.25 : 1.4, narrow ? -0.05 : 0.05, narrow ? -6.4 : -5.8), mul(rotX(pitch), rotY(yaw)))
      const vp = mul(proj, view)

      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

      // floating dust
      gl.useProgram(dots)
      gl.bindBuffer(gl.ARRAY_BUFFER, dotBuf)
      gl.enableVertexAttribArray(D.p)
      gl.vertexAttribPointer(D.p, 3, gl.FLOAT, false, 16, 0)
      gl.enableVertexAttribArray(D.hue)
      gl.vertexAttribPointer(D.hue, 1, gl.FLOAT, false, 16, 12)
      gl.uniformMatrix4fv(D.vp, false, mul(proj, translate(0, 0, -4)))
      gl.uniform1f(D.t, t)
      gl.uniform1f(D.dpr, dpr)
      gl.drawArrays(gl.POINTS, 0, N)
      gl.disableVertexAttribArray(D.hue)

      // the layer planes, back to front
      gl.useProgram(plane)
      gl.bindBuffer(gl.ARRAY_BUFFER, quad)
      gl.enableVertexAttribArray(P.p)
      gl.vertexAttribPointer(P.p, 2, gl.FLOAT, false, 0, 0)
      gl.uniform1i(P.tex, 0)
      gl.activeTexture(gl.TEXTURE0)
      const gap = 0.95
      textures.forEach((tx, i) => {
        const z = (i - 1.5) * gap * apart
        const bob = reduced ? 0 : Math.sin(t * 1.1 + i * 1.3) * 0.035 * apart
        const mvp = mul(vp, translate(0, bob, z))
        gl.uniformMatrix4fv(P.mvp, false, mvp)
        gl.uniform1f(P.alpha, 1)
        gl.uniform1f(P.edge, Math.min(1, apart * 1.3))
        gl.uniform3fv(P.edgeC, EDGE_COLORS[i])
        gl.bindTexture(gl.TEXTURE_2D, tx)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

        // label at the plane's top-left corner
        const label = labelsRef.current[i]
        if (label) {
          const [x, y] = project(mvp, -PW, PH, 0)
          const px = (x * 0.5 + 0.5) * canvas.clientWidth, py = (0.5 - y * 0.5) * canvas.clientHeight
          label.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-2px, calc(-100% - 8px))`
          label.style.opacity = String(Math.max(0, apart * 1.4 - 0.4))
        }
      })
    }
    raf = requestAnimationFrame(frame)
    return () => { cancelAnimationFrame(raf); io.disconnect() }
  }, [])

  // pointer: hover tilts, drag spins
  const onMove = (e: React.PointerEvent) => {
    const s = state.current
    const r = e.currentTarget.getBoundingClientRect()
    s.tx = ((e.clientX - r.left) / r.width - 0.5) * 2
    s.ty = ((e.clientY - r.top) / r.height - 0.5) * 2
    if (s.drag) {
      const nx = s.drag.ry + (e.clientX - s.drag.x) / 260
      const ny = s.drag.rx + (e.clientY - s.drag.y) / 260
      s.spinY = nx - s.ry; s.spinX = ny - s.rx
      s.ry = nx; s.rx = ny
    }
  }

  return (
    <div className="hero3d" onPointerMove={onMove} onPointerLeave={() => { state.current.tx = 0; state.current.ty = 0 }}
      onPointerDown={e => { const s = state.current; s.drag = { x: e.clientX, y: e.clientY, rx: s.rx, ry: s.ry }; e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerUp={() => { state.current.drag = null }}>
      <canvas ref={canvasRef} aria-label="Lyro overlay layers in 3D" role="img" />
      {HERO_LAYERS.map((name, i) => (
        <div key={name} className={'hero3d-label l' + i} ref={el => { labelsRef.current[i] = el }}>
          <i /><b>{name}<span>{['background', 'shaped photo', 'live text', 'badge & chat'][i]}</span></b>
        </div>
      ))}
    </div>
  )
}
