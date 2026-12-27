import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import type { ShapeForm, ShapeLayer } from '../types'
import { AnimationSection, LayerTabs, PositionSection, Swatch, Toggle } from './Inspector'
import { moving } from '../lib/inspectorTab'
import { SHAPE_FORMS } from '../lib/layers'
import { FORM_BOX, FORM_LABELS, PAINTS, SHAPE_PRESETS, traceForm } from '../lib/shapeDraw'
import { pickShapeImage } from '../lib/gameSet'

/** Fill (cover, cropped) or Fit (the whole picture, nothing cut): how a picture sits in its shape. */
export function ImageFitSeg({ value, onChange }: { value: ShapeLayer['imgFit']; onChange: (v: 'cover' | 'contain') => void }) {
  return (
    <div className="seg sm img-fit">
      <button className={value !== 'contain' ? 'on' : ''} onClick={() => onChange('cover')} title="Fill the shape: the picture is cropped to cover it">Fill</button>
      <button className={value === 'contain' ? 'on' : ''} onClick={() => onChange('contain')} title="The whole picture inside the shape: nothing is cut off (turned too)">Fit</button>
    </div>
  )
}

/** The picture filling a shape: a thumbnail and the button to pick (or change) it, and how it sits. */
export function ShapeImage({ l }: { l: ShapeLayer }) {
  const url = useStore(s => (l.img ? s.assets[l.img]?.url : undefined))
  return (
    <div className="field">
      <div className="lbl">Picture <span className="dim">{l.imgFit === 'contain' ? 'whole, inside the shape' : 'covers the shape'}</span></div>
      <div className="mini-btns">
        <span className="shape-pic">{url ? <img src={url} alt="" /> : null}</span>
        <button className="btn" onClick={() => void pickShapeImage(l.id)}>{url ? 'Change picture…' : 'Choose picture…'}</button>
      </div>
      <ImageFitSeg value={l.imgFit} onChange={imgFit => { useStore.getState().setLayer(l.id, { imgFit }); useStore.getState().commit() }} />
    </div>
  )
}

/** A small live picture of a form (or of a layer's look), drawn once per change. */
export function FormThumb({ form, look, size = 34 }: { form: ShapeForm; look?: Partial<ShapeLayer>; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const sig = JSON.stringify(look ?? null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    c.width = c.height = Math.round(size * dpr)
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // the thumb's own form wins over the look's; corners stay crisp at this size
    const l = { points: 5, inner: 0.45, skew: 0.25, ...(look ?? {}), form, radius: form === 'rect' ? 6 : 1.5 }
    const pad = 4
    const w = size - pad * 2, h = form === 'line' ? 4 : form === 'pill' || form === 'arrow' || form === 'parallelogram' ? w * 0.55 : form === 'rect' ? w * 0.72 : w
    ctx.translate(pad, (size - h) / 2)
    traceForm(ctx, l, w, h)
    if (form === 'line') { ctx.lineCap = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = look?.c1 ?? '#cfd3dc'; ctx.stroke(); return }
    if (look?.paint && look.paint !== 'none') {
      const g = ctx.createLinearGradient(0, 0, w, h)
      g.addColorStop(0, look.c1 ?? '#fff'); g.addColorStop(1, look.paint === 'solid' ? look.c1 ?? '#fff' : look.c2 ?? '#fff')
      ctx.globalAlpha = Math.max(0.35, look.opacity ?? 1)
      ctx.fillStyle = g
      ctx.fill()
      ctx.globalAlpha = 1
    } else if (!look) { ctx.fillStyle = '#cfd3dc'; ctx.fill() }
    if (look?.stroke || look?.paint === 'none') { ctx.lineWidth = 1.6; ctx.strokeStyle = look.strokeC ?? '#fff'; ctx.stroke() }
    // `sig` stands for `look`
  }, [form, size, sig]) // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} className="form-thumb" style={{ width: size, height: size }} aria-hidden="true" />
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export function Slider({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  const commit = useStore.getState().commit
  return (
    <div className="field">
      <div className="lbl"><span>{label}</span><span className="mono">{Math.round(value * 100) / 100}{unit}</span></div>
      <div className="range-row">
        <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={e => onChange(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} />
      </div>
    </div>
  )
}

export function ShapeInspector({ l }: { l: ShapeLayer }) {
  const { setLayer, commit } = useStore.getState()
  const set = (p: Partial<ShapeLayer>, now = false) => { setLayer(l.id, p); if (now) commit() }
  const setForm = (form: ShapeForm) => {
    const box = FORM_BOX[form]
    // a line turns into a thick bar if it keeps a tall box, and back: give it its usual proportions
    const reshape = box && (form === 'line' || l.form === 'line') ? { w: box[0], h: box[1] } : {}
    set({ form, ...reshape }, true)
  }
  const line = l.form === 'line'
  const rounds = l.form !== 'ellipse' && l.form !== 'pill'
  return (
    <LayerTabs l={l} tabs={[
      { id: 'style', label: 'Style', render: () => <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Shape</span><span className="rmeta">{FORM_LABELS[l.form]}</span></div>
        <div className="form-grid" role="radiogroup" aria-label="Shape">
          {SHAPE_FORMS.map(f => (
            <button key={f} role="radio" aria-checked={l.form === f} className={'form-btn' + (l.form === f ? ' on' : '')} title={FORM_LABELS[f]} onClick={() => setForm(f)}>
              <FormThumb form={f} />
            </button>
          ))}
        </div>
        {(l.form === 'polygon' || l.form === 'star') && <Slider label={l.form === 'star' ? 'Points' : 'Sides'} value={l.points} min={3} max={12} onChange={points => set({ points })} />}
        {l.form === 'star' && <Slider label="Inner size" value={Math.round(l.inner * 100)} min={10} max={95} unit="%" onChange={v => set({ inner: v / 100 })} />}
        {(l.form === 'parallelogram' || l.form === 'arrow') && <Slider label={l.form === 'arrow' ? 'Head size' : 'Slant'} value={Math.round(l.skew * 100)} min={0} max={90} unit="%" onChange={v => set({ skew: v / 100 })} />}
        {line && <div className="field"><div className="lbl fx"><span>Round ends</span><Toggle label="Round ends" on={l.radius > 0} onClick={() => set({ radius: l.radius > 0 ? 0 : 1 }, true)} /></div></div>}
        {rounds && !line && <Slider label="Corner rounding" value={l.radius} min={0} max={Math.max(10, Math.round(Math.min(l.w, l.h) / 2))} unit="px" onChange={radius => set({ radius })} />}
        <Slider label="Rotation" value={l.rotation} min={-180} max={180} unit="°" onChange={rotation => set({ rotation })} />
      </div>

      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Style</span></div>
        <div className="preset-row">
          {SHAPE_PRESETS.map(p => (
            <button key={p.name} className="preset-btn" title={`${p.name} look`} onClick={() => set(p.patch, true)}>
              <FormThumb form={l.form === 'line' ? 'rect' : l.form} look={{ ...l, ...p.patch }} size={30} />
              <span>{p.name}</span>
            </button>
          ))}
        </div>
        <div className="field">
          <div className="lbl">Fill</div>
          <div className="seg">
            {PAINTS.filter(p => !line || p.id !== 'none').map(p => <button key={p.id} className={l.paint === p.id ? 'on' : ''} aria-pressed={l.paint === p.id} onClick={() => set({ paint: p.id }, true)}>{p.label}</button>)}
          </div>
        </div>
        {l.paint === 'image' && <ShapeImage l={l} />}
        {l.paint !== 'none' && l.paint !== 'image' && (
          <div className="field">
            <div className="lbl">{l.paint === 'solid' ? 'Colour' : 'Colours'}</div>
            <div className="key-color">
              <Swatch label="Colour 1" value={l.c1} onChange={c1 => set({ c1 })} />
              {l.paint !== 'solid' && <>
                <button className="btn icon-only" title="Swap colours" aria-label="Swap colours" onClick={() => set({ c1: l.c2, c2: l.c1 }, true)}>⇄</button>
                <Swatch label="Colour 2" value={l.c2} onChange={c2 => set({ c2 })} />
              </>}
            </div>
          </div>
        )}
        {l.paint === 'linear' && (
          <div className="field">
            <div className="lbl"><span>Direction</span><span className="mono">{Math.round(l.angle)}°</span></div>
            <div className="angle-row">
              <AngleDial value={l.angle} onChange={angle => set({ angle })} />
              <div className="angle-btns">
                {[0, 45, 90, 135, 180, 270].map(a => <button key={a} className={'chip-btn' + (Math.round(l.angle) === a ? ' on' : '')} onClick={() => set({ angle: a }, true)}>{a}°</button>)}
              </div>
            </div>
          </div>
        )}
        <Slider label="Opacity" value={Math.round(l.opacity * 100)} min={0} max={100} unit="%" onChange={v => set({ opacity: v / 100 })} />

        <div className="field">
          <div className="lbl fx"><span>Outline</span><Toggle label="Outline" on={l.stroke} onClick={() => set({ stroke: !l.stroke }, true)} /></div>
          {l.stroke && <>
            <div className="key-color">
              <Swatch label="Outline colour" value={l.strokeC} onChange={strokeC => set({ strokeC })} />
              <button className={'chip-btn' + (l.dash ? ' on' : '')} aria-pressed={l.dash} onClick={() => set({ dash: !l.dash }, true)}>Dashed</button>
            </div>
            <Slider label="Outline width" value={l.strokeW} min={0.5} max={40} step={0.5} unit="px" onChange={strokeW => set({ strokeW })} />
          </>}
        </div>
        {line && !l.stroke && (
          <div className="field"><div className="lbl fx"><span>Dashed</span><Toggle label="Dashed line" on={l.dash} onClick={() => set({ dash: !l.dash }, true)} /></div></div>
        )}
        <div className="field">
          <div className="lbl fx"><span>Glow</span><Toggle label="Glow" on={l.glow} onClick={() => set({ glow: !l.glow }, true)} /></div>
          {l.glow && <>
            <div className="key-color"><Swatch label="Glow colour" value={l.glowC} onChange={glowC => set({ glowC })} /></div>
            <Slider label="Glow size" value={l.glowB} min={2} max={120} unit="px" onChange={glowB => set({ glowB })} />
          </>}
        </div>
        <div className="field">
          <div className="lbl fx"><span>Drop shadow</span><Toggle label="Drop shadow" on={l.shadow} onClick={() => set({ shadow: !l.shadow }, true)} /></div>
        </div>
      </div>

      </> },
      { id: 'motion', label: 'Motion', dot: moving(l), render: () => <AnimationSection l={l} /> },
      { id: 'layout', label: 'Layout', render: () => <PositionSection l={l} /> },
    ]} />
  )
}

/** A round dial: drag around it to point the gradient. */
function AngleDial({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const pick = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    let a = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI
    if (e.shiftKey) a = Math.round(a / 15) * 15
    onChange(Math.round(((a % 360) + 360) % 360))
  }
  return (
    <div ref={ref} className="angle-dial" role="slider" aria-label="Gradient direction" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={359} tabIndex={0}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); pick(e) }}
      onPointerMove={e => { if (e.buttons) pick(e) }}
      onPointerUp={() => useStore.getState().commit()}
      onKeyDown={e => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 5 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -5 : 0
        if (d) { e.preventDefault(); onChange(clamp(((value + d) % 360 + 360) % 360, 0, 359)) }
      }}>
      <i style={{ transform: `rotate(${value}deg)` }} />
    </div>
  )
}
