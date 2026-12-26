import { useEffect, useRef, useState } from 'react'
import { useAllSlides, useStore } from '../store'
import type { ParkedSlide, TransitionKind, TransitionPreset } from '../types'
import { Icon } from './icons'
import { DIRS, KIND_INFO, LUMA_ACCEPT, PATTERNS, SHADERS, SOUND_ACCEPT, SOUND_TYPES, STINGER_ACCEPT, STINGER_TYPES, T_EASINGS, newPreset, presetLength } from '../lib/transitions'
import { drawTransition } from '../lib/transitionFx'
import { addDesignedTransition, drawThumb, pickTFile } from '../lib/slides'
import { applyKey, keyDefaults } from '../lib/chroma'
import { createFrameReader } from '../lib/background'
import { drawScene } from '../lib/render'
import { ensureFonts } from '../lib/fonts'

/** Transition presets of the project: OBS-style built-ins, effects, stingers, wipes and designed transitions. */
export function TransitionsDialog() {
  const open = useStore(s => s.transitionsOpen)
  if (!open) return null
  return <TransitionsDialogInner />
}

const KIND_ORDER: TransitionKind[] = ['cut', 'fade', 'fade-color', 'swipe', 'slide', 'zoom', 'luma', 'shader', 'stinger', 'scene']

function TransitionsDialogInner() {
  const transitions = useStore(s => s.transitions)
  const defaultTransition = useStore(s => s.defaultTransition)
  const [selId, setSelId] = useState(transitions.find(t => t.id === defaultTransition)?.id ?? transitions[0]?.id)
  const [newOpen, setNewOpen] = useState(false)
  const sel = transitions.find(t => t.id === selId) ?? transitions[0]
  const s = useStore.getState()
  const close = () => s.setTransitionsOpen(false)

  const add = (kind: TransitionKind) => {
    setNewOpen(false)
    const p = newPreset(kind, kind === 'stinger' ? { duration: 1.5, point: 0.75 } : kind === 'scene' ? { duration: 1.5, point: 0.75 } : {})
    s.setTransitions([...useStore.getState().transitions, p])
    setSelId(p.id)
  }
  const duplicate = (t: TransitionPreset) => {
    const p = { ...newPreset(t.kind), ...t, id: newPreset(t.kind).id, name: `${t.name} copy` }
    s.setTransitions([...transitions, p])
    setSelId(p.id)
  }
  const remove = (t: TransitionPreset) => {
    if (transitions.length <= 1) return
    const i = transitions.indexOf(t)
    s.setTransitions(transitions.filter(x => x !== t))
    setSelId(transitions[i + 1]?.id ?? transitions[i - 1]?.id)
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="trTitle" onPointerDown={e => { if (e.target === e.currentTarget) close() }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <div className="dialog tr-dialog">
        <div className="dialog-head tr-head">
          <div>
            <h3 id="trTitle">Transitions</h3>
            <p>How slides replace each other in OBS. Each slide has its own transitions: one when it starts, one when it ends. Slides without one use the default (★).</p>
          </div>
          <button className="btn icon ghost tr-x" onClick={close} aria-label="Close">×</button>
        </div>
        <div className="tr-body">
          <div className="tr-list">
            <div className="tr-items scroll">
              {transitions.map(t => (
                <button key={t.id} className={'tr-item' + (t.id === sel?.id ? ' on' : '')} onClick={() => setSelId(t.id)}>
                  <span className="tr-kind">{KIND_INFO[t.kind].label}</span>
                  <span className="tr-name">{t.name}</span>
                  {t.id === defaultTransition && <span className="tr-star" title="Default transition">★</span>}
                </button>
              ))}
            </div>
            <div className="menu-wrap">
              <button className="btn tall tr-new" onClick={() => setNewOpen(o => !o)}><Icon.plus />New transition</button>
              {newOpen && (
                <div className="menu up tr-newmenu" role="menu">
                  {KIND_ORDER.map(k => <button key={k} role="menuitem" onClick={() => add(k)}>{KIND_INFO[k].label}</button>)}
                  <div className="menu-sep" />
                  <button role="menuitem" onClick={() => { setNewOpen(false); void addDesignedTransition() }}><Icon.transition />Design one on the canvas…</button>
                </div>
              )}
            </div>
          </div>
          {sel && <PresetEditor key={sel.id} t={sel} isDefault={sel.id === defaultTransition} onDuplicate={() => duplicate(sel)} onDelete={transitions.length > 1 ? () => remove(sel) : undefined} />}
        </div>
      </div>
    </div>
  )
}

function Range({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <div className="field">
      <div className="lbl"><span>{label}</span><span className="mono">{fmt ? fmt(value) : value}</span></div>
      <div className="range-row"><input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={e => onChange(Number(e.target.value))} /></div>
    </div>
  )
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(o => <button key={o.id} role="radio" aria-checked={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  )
}

/** A file slot: upload / replace / remove. */
function FileSlot({ label, id, accept, types, onChange, hint }: { label: string; id: string | null; accept: string; types: string[]; onChange: (id: string | null) => void; hint: string }) {
  const f = useStore(s => (id ? s.tfiles[id] : undefined))
  return (
    <div className="field">
      <div className="lbl"><span>{label}</span></div>
      <div className="tr-file">
        <span className={'tr-fname' + (f ? '' : ' empty')}>{f ? f.name : 'None'}</span>
        <button className="btn" onClick={async () => { const nid = await pickTFile(accept, types); if (nid) onChange(nid) }}>{f ? 'Replace…' : 'Upload…'}</button>
        {f && <button className="btn icon" onClick={() => onChange(null)} aria-label={`Remove ${label}`} title="Remove"><Icon.trash /></button>}
      </div>
      <p className="help sub">{hint}</p>
    </div>
  )
}

/** duration of a stinger video, once its metadata is read */
function useMediaDuration(url: string | undefined) {
  const [d, setD] = useState<number | null>(null)
  useEffect(() => {
    if (!url) { setD(null); return }
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => setD(Number.isFinite(v.duration) ? v.duration : null)
    v.src = url
    return () => { v.removeAttribute('src'); v.load() }
  }, [url])
  return d
}

function PresetEditor({ t, isDefault, onDuplicate, onDelete }: { t: TransitionPreset; isDefault: boolean; onDuplicate: () => void; onDelete?: () => void }) {
  const s = useStore.getState()
  const set = (patch: Partial<TransitionPreset>) => s.updateTransition(t.id, patch)
  const stingerUrl = useStore(st => (t.kind === 'stinger' && t.file ? st.tfiles[t.file]?.url : undefined))
  const stingerLen = useMediaDuration(stingerUrl)
  const designed = useAllSlides().filter(x => x.role === 'transition')
  const hasDir = t.kind === 'swipe' || t.kind === 'slide' || (t.kind === 'luma' && !t.file && ['linear', 'diagonal', 'blinds'].includes(t.pattern))
  const timed = t.kind !== 'cut' && t.kind !== 'stinger'
  const sec = (v: number) => `${v.toFixed(2)} s`

  return (
    <div className="tr-edit scroll">
      <div className="field">
        <div className="lbl"><span>Name</span></div>
        <input className="in" value={t.name} maxLength={60} onChange={e => set({ name: e.target.value })} />
      </div>
      <div className="field">
        <div className="lbl"><span>Type</span></div>
        <select className="sel-in" value={t.kind} onChange={e => set({ kind: e.target.value as TransitionKind })}>
          {KIND_ORDER.map(k => <option key={k} value={k}>{KIND_INFO[k].label}</option>)}
        </select>
        <p className="help sub">{KIND_INFO[t.kind].note}</p>
      </div>

      <TransitionPreview t={t} stingerLen={stingerLen} />

      {timed && <Range label="Duration" value={t.duration} min={0.1} max={5} step={0.05} fmt={sec} onChange={duration => set({ duration, point: Math.min(t.point, duration) })} />}
      {timed && t.kind !== 'scene' && (
        <div className="field"><div className="lbl"><span>Speed curve</span></div><Seg label="Speed curve" value={t.easing} options={T_EASINGS} onChange={easing => set({ easing })} /></div>
      )}
      {t.kind === 'luma' && <>
        <div className="field">
          <div className="lbl"><span>Wipe shape</span></div>
          <select className="sel-in" value={t.pattern} disabled={!!t.file} onChange={e => set({ pattern: e.target.value as TransitionPreset['pattern'] })}>
            {PATTERNS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
        <FileSlot label="Custom wipe picture" id={t.file} accept={LUMA_ACCEPT} types={['image/']} onChange={file => set({ file })}
          hint="Optional: a greyscale picture (like OBS luma wipes). Black parts switch first, white parts last." />
        <Range label="Soft edge" value={t.softness} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={softness => set({ softness })} />
        <div className="field"><div className="lbl fx"><span>Reverse</span><button className={'toggle' + (t.invert ? ' on' : '')} role="switch" aria-checked={t.invert} aria-label="Reverse" onClick={() => set({ invert: !t.invert })} /></div></div>
      </>}
      {hasDir && <div className="field"><div className="lbl"><span>Direction</span></div><Seg label="Direction" value={t.dir} options={DIRS} onChange={dir => set({ dir })} /></div>}
      {t.kind === 'shader' && (
        <div className="field">
          <div className="lbl"><span>Effect</span></div>
          <select className="sel-in" value={t.shader} onChange={e => set({ shader: e.target.value as TransitionPreset['shader'] })}>
            {SHADERS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </div>
      )}
      {(t.kind === 'fade-color' || (t.kind === 'shader' && t.shader === 'burn')) && (
        <div className="field">
          <div className="lbl"><span>{t.kind === 'fade-color' ? 'Colour' : 'Glow colour'}</span></div>
          <label className="swatch"><input type="color" value={t.color} onChange={e => set({ color: e.target.value })} aria-label="Colour" /><span className="hex">{t.color}</span></label>
        </div>
      )}
      {t.kind === 'stinger' && <>
        <FileSlot label="Stinger video" id={t.file} accept={STINGER_ACCEPT} types={STINGER_TYPES} onChange={file => set({ file })}
          hint="WebM with transparency (VP9 alpha), or an MP4 / MOV on a green screen (turn on green screen below). Its sound plays too." />
        <Range label="Transition point" value={Math.min(t.point, stingerLen ?? 60)} min={0} max={stingerLen ?? 5} step={0.01} fmt={sec} onChange={point => set({ point })} />
        <p className="help sub">The moment the video fully covers the screen: the slides switch there.{stingerLen != null && ` Video length ${stingerLen.toFixed(2)} s.`}</p>
        <Range label="Stinger volume" value={t.volume} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={volume => set({ volume })} />
        <div className="field">
          <div className="lbl fx"><span>Remove green screen</span>
            <button className={'toggle' + (t.key ? ' on' : '')} role="switch" aria-checked={!!t.key} aria-label="Remove green screen" onClick={() => set({ key: t.key ? null : keyDefaults('#00ff00') })} />
          </div>
          {t.key && <>
            <label className="swatch" style={{ marginTop: 8 }}><input type="color" value={t.key.color} onChange={e => set({ key: { ...t.key!, ...keyDefaults(e.target.value), similarity: t.key!.similarity } })} aria-label="Screen colour" /><span className="hex">{t.key.color}</span></label>
            <Range label="Similarity" value={t.key.similarity} min={0.01} max={1} step={0.01} fmt={v => `${Math.round(v * 1000)}`} onChange={similarity => set({ key: { ...t.key!, similarity } })} />
          </>}
        </div>
      </>}
      {t.kind === 'scene' && <>
        <div className="field">
          <div className="lbl"><span>Transition slide</span></div>
          <div className="tr-file">
            <select className="sel-in" value={t.slide ?? ''} onChange={e => set({ slide: e.target.value || null })}>
              <option value="">Pick a designed transition…</option>
              {designed.map(x => <option key={x.id} value={x.id}>{x.doc.name}</option>)}
            </select>
            {t.slide && <button className="btn" onClick={() => { s.switchSlide(t.slide!); s.setTransitionsOpen(false) }}>Edit</button>}
          </div>
          <p className="help sub">Built on the canvas like any slide: give its elements entrance animations that cover the screen and "leave after" ones that clear it.</p>
        </div>
        <Range label="Transition point" value={Math.min(t.point, t.duration)} min={0} max={t.duration} step={0.01} fmt={sec} onChange={point => set({ point })} />
      </>}
      {t.kind !== 'cut' && <>
        <FileSlot label="Sound" id={t.sound} accept={SOUND_ACCEPT} types={SOUND_TYPES} onChange={sound => set({ sound })}
          hint="Optional sound effect (MP3, WAV, OGG) played with the transition. In OBS tick “Control audio via OBS” on the Browser Source to hear it in the mixer." />
        {t.sound && <Range label="Sound volume" value={t.soundVolume} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={soundVolume => set({ soundVolume })} />}
      </>}

      <SlideUsage t={t} />

      <div className="tr-actions">
        <button className="btn" disabled={isDefault} onClick={() => s.setDefaultTransition(t.id)}>{isDefault ? '★ Default' : '☆ Make default'}</button>
        <button className="btn" onClick={onDuplicate}><Icon.copy />Duplicate</button>
        {onDelete && <button className="btn danger" onClick={onDelete}><Icon.trash />Delete</button>}
      </div>
    </div>
  )
}

/**
 * Which slides use this transition, when they start (go on air) and / or when they end. It only plays
 * on takes into or out of those slides; other slides keep their own (or the default).
 */
function SlideUsage({ t }: { t: TransitionPreset }) {
  const slides = useAllSlides().filter(x => x.role === 'slide')
  const isDefault = useStore(st => st.defaultTransition === t.id)
  const set = useStore.getState().setSlideMeta
  return (
    <div className="field tr-usage">
      <div className="lbl"><span>Used by slides</span><span className="dim">{isDefault ? 'also every slide without its own (default)' : 'only these'}</span></div>
      <div className="tr-usage-list">
        {slides.map((x, i) => {
          const start = x.transIn === t.id, end = x.transOut === t.id
          return (
            <div key={x.id} className={'tr-usage-row' + (start || end ? ' on' : '')}>
              <span className="tr-usage-num">{i + 1}</span>
              <span className="tr-usage-name" title={x.doc.name}>{x.doc.name}</span>
              <button className={'chip-btn' + (start ? ' on' : '')} aria-pressed={start} title="Play when this slide goes on air"
                onClick={() => set(x.id, { transIn: start ? null : t.id })}>▶ Start</button>
              <button className={'chip-btn' + (end ? ' on' : '')} aria-pressed={end} title="Play when another slide replaces this one"
                onClick={() => set(x.id, { transOut: end ? null : t.id })}>■ End</button>
            </div>
          )
        })}
      </div>
      <p className="help sub">A take into a slide uses its <b>Start</b> transition; if it has none, the slide being left's <b>End</b> transition; otherwise the default (★). Picking one next to Take overrides it for that take only.</p>
    </div>
  )
}

/** Plays the transition between two slides of this project, with its stinger and sound. */
function TransitionPreview({ t, stingerLen }: { t: TransitionPreset; stingerLen: number | null }) {
  const slides = useAllSlides()
  const onAir = useStore(st => st.onAir)
  const slideId = useStore(st => st.slideId)
  const tfiles = useStore(st => st.tfiles)
  const air = slides.filter(x => x.role === 'slide')
  const [fromId, setFrom] = useState(() => onAir.find(id => id !== slideId) ?? air.find(x => x.id !== slideId)?.id ?? air[0]?.id)
  const [toId, setTo] = useState(() => (air.some(x => x.id === slideId) ? slideId : air[1]?.id ?? air[0]?.id))
  const ref = useRef<HTMLCanvasElement>(null)
  const [playing, setPlaying] = useState(false)
  const [prevErr, setPrevErr] = useState<string | null>(null)
  const from = air.find(x => x.id === fromId) ?? null
  const to = air.find(x => x.id === toId) ?? air[0]
  const overlay = t.kind === 'scene' && t.slide ? slides.find(x => x.id === t.slide) ?? null : null
  const stop = useRef<() => void>(() => {})
  useEffect(() => () => stop.current(), [])

  const W = 480
  const H = to ? Math.round(W * to.doc.height / to.doc.width) : 270
  const stillRef = useRef<{ from: HTMLCanvasElement; to: HTMLCanvasElement } | null>(null)
  const canvases = () => (stillRef.current ??= { from: document.createElement('canvas'), to: document.createElement('canvas') })

  // a still of the first slide when idle
  useEffect(() => {
    if (playing || !ref.current || !to) return
    const c = ref.current
    const still = canvases()
    still.to.width = W
    void drawThumb(still.to, to).then(() => { const ctx = c.getContext('2d'); if (ctx) { ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(still.to, 0, 0, W, H) } })
  }, [to, playing, H])

  const play = async () => {
    const c = ref.current
    if (!c || !to) return
    stop.current()
    const still = canvases()
    still.from.width = W
    still.to.width = W
    if (from) await drawThumb(still.from, from)
    await drawThumb(still.to, to)
    const ctx = c.getContext('2d')!
    const stingerEl = t.kind === 'stinger' && t.file && tfiles[t.file] ? Object.assign(document.createElement('video'), { src: tfiles[t.file].url, playsInline: true, preload: 'auto' }) : null
    const lumaEl = t.kind === 'luma' && t.file && tfiles[t.file] ? Object.assign(new Image(), { src: tfiles[t.file].url }) : null
    const soundEl = t.kind !== 'cut' && t.sound && tfiles[t.sound] ? new Audio(tfiles[t.sound].url) : null
    if (lumaEl) await lumaEl.decode().catch(() => {})
    if (stingerEl) await new Promise<void>(r => { stingerEl.onloadeddata = () => r(); stingerEl.onerror = () => r(); setTimeout(r, 4000) })
    // say so instead of quietly showing nothing
    setPrevErr(stingerEl && (stingerEl.readyState < 2 || !stingerEl.videoWidth)
      ? 'This stinger video can\'t be played here (no picture). Upload it again as WebM (VP9) or MP4 (H.264).'
      : t.kind === 'stinger' && !stingerEl ? 'Upload a stinger video first.' : null)
    const ov = overlay ? await prepOverlay(overlay) : null
    const length = presetLength(t, stingerEl && Number.isFinite(stingerEl.duration) ? stingerEl.duration : stingerLen ?? undefined)
    if (stingerEl) { stingerEl.volume = t.volume; void stingerEl.play().catch(() => {}) }
    if (soundEl) { soundEl.volume = t.soundVolume; void soundEl.play().catch(() => {}) }
    setPlaying(true)
    const start = performance.now()
    let raf = 0
    let alive = true
    const frame = () => {
      if (!alive) return
      const time = (performance.now() - start) / 1000
      drawTransition(ctx, { W, H, from: from ? still.from : null, to: still.to, time, length, preset: t, luma: lumaEl })
      if (stingerEl && stingerEl.readyState >= 2) ctx.drawImage(t.key ? applyKey(stingerEl, t.key, W, H) : stingerEl, 0, 0, W, H)
      else if (ov) ov.draw(ctx, time, W, H)
      if (time < length + 0.3) raf = requestAnimationFrame(frame)
      else finish()
    }
    const finish = () => {
      alive = false
      cancelAnimationFrame(raf)
      stingerEl?.pause()
      soundEl?.pause()
      ov?.dispose()
      setPlaying(false)
    }
    stop.current = finish
    frame()
  }

  return (
    <div className="tr-preview">
      <canvas ref={ref} width={W} height={H} className="tr-canvas checker" />
      {prevErr && <p className="help sub live-err" role="alert">{prevErr}</p>}
      <div className="tr-prev-row">
        <select className="sel-in" value={fromId ?? ''} onChange={e => setFrom(e.target.value)} aria-label="From slide">
          {air.map(x => <option key={x.id} value={x.id}>{x.doc.name}</option>)}
        </select>
        <span className="dim">→</span>
        <select className="sel-in" value={toId ?? ''} onChange={e => setTo(e.target.value)} aria-label="To slide">
          {air.map(x => <option key={x.id} value={x.id}>{x.doc.name}</option>)}
        </select>
        <button className="btn primary" onClick={() => (playing ? stop.current() : void play())}>{playing ? <Icon.pause /> : <Icon.play />}Preview</button>
      </div>
    </div>
  )
}

/** A designed transition slide drawn at its own time for the preview. */
async function prepOverlay(slide: ParkedSlide) {
  const { doc, bg } = slide
  await ensureFonts(doc.layers)
  const reader = bg && bg.kind === 'anim' ? createFrameReader(bg) : null
  const c = document.createElement('canvas')
  c.width = doc.width
  c.height = doc.height
  const cctx = c.getContext('2d')!
  let frame: CanvasImageSource | null = bg?.kind === 'image' ? bg.img : bg?.kind === 'video' ? bg.video : reader ? await reader.get(0).catch(() => null) : null
  if (bg?.kind === 'video') { bg.video.currentTime = 0; void bg.video.play().catch(() => {}) }
  return {
    draw(ctx: CanvasRenderingContext2D, t: number, W: number, H: number) {
      if (reader) void reader.get(t).then(f => { frame = f }).catch(() => {})
      drawScene(cctx, doc, frame, useStore.getState().assets, { t })
      ctx.drawImage(c, 0, 0, W, H)
    },
    dispose() { reader?.dispose(); if (bg?.kind === 'video') bg.video.pause() },
  }
}
