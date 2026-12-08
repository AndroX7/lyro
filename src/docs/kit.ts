import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Asset, Doc, Layer } from '../types'

/** Helpers for the docs demos: they draw with Lyro's real renderer, on small made-up documents. */

export const makeDoc = (width: number, height: number, layers: Layer[], extra: Partial<Doc> = {}): Doc =>
  ({ name: 'demo', width, height, layers, groups: {}, bgKey: null, groupFx: {}, ...extra })

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, ctx: c.getContext('2d')! }
}

/** A stand-in "photo": sunset sky, hills and a person, so frame cropping is easy to see. */
export function drawPortrait(w = 640, h = 480) {
  const { c, ctx } = canvas(w, h)
  const sky = ctx.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, '#2b1055'); sky.addColorStop(0.55, '#d6456b'); sky.addColorStop(1, '#ffb547')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = 'rgba(255,230,170,.9)'
  ctx.beginPath(); ctx.arc(w * 0.72, h * 0.42, h * 0.13, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = '#3a1446'
  ctx.beginPath(); ctx.moveTo(0, h * 0.72)
  for (let x = 0; x <= w; x += 8) ctx.lineTo(x, h * 0.72 - Math.sin(x / w * 5) * h * 0.06)
  ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill()
  // person
  ctx.fillStyle = '#17091f'
  ctx.beginPath(); ctx.arc(w * 0.42, h * 0.45, h * 0.12, 0, Math.PI * 2); ctx.fill()
  ctx.beginPath(); ctx.ellipse(w * 0.42, h * 0.95, h * 0.3, h * 0.33, 0, Math.PI, 0); ctx.fill()
  return c
}

const SCREENS = {
  green: { inner: '#22d14a', outer: '#109a2c', spill: 'rgba(40,255,90,.85)' },
  blue: { inner: '#2a5bff', outer: '#1236b8', spill: 'rgba(60,110,255,.85)' },
}

/** A mascot on a green (or blue) screen, with a bit of spill on its edges like a real recording. */
export function drawScreenShot(screen: keyof typeof SCREENS = 'green', w = 640, h = 400) {
  const { c, ctx } = canvas(w, h)
  const s = SCREENS[screen]
  const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.7)
  g.addColorStop(0, s.inner); g.addColorStop(1, s.outer)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  const cx = w / 2, cy = h * 0.52
  ctx.shadowColor = s.spill
  ctx.shadowBlur = 14
  // hoodie
  ctx.fillStyle = '#ff6b3d'
  ctx.beginPath(); ctx.ellipse(cx, h + 20, w * 0.22, h * 0.42, 0, Math.PI, 0); ctx.fill()
  // head
  ctx.fillStyle = '#ffd7b0'
  ctx.beginPath(); ctx.arc(cx, cy - h * 0.08, h * 0.2, 0, Math.PI * 2); ctx.fill()
  ctx.shadowBlur = 0
  // hair
  ctx.fillStyle = '#2b2140'
  ctx.beginPath(); ctx.arc(cx, cy - h * 0.13, h * 0.2, Math.PI * 1.02, Math.PI * 1.98); ctx.fill()
  // eyes + smile
  ctx.fillStyle = '#2b2140'
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + s * h * 0.07, cy - h * 0.07, h * 0.022, 0, Math.PI * 2); ctx.fill() }
  ctx.strokeStyle = '#2b2140'; ctx.lineWidth = 4; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.arc(cx, cy - h * 0.03, h * 0.06, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke()
  // headset
  ctx.strokeStyle = '#1b1d24'; ctx.lineWidth = 9
  ctx.beginPath(); ctx.arc(cx, cy - h * 0.09, h * 0.225, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke()
  ctx.fillStyle = '#1b1d24'
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.roundRect(cx + s * h * 0.22 - 12, cy - h * 0.13, 24, 44, 10); ctx.fill() }
  return c
}

/** A dark stream-scene backdrop for the demos. */
export function drawBackdrop(w: number, h: number) {
  const { c, ctx } = canvas(w, h)
  const g = ctx.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, '#16162a'); g.addColorStop(1, '#2a1630')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.strokeStyle = 'rgba(255,255,255,.05)'
  ctx.lineWidth = 1
  for (let x = 0; x < w; x += 32) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); ctx.stroke() }
  for (let y = 0; y < h; y += 32) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); ctx.stroke() }
  return c
}

/** A small rounded badge image (stands in for a logo / sticker). */
export function drawBadge(label: string, color: string, w = 220, h = 80) {
  const { c, ctx } = canvas(w, h)
  ctx.fillStyle = color
  ctx.beginPath(); ctx.roundRect(4, 4, w - 8, h - 8, h / 2 - 4); ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath(); ctx.arc(h / 2, h / 2, 9, 0, Math.PI * 2); ctx.fill()
  ctx.font = '800 30px Inter'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, h / 2 + 20, h / 2 + 1)
  return c
}

/** Turns made-up pictures into renderer assets; null until every image has decoded. */
export function useAssets(make: () => Record<string, HTMLCanvasElement>): Record<string, Asset> | null {
  const [assets, setAssets] = useState<Record<string, Asset> | null>(null)
  const makeRef = useRef(make)
  useEffect(() => {
    let alive = true
    // the pictures draw text with Inter: wait for it, or they bake in a fallback font
    const fonts = Promise.all([document.fonts.load('800 30px Inter'), document.fonts.load('600 20px Inter')]).catch(() => {})
    const entries = fonts.then(() => Object.entries(makeRef.current()).map(async ([id, c]) => {
      const url = c.toDataURL()
      const img = new Image()
      img.src = url
      await img.decode().catch(() => {})
      return [id, { id, name: id, blob: new Blob(), url, img }] as const
    }))
    void entries.then(e => Promise.all(e)).then(list => { if (alive) setAssets(Object.fromEntries(list)) })
    return () => { alive = false }
  }, [])
  return assets
}

/** Bumps when a web font finishes loading, so canvases drawn with a fallback font redraw. */
export function useFontsReady() {
  const [n, setN] = useState(0)
  useEffect(() => {
    const bump = () => setN(v => v + 1)
    void document.fonts.ready.then(bump)
    document.fonts.addEventListener('loadingdone', bump)
    return () => document.fonts.removeEventListener('loadingdone', bump)
  }, [])
  return n
}

export const prefersReducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** true while the element is on screen: demos only animate when someone can see them. */
export function useOnScreen<T extends Element>(ref: React.RefObject<T | null>, margin = '100px') {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { rootMargin: margin })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, margin])
  return on
}

/** Mac shows ⌘, everyone else Ctrl. */
export const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

/**
 * Calls `frame(seconds)` every animation frame while `running`; seconds count from when it
 * (re)started. A new `restart` value starts counting from 0 again.
 */
export function useClock(running: boolean, restart: number, frame: (t: number) => void) {
  const cb = useRef(frame)
  useLayoutEffect(() => { cb.current = frame })
  useEffect(() => {
    if (!running) return
    let raf = 0, start = performance.now()
    const tick = (now: number) => {
      cb.current((now - start) / 1000)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(now => { start = now; tick(now) })
    return () => cancelAnimationFrame(raf)
  }, [running, restart])
}

/** Sizes a canvas' backing store to the document size (the CSS scales it to fit). */
export function sizeCanvas(c: HTMLCanvasElement, w: number, h: number) {
  if (c.width !== w) c.width = w
  if (c.height !== h) c.height = h
  return c.getContext('2d')!
}
