import { useEffect, useMemo, useRef, useState } from 'react'
import type { AnimAfter, AnimEasing, AnimType, ChromaKey, Fill, FrameShape, GroupFx, Layer, LayerAnim } from '../types'
import { drawScene, frameImageRect } from '../lib/render'
import { newFrameLayer, newImageLayer, newTextLayer, FRAME_SHAPES } from '../lib/layers'
import { BUILTIN_FONTS } from '../lib/fonts'
import { AFTERS, ANIM_TYPES, EASE, EASINGS, animLength, defaultAnim, groupPassLength, groupPeriod, groupTime } from '../lib/anim'
import { applyKey, guessKeyColor, keyDefaults } from '../lib/chroma'
import { layerRect } from '../lib/geometry'
import { drawBackdrop, drawBadge, drawPortrait, drawScreenShot, makeDoc, sizeCanvas, useAssets, useClock, useFontsReady, useOnScreen } from './kit'
import { Color, Demo, Seg, Slider, Toggle } from './ui'

/* ---------------- Text styling ---------------- */

const weightFor = (family: string) => {
  const w = BUILTIN_FONTS.find(f => f.family === family)?.weights ?? [400]
  return w.includes(800) ? 800 : w.includes(700) ? 700 : w[w.length - 1]
}

export function TextFxDemo() {
  const [text, setText] = useState('RANKED NIGHT')
  const [font, setFont] = useState('Bebas Neue')
  const [size, setSize] = useState(120)
  const [track, setTrack] = useState(2)
  const [fill, setFill] = useState<Fill>('gradient')
  const [c1, setC1] = useState('#ffffff')
  const [c2, setC2] = useState('#ffb547')
  const [glow, setGlow] = useState(true)
  const [glowC, setGlowC] = useState('#ff6b3d')
  const [glowB, setGlowB] = useState(24)
  const [stroke, setStroke] = useState(false)
  const [strokeC, setStrokeC] = useState('#1a0b05')
  const [strokeW, setStrokeW] = useState(5)
  const fontsN = useFontsReady()
  const bg = useMemo(() => drawBackdrop(960, 300), [])
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const weight = weightFor(font)
    const layer = newTextLayer({ text: text || ' ', font, weight, size, track, fill, c1, c2, glow, glowC, glowB, stroke, strokeC, strokeW, w: 920 }, 0)
    const draw = () => { if (ref.current) drawScene(sizeCanvas(ref.current, 960, 300), makeDoc(960, 300, [layer]), bg, {}) }
    draw()
    void document.fonts.load(`${weight} ${size}px "${font}"`).then(draw, () => {})
  }, [text, font, size, track, fill, c1, c2, glow, glowC, glowB, stroke, strokeC, strokeW, bg, fontsN])

  return (
    <Demo title="Text styling" stage={<canvas ref={ref} className="d-canvas" />}
      hint={<>Every control here is the same one you'll find in the <b>Typography</b> and <b>Fill & effects</b> sections of the inspector, drawn by Lyro's own renderer.</>}>
      <label className="d-field"><span className="d-lbl">Text</span><input className="d-in" value={text} maxLength={28} onChange={e => setText(e.target.value)} /></label>
      <label className="d-field"><span className="d-lbl">Font</span>
        <select className="d-in" value={font} onChange={e => setFont(e.target.value)}>
          {BUILTIN_FONTS.map(f => <option key={f.family}>{f.family}</option>)}
        </select>
      </label>
      <Slider label="Size" value={size} min={40} max={160} step={1} digits={0} unit="px" onChange={setSize} />
      <Slider label="Letter spacing" value={track} min={-4} max={20} step={0.5} digits={1} onChange={setTrack} />
      <div className="d-field"><span className="d-lbl">Fill</span>
        <div className="d-row">
          <Seg label="Fill" value={fill} onChange={setFill} options={[{ value: 'solid', label: 'Solid' }, { value: 'gradient', label: 'Gradient' }]} />
          <Color label="Top colour" value={c1} onChange={setC1} />
          {fill === 'gradient' && <Color label="Bottom colour" value={c2} onChange={setC2} />}
        </div>
      </div>
      <div className="d-row"><Toggle label="Glow" on={glow} onChange={setGlow} />{glow && <Color label="Glow colour" value={glowC} onChange={setGlowC} />}</div>
      {glow && <Slider label="Glow blur" value={glowB} min={2} max={60} step={1} digits={0} onChange={setGlowB} />}
      <div className="d-row"><Toggle label="Outline" on={stroke} onChange={setStroke} />{stroke && <Color label="Outline colour" value={strokeC} onChange={setStrokeC} />}</div>
      {stroke && <Slider label="Outline width" value={strokeW} min={1} max={16} step={0.5} digits={1} onChange={setStrokeW} />}
    </Demo>
  )
}

/* ---------------- Frames ---------------- */

const SHAPE_LABEL: Record<FrameShape, string> = { circle: 'Circle', rounded: 'Rounded', rect: 'Square', hexagon: 'Hexagon', diamond: 'Diamond' }
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export function FrameDemo() {
  const [shape, setShape] = useState<FrameShape>('circle')
  const [w, setW] = useState(320)
  const [h, setH] = useState(320)
  const [zoom, setZoom] = useState(1.15)
  const [radius, setRadius] = useState(48)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [border, setBorder] = useState(true)
  const [borderC, setBorderC] = useState('#ffffff')
  const [borderW, setBorderW] = useState(8)
  const [filled, setFilled] = useState(true)
  const [ghost, setGhost] = useState(false)
  const assets = useAssets(() => ({ photo: drawPortrait(640, 480) }))
  const bg = useMemo(() => drawBackdrop(960, 420), [])
  const ref = useRef<HTMLCanvasElement>(null)
  const drag = useRef(false)

  const layer = useMemo(() => newFrameLayer({
    shape, w, h, zoom, radius, panX: pan.x, panY: pan.y, border, borderC, borderW, assetId: filled ? 'photo' : '', lockAspect: false,
  }, 0), [shape, w, h, zoom, radius, pan, border, borderC, borderW, filled])

  useEffect(() => {
    if (!ref.current || !assets) return
    const ctx = sizeCanvas(ref.current, 960, 420)
    drawScene(ctx, makeDoc(960, 420, [layer]), bg, assets, { placeholders: true })
    const img = assets.photo.img
    if (ghost && filled) {
      // like the editor while moving a photo inside its frame: the rest of the photo shows faintly
      const r = layerRect(layer, 960, 420)
      const ir = frameImageRect(layer, r.x, r.y, img.naturalWidth, img.naturalHeight)
      ctx.save()
      ctx.globalAlpha = 0.25
      ctx.drawImage(img, ir.x, ir.y, ir.w, ir.h)
      ctx.globalAlpha = 1
      ctx.setLineDash([8, 6]); ctx.strokeStyle = '#ff6b3d'; ctx.lineWidth = 2
      ctx.strokeRect(ir.x, ir.y, ir.w, ir.h)
      ctx.restore()
    }
  }, [layer, assets, bg, ghost, filled])

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current || !assets) return
    const k = 960 / e.currentTarget.getBoundingClientRect().width
    const img = assets.photo.img
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom
    const dw = img.naturalWidth * s, dh = img.naturalHeight * s
    setPan(p => ({
      x: dw > w ? clamp(p.x + (e.movementX * k * 2) / (dw - w), -1, 1) : 0,
      y: dh > h ? clamp(p.y + (e.movementY * k * 2) / (dh - h), -1, 1) : 0,
    }))
  }

  return (
    <Demo title="Frames: photos that fit the shape"
      stage={<canvas ref={ref} className={'d-canvas grab' + (ghost ? ' grabbing' : '')}
        onPointerDown={e => { if (!filled) return; drag.current = true; setGhost(true); e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={onMove} onPointerUp={() => { drag.current = false; setGhost(false) }} />}
      hint={<>Drag the photo to move it inside the frame. In the editor, <b>double-click</b> the frame first, then drag.</>}>
      <div className="d-field"><span className="d-lbl">Shape</span>
        <div className="d-shapes">
          {FRAME_SHAPES.map(s => (
            <button key={s} className={s === shape ? 'on' : ''} onClick={() => setShape(s)} title={SHAPE_LABEL[s]} aria-label={SHAPE_LABEL[s]}><i className={'shp ' + s} /></button>
          ))}
        </div>
      </div>
      {shape === 'rounded' && <Slider label="Corner radius" value={radius} min={0} max={160} step={1} digits={0} unit="px" onChange={setRadius} />}
      <Slider label="Width" value={w} min={160} max={640} step={1} digits={0} unit="px" onChange={setW} />
      <Slider label="Height" value={h} min={160} max={400} step={1} digits={0} unit="px" onChange={setH} />
      <Slider label="Zoom" value={zoom} min={1} max={3} step={0.01} digits={2} unit="×" onChange={setZoom} />
      <div className="d-row"><Toggle label="Border" on={border} onChange={setBorder} />{border && <Color label="Border colour" value={borderC} onChange={setBorderC} />}</div>
      {border && <Slider label="Border width" value={borderW} min={1} max={30} step={1} digits={0} unit="px" onChange={setBorderW} />}
      <div className="d-row">
        <Toggle label={filled ? 'Photo in frame' : 'Empty frame'} on={filled} onChange={setFilled} />
        <button className="d-btn" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }) }}>Reset fit</button>
      </div>
    </Demo>
  )
}

/* ---------------- Layers ---------------- */

export function LayersDemo() {
  const assets = useAssets(() => ({ photo: drawPortrait(480, 480), live: drawBadge('LIVE', '#ff3d5a') }))
  const fontsN = useFontsReady()
  const bg = useMemo(() => drawBackdrop(960, 380), [])
  const base = useMemo<Layer[]>(() => [
    newTextLayer({ name: 'Headline', text: 'TOP OF THE HOUR', font: 'Anton', size: 70, w: 620, x: 170, y: 250, glow: true, glowC: '#000000', glowB: 20 }, 0),
    newImageLayer({ name: 'LIVE badge', assetId: 'live', x: 520, y: 70, w: 220, h: 80 }, 1),
    newFrameLayer({ name: 'Webcam frame', assetId: 'photo', x: 360, y: 40, w: 260, h: 260, border: true, borderC: '#ffb547' }, 2),
  ], [])
  const [order, setOrder] = useState(() => base.map(l => l.id))
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [sel, setSel] = useState<string | null>(base[0].id)
  const ref = useRef<HTMLCanvasElement>(null)

  const layers = useMemo(() => order.map(id => {
    const l = base.find(x => x.id === id)!
    return { ...l, visible: !hidden.has(id) }
  }), [order, hidden, base])

  useEffect(() => {
    if (!ref.current || !assets) return
    const ctx = sizeCanvas(ref.current, 960, 380)
    drawScene(ctx, makeDoc(960, 380, layers), bg, assets)
    const l = layers.find(x => x.id === sel)
    if (l?.visible) {
      const r = layerRect(l, 960, 380)
      ctx.save(); ctx.strokeStyle = '#ff6b3d'; ctx.lineWidth = 3; ctx.setLineDash([10, 6])
      ctx.strokeRect(r.x - 4, r.y - 4, r.w + 8, r.h + 8); ctx.restore()
    }
  }, [layers, assets, bg, sel, fontsN])

  const move = (id: string, d: number) => setOrder(o => {
    const i = o.indexOf(id), j = i + d
    if (j < 0 || j >= o.length) return o
    const n = [...o];[n[i], n[j]] = [n[j], n[i]]
    return n
  })
  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) * (960 / r.width), y = (e.clientY - r.top) * (380 / r.height)
    const hit = layers.find(l => { if (!l.visible) return false; const b = layerRect(l, 960, 380); return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h })
    setSel(hit?.id ?? null)
  }

  return (
    <Demo title="Layers: order and visibility" stage={<canvas ref={ref} className="d-canvas" onPointerDown={pick} />}
      hint={<>The top of the list is drawn on top. Hidden layers don't appear in the editor, exports or OBS, but they keep their settings.</>}>
      <div className="d-layers" role="list">
        {layers.map((l, i) => (
          <div key={l.id} role="listitem" className={'d-lrow' + (l.id === sel ? ' sel' : '') + (l.visible ? '' : ' off')} onClick={() => setSel(l.id)}>
            <button className="d-eye" aria-label={l.visible ? 'Hide' : 'Show'} title={l.visible ? 'Hide (Ctrl+Shift+H)' : 'Show'}
              onClick={e => { e.stopPropagation(); setHidden(s => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n }) }}>
              {l.visible
                ? <svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
                : <svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4.4-1" /></svg>}
            </button>
            <span className={'d-kind ' + l.kind}>{l.kind === 'text' ? 'T' : l.kind === 'frame' ? '◯' : '▣'}</span>
            <span className="d-lname">{l.name}</span>
            <button className="d-mini" disabled={i === 0} aria-label="Move up" onClick={e => { e.stopPropagation(); move(l.id, -1) }}>▲</button>
            <button className="d-mini" disabled={i === layers.length - 1} aria-label="Move down" onClick={e => { e.stopPropagation(); move(l.id, 1) }}>▼</button>
          </div>
        ))}
      </div>
      <p className="d-note">Try moving <b>Webcam frame</b> to the top: it now covers the headline.</p>
    </Demo>
  )
}

/* ---------------- Green screen ---------------- */

export function ChromaDemo() {
  const [screen, setScreen] = useState<'green' | 'blue'>('green')
  const [on, setOn] = useState(true)
  const [key, setKey] = useState<ChromaKey>(() => keyDefaults('#22d14a'))
  const [split, setSplit] = useState(0.5)
  const sources = useMemo(() => ({ green: drawScreenShot('green'), blue: drawScreenShot('blue') }), [])
  const scene = useMemo(() => {
    const c = drawBackdrop(640, 400), ctx = c.getContext('2d')!
    ctx.fillStyle = 'rgba(255,107,61,.25)'
    ctx.beginPath(); ctx.arc(520, 90, 60, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = 'rgba(77,163,255,.2)'
    ctx.fillRect(40, 300, 200, 60)
    return c
  }, [])
  const ref = useRef<HTMLCanvasElement>(null)
  const dragging = useRef(false)

  useEffect(() => {
    if (!ref.current) return
    const ctx = sizeCanvas(ref.current, 640, 400)
    const src = sources[screen]
    ctx.clearRect(0, 0, 640, 400)
    ctx.drawImage(scene, 0, 0)
    ctx.drawImage(on ? applyKey(src, key) : src, 0, 0)
    // left of the handle: the original recording
    ctx.save()
    ctx.beginPath(); ctx.rect(0, 0, 640 * split, 400); ctx.clip()
    ctx.drawImage(src, 0, 0)
    ctx.restore()
  }, [screen, on, key, split, sources, scene])

  const setFrom = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    setSplit(clamp((e.clientX - r.left) / r.width, 0, 1))
  }
  const preset = (color: string) => { setKey(keyDefaults(color)); setOn(true) }

  return (
    <Demo title="Remove green screen"
      stage={
        <div className="d-compare" onPointerDown={e => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); setFrom(e) }}
          onPointerMove={e => dragging.current && setFrom(e)} onPointerUp={() => { dragging.current = false }}>
          <canvas ref={ref} className="d-canvas" />
          <div className="d-split" style={{ left: split * 100 + '%' }}><span>◂ ▸</span></div>
          <span className="d-badge l">Original</span><span className="d-badge r">Keyed</span>
        </div>}
      hint={<>Drag across the picture to compare. This is the real keyer Lyro uses (WebGL, the same maths as OBS's Chroma Key filter).</>}>
      <div className="d-field"><span className="d-lbl">Recording</span>
        <Seg label="Recording" value={screen} onChange={v => { setScreen(v); preset(guessKeyColor(sources[v])) }}
          options={[{ value: 'green', label: 'Green screen' }, { value: 'blue', label: 'Blue screen' }]} />
      </div>
      <Toggle label="Remove green screen" on={on} onChange={setOn} />
      <div className="d-field"><span className="d-lbl">Screen colour</span>
        <div className="d-row">
          <Color label="Screen colour" value={key.color} onChange={c => setKey(k => ({ ...k, color: c }))} />
          <button className="d-btn" onClick={() => preset('#00ff00')}><i className="kc" style={{ background: '#00ff00' }} />Green</button>
          <button className="d-btn" onClick={() => preset('#0000ff')}><i className="kc" style={{ background: '#0000ff' }} />Blue</button>
          <button className="d-btn" onClick={() => preset(guessKeyColor(sources[screen]))}>Detect</button>
        </div>
      </div>
      <Slider label="Similarity" value={key.similarity} min={0.001} max={1} step={0.001} digits={3} onChange={v => setKey(k => ({ ...k, similarity: v }))} />
      <Slider label="Smoothness" value={key.smoothness} min={0.001} max={1} step={0.001} digits={3} onChange={v => setKey(k => ({ ...k, smoothness: v }))} />
      <Slider label="Spill reduction" value={key.spill} min={0.001} max={1} step={0.001} digits={3} onChange={v => setKey(k => ({ ...k, spill: v }))} />
      <button className="d-btn" onClick={() => preset(key.color)}>Reset settings</button>
    </Demo>
  )
}

/* ---------------- Animation playground ---------------- */

const TYPE_ICON: Record<AnimType, string> = {
  fade: '◐', 'fly-left': '→', 'fly-right': '←', 'fly-up': '↑', 'fly-down': '↓', zoom: '⤢', pop: '✺', bounce: '⤓', wipe: '▤', typewriter: '⌨',
}

function EaseGraph({ easing, p }: { easing: AnimEasing; p: number }) {
  const f = EASE[easing]
  const y = (v: number) => 70 - v * 56
  const d = Array.from({ length: 41 }, (_, i) => { const x = i / 40; return `${i ? 'L' : 'M'}${(8 + x * 104).toFixed(1)},${y(f(x)).toFixed(1)}` }).join('')
  return (
    <svg className="d-ease" viewBox="0 0 120 80" aria-label="Speed curve">
      <path d="M8 70H112M8 14H112" className="axis" />
      <path d={d} className="curve" />
      <circle cx={8 + p * 104} cy={y(f(p))} r="4" className="dot" />
    </svg>
  )
}

export function AnimPlayground() {
  const [type, setType] = useState<AnimType>('fly-left')
  const [duration, setDuration] = useState(0.6)
  const [delay, setDelay] = useState(0)
  const [easing, setEasing] = useState<AnimEasing>('ease-out')
  const [after, setAfter] = useState<AnimAfter>('stay')
  const [hold, setHold] = useState(1.5)
  const [target, setTarget] = useState<'text' | 'image'>('text')
  const [playing, setPlaying] = useState(true)
  const [t, setT] = useState(0)
  const base = useRef(0)
  const wrap = useRef<HTMLDivElement>(null)
  const onScreen = useOnScreen(wrap)
  const assets = useAssets(() => ({ badge: drawBadge('NEW FOLLOWER', '#ff6b3d', 420, 90) }))
  const fontsN = useFontsReady()
  const bg = useMemo(() => drawBackdrop(960, 340), [])
  const ref = useRef<HTMLCanvasElement>(null)

  const anim: LayerAnim = useMemo(() => ({ type, duration, delay, easing, after, hold }), [type, duration, delay, easing, after, hold])
  const len = after === 'loop' ? animLength(anim) : animLength(anim) + 0.6
  const layer = useMemo(() => target === 'text'
    ? newTextLayer({ text: 'THANKS FOR THE RAID!', font: 'Bebas Neue', size: 96, w: 900, fill: 'gradient', c1: '#ffffff', c2: '#ffb547', glow: true, glowC: '#ff6b3d', glowB: 22, anim }, 0)
    : newImageLayer({ assetId: 'badge', w: 420, h: 90, anim }, 0), [target, anim])

  // any change replays from the start, like the editor's preview
  const [epoch, setEpoch] = useState(0)
  const [shown, setShown] = useState({ anim, target })
  if (shown.anim !== anim || shown.target !== target) { setShown({ anim, target }); setEpoch(e => e + 1); setT(0); setPlaying(true) }
  const restart = () => { setEpoch(e => e + 1); setT(0); setPlaying(true) }
  useEffect(() => { base.current = 0 }, [epoch])

  useClock(playing && onScreen, epoch, s => {
    const now = base.current + s
    if (after === 'loop') setT(now % Math.max(0.01, len))
    else if (now >= len) { setT(len); base.current = len; setPlaying(false) }
    else setT(now)
  })

  useEffect(() => {
    if (!ref.current || !assets) return
    drawScene(sizeCanvas(ref.current, 960, 340), makeDoc(960, 340, [layer]), bg, assets, { t })
  }, [layer, t, assets, bg, fontsN])

  const tt = after === 'loop' ? t % Math.max(0.01, animLength(anim)) : t
  const p = clamp((tt - delay) / Math.max(0.01, duration), 0, 1)
  const curveLocked = type === 'bounce' || type === 'typewriter'
  const pct = (v: number) => `${(v / len) * 100}%`

  return (
    <div ref={wrap}>
      <Demo title="Animation playground" wide
        stage={<>
          <canvas ref={ref} className="d-canvas" />
          <div className="d-scrub">
            <button className="d-play" onClick={() => (playing ? (base.current = t, setPlaying(false)) : t >= len - 0.001 ? restart() : setPlaying(true))} aria-label={playing ? 'Pause' : 'Play'}>
              {playing ? '❚❚' : '▶'}
            </button>
            <div className="d-track">
              <div className="d-seg-delay" style={{ width: pct(delay) }} />
              <div className="d-seg-in" style={{ left: pct(delay), width: pct(duration) }} />
              {after !== 'stay' && <>
                <div className="d-seg-hold" style={{ left: pct(delay + duration), width: pct(Math.min(hold, len - delay - duration)) }} />
                <div className="d-seg-out" style={{ left: pct(delay + duration + hold), width: pct(Math.max(0, Math.min(duration, len - delay - duration - hold))) }} />
              </>}
              <input type="range" min={0} max={len} step={0.001} value={t} aria-label="Scrub time"
                onChange={e => { setPlaying(false); const v = Number(e.target.value); base.current = v; setT(v) }} />
              <div className="d-head" style={{ left: pct(t) }} />
            </div>
            <span className="d-time mono">{t.toFixed(2)}s</span>
          </div>
          <div className="d-legend"><i className="dl" />delay<i className="in" />entrance{after !== 'stay' && <><i className="hold" />visible<i className="out" />{after === 'loop' ? 'exit, then repeats' : 'exit'}</>}</div>
        </>}>
        <div className="d-field"><span className="d-lbl">Animate a</span>
          <Seg label="Layer" value={target} onChange={setTarget} options={[{ value: 'text', label: 'Text layer' }, { value: 'image', label: 'Image layer' }]} />
        </div>
        <div className="d-field"><span className="d-lbl">Animation</span>
          <div className="d-types">
            {ANIM_TYPES.map(a => (
              <button key={a.type} className={a.type === type ? 'on' : ''} onClick={() => { const d = defaultAnim(a.type); setType(a.type); setEasing(d.easing) }}>
                <i>{TYPE_ICON[a.type]}</i>{a.label.replace('Fly in from ', 'Fly ')}
              </button>
            ))}
          </div>
        </div>
        <div className="d-grid2">
          <Slider label="Duration" value={duration} min={0.1} max={3} step={0.05} unit="s" onChange={setDuration} />
          <Slider label="Delay" value={delay} min={0} max={2} step={0.05} unit="s" onChange={setDelay} />
        </div>
        <div className="d-field"><span className="d-lbl">Speed curve {curveLocked && <em>(set by {type})</em>}</span>
          <div className="d-row ease-row">
            <select className="d-in" value={easing} disabled={curveLocked} onChange={e => setEasing(e.target.value as AnimEasing)}>
              {EASINGS.map(x => <option key={x.easing} value={x.easing}>{x.label}</option>)}
            </select>
            <EaseGraph easing={easing} p={p} />
          </div>
        </div>
        <div className="d-field"><span className="d-lbl">Afterwards</span>
          <Seg label="Afterwards" value={after} onChange={setAfter} options={AFTERS.map(a => ({ value: a.after, label: a.label }))} />
        </div>
        {after !== 'stay' && <Slider label={after === 'loop' ? 'Visible for, then repeats' : 'Visible for, then leaves'} value={hold} min={0.2} max={4} step={0.1} unit="s" onChange={setHold} />}
      </Demo>
    </div>
  )
}

/* ---------------- Template timeline: loop + replay ---------------- */

const G = 'g-lower'
const BLOCK_TYPES = ['none', 'fade', 'zoom', 'pop', 'fly-up'] as const
type Block = typeof BLOCK_TYPES[number]

const ELEMENTS: { name: string; color: string; anim: Omit<LayerAnim, 'delay'> }[] = [
  { name: 'Bar (image)', color: '#ff6b3d', anim: { ...defaultAnim('fly-left'), duration: 0.7 } },
  { name: 'Name (text)', color: '#ffb547', anim: { ...defaultAnim('wipe'), duration: 0.6 } },
  { name: 'Role (text)', color: '#4da3ff', anim: { ...defaultAnim('typewriter'), duration: 1.1 } },
  { name: 'LIVE badge', color: '#c084fc', anim: { ...defaultAnim('pop'), duration: 0.5 } },
]

export function TimelineDemo() {
  const assets = useAssets(() => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 120
    const ctx = c.getContext('2d')!
    const g = ctx.createLinearGradient(0, 0, 600, 0); g.addColorStop(0, '#1d1530'); g.addColorStop(1, 'rgba(29,21,48,.6)')
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(0, 0, 600, 120, 14); ctx.fill()
    ctx.fillStyle = '#ff6b3d'; ctx.beginPath(); ctx.roundRect(0, 0, 12, 120, [14, 0, 0, 14]); ctx.fill()
    return { bar: c, live: drawBadge('LIVE', '#ff3d5a', 150, 56) }
  })
  const fontsN = useFontsReady()
  const bg = useMemo(() => drawBackdrop(960, 360), [])
  const [delays, setDelays] = useState([0, 0.35, 0.8, 1.3])
  const [block, setBlock] = useState<Block>('none')
  const [loop, setLoop] = useState(true)
  const [pause, setPause] = useState(1.2)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(true)
  const base = useRef(0)
  const wrap = useRef<HTMLDivElement>(null)
  const onScreen = useOnScreen(wrap)
  const ref = useRef<HTMLCanvasElement>(null)


  const doc = useMemo(() => {
    const a = (i: number) => ({ ...ELEMENTS[i].anim, delay: delays[i] })
    const layers: Layer[] = [
      newImageLayer({ assetId: 'live', x: 610, y: 172, w: 150, h: 56, group: G, anim: a(3) }, 3),
      newTextLayer({ text: 'Caster · Grand Finals', font: 'Inter', weight: 600, size: 26, lh: 1.2, w: 520, x: 96, y: 282, align: 'left', c1: '#c9cdd6', group: G, anim: a(2) }, 2),
      newTextLayer({ text: 'ALEX "NOVA" RIVERA', font: 'Bebas Neue', size: 60, w: 520, x: 94, y: 216, align: 'left', group: G, anim: a(1) }, 1),
      newImageLayer({ assetId: 'bar', x: 70, y: 200, w: 600, h: 120, group: G, anim: a(0) }, 0),
    ]
    const fx: Record<string, GroupFx> = block !== 'none' || loop ? { [G]: { anim: block === 'none' ? null : defaultAnim(block), loop: loop ? pause : null } } : {}
    return makeDoc(960, 360, layers, { groups: { [G]: 'Lower third' }, groupFx: fx })
  }, [delays, block, loop, pause])

  const period = groupPeriod(doc, G)
  const pass = groupPassLength(doc, G)
  const len = period ?? pass + 0.6
  const gt = groupTime(doc, G, t)

  const [epoch, setEpoch] = useState(0)
  const replay = () => { setEpoch(e => e + 1); setT(0); setPlaying(true) }
  const [shownDoc, setShownDoc] = useState(doc)
  if (shownDoc !== doc) { setShownDoc(doc); replay() }
  useEffect(() => { base.current = 0 }, [epoch])
  useClock(playing && onScreen, epoch, s => {
    const now = base.current + s
    if (!period && now >= len) { setT(len); base.current = len; setPlaying(false) } else setT(now)
  })

  useEffect(() => {
    if (!ref.current || !assets) return
    drawScene(sizeCanvas(ref.current, 960, 360), doc, bg, assets, { t })
  }, [doc, t, assets, bg, fontsN])

  // drag a bar sideways to change that element's delay
  const laneRef = useRef<HTMLDivElement>(null)
  const dragBar = (i: number) => (e: React.PointerEvent) => {
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const x0 = e.clientX, d0 = delays[i], width = laneRef.current!.getBoundingClientRect().width
    const move = (ev: PointerEvent) => {
      const v = Math.round(clamp(d0 + ((ev.clientX - x0) / width) * len, 0, 2.5) * 20) / 20
      setDelays(ds => ds.map((d, j) => (j === i ? v : d)))
    }
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  const pct = (v: number) => `${(v / len) * 100}%`
  const blockAnim = doc.groupFx[G]?.anim

  return (
    <div ref={wrap}>
      <Demo title="Template animation, loop and replay" wide
        stage={<>
          <canvas ref={ref} className="d-canvas" />
          <div className="d-timeline" ref={laneRef}>
            {blockAnim && (
              <div className="d-lane block"><span>Template block</span>
                <div className="d-lane-track"><div className="d-bar" style={{ left: pct(blockAnim.delay), width: pct(blockAnim.duration), background: '#3ddc97' }} /></div>
              </div>
            )}
            {ELEMENTS.map((el, i) => (
              <div className="d-lane" key={el.name}><span><i style={{ background: el.color }} />{el.name}</span>
                <div className="d-lane-track">
                  <div className="d-bar drag" style={{ left: pct(delays[i]), width: pct(el.anim.duration), background: el.color }} onPointerDown={dragBar(i)} title="Drag to change the delay">
                    <em>{delays[i].toFixed(2)}s</em>
                  </div>
                </div>
              </div>
            ))}
            <div className="d-lane ruler"><span />
              <div className="d-lane-track">
                {period && <div className="d-pause" style={{ left: pct(period - pause), width: pct(pause) }}>pause</div>}
              </div>
            </div>
            <div className="d-tl-cursor"><div className="d-head" style={{ left: pct(gt) }} /></div>
          </div>
        </>}
        hint={<>Drag the coloured bars to change each element's delay. Every element starts from the same template clock, so staggered elements never drift apart, however many times it loops.</>}>
        <button className="d-btn primary" onClick={replay}>↻ Replay template animation</button>
        <div className="d-field"><span className="d-lbl">Template animation (whole block)</span>
          <Seg label="Template animation" value={block} onChange={setBlock}
            options={BLOCK_TYPES.map(b => ({ value: b, label: b === 'none' ? 'None' : ANIM_TYPES.find(x => x.type === b)!.label.replace('Fly in from bottom', 'Fly up') }))} />
        </div>
        <Toggle label="Repeat like a GIF" on={loop} onChange={setLoop} />
        {loop && <Slider label="Pause before repeating" value={pause} min={0} max={3} step={0.1} unit="s" onChange={setPause} />}
        <div className="d-stat">
          {period
            ? <>One cycle = longest animation <b>{(period - pause).toFixed(2)}s</b> + pause <b>{pause.toFixed(1)}s</b> = <b>{period.toFixed(2)}s</b>. A GIF/MP4 export is exactly one cycle, so it loops seamlessly.</>
            : <>Plays once: <b>{pass.toFixed(2)}s</b> until the last element is in. Press replay to run it again.</>}
        </div>
      </Demo>
    </div>
  )
}
