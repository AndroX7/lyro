import { useContext, useEffect, useState } from 'react'
import { InPopup } from './inPopup'
import { useStore, selectedGroup, selectedLayer, useAllSlides } from '../store'
import type { Align, AnimType, BracketLayer, BracketStyle, ChromaKey, ImageFx, TextFx, FrameLayer, LayerAnim, FrameShape, ImageLayer, Layer, LayerPatch, SlotLook, TextLayer, Marquee } from '../types'
import { Icon } from './icons'
import { ChatInspector } from './ChatInspector'
import { SoundSection, WeatherSection } from './WeatherPanel'
import { ElimFxSection } from './ElimFxPanel'
import { GenFxSection } from './GenFxPanel'
import { isFixed } from '../lib/genFx'
import { TableInspector } from './TableInspector'
import { ShapeInspector, Slider } from './ShapeInspector'
import { ItemsInspector } from './ItemsInspector'
import { CarouselSection } from './CarouselSection'
import { isCarousel } from '../lib/carousel'
import { addCarouselItems, followBox, ridersOf } from '../lib/carouselActions'
import { BUILTIN_FONTS, WEIGHT_NAMES, isFontAvailable, weightsFor } from '../lib/fonts'
import { realBoldWeight } from '../lib/fontList'
import { boundsOf, isAuto, layerX, layerY } from '../lib/geometry'
import { FRAME_SHAPES, DEFAULT_MARQUEE } from '../lib/layers'
import { pickScreenMedia } from '../lib/actions'
import { FITS, centerQuad, detectScreens, newScreen, MAX_SCREENS } from '../lib/screens'
import { pickAndAddFont, pickAndFillFrame, pickAndImportBackground, replaceLayerImage, replayGroup, resetImageSize, toggleMarked } from '../lib/actions'
import { saveTemplate } from '../lib/templates'
import { addBackgroundToGroup, mergeSelected } from '../lib/merge'
import { isBaseLayer, isBgLayer } from '../lib/layers'
import { EyeButton } from './LeftPanel'
import { InspectorTabs, type InspectorTab } from './InspectorTabs'
import { BracketDesignPicker } from './BracketDesigns'
import { TextLookEditor } from './TableDesign'
import { moving } from '../lib/inspectorTab'
import { DEFAULT_KEY, guessKeyColor, keyDefaults } from '../lib/chroma'
import { assetLabel } from '../lib/media'
import { DEFAULT_COUNT, HOOK_MAX, addPlayerName, countOf, counterIcon, counterName, counterText, eliminateNow, isHook, resetCounter, setCounterStart, setPlayerName, stepCounter, toRoman } from '../lib/generator'
import { TEXT_FX, fxInfo, fxNeedsGlow } from '../lib/textfx'
import { IMAGE_FX, imageFxInfo, imageFxNeedsGlow } from '../lib/imagefx'
import type { Background } from '../lib/background'
import { AFTERS, ANIM_TYPES, EASINGS, defaultAnim, groupHasAnimation, groupPeriod } from '../lib/anim'
import { DEFAULT_STYLE, bracketSize, championOf, matchCount, matchInfo, resolve, roundTitle, type Match } from '../lib/bracket'
import { clearResults, joinBracket, parsePlayers, pickEventLogo, pickTeamLogo, pickTravelImage, sendHalfToSlide, splitBracket, pickWinner, removeTeamLogo, renamedLogos, setBracketLayout, setMatchInfo, setMatchResult, shufflePlayers, updateBracket } from '../lib/bracketActions'
import { bracketHeightFor, bracketLoopLength, defaultNameLook, pathFxOk } from '../lib/bracketDraw'
import { SLOT_LOOK } from '../lib/layers'
import { TRAVEL } from '../lib/bracketAnim'

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return <button className={'toggle' + (on ? ' on' : '')} onClick={onClick} role="switch" aria-checked={on} aria-label={label} />
}

export function Swatch({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="swatch">
      <input type="color" value={value} aria-label={label} onChange={e => onChange(e.target.value)} onBlur={() => useStore.getState().commit()} />
      <span className="hex">{value}</span>
    </label>
  )
}

export function NumIn({ k, value, onChange, placeholder, step, min, max, label }: {
  k: string; value: number | null; onChange: (v: number | null) => void; placeholder?: string; step?: number; min?: number; max?: number; label: string
}) {
  return (
    <div className="numin">
      <span className="k">{k}</span>
      <input className="in" type="number" aria-label={label} step={step} min={min} max={max} placeholder={placeholder}
        value={value ?? ''}
        onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))}
        onBlur={() => useStore.getState().commit()} />
    </div>
  )
}

const KEY_SLIDERS: ['similarity' | 'smoothness' | 'spill', string, string][] = [
  ['similarity', 'Similarity', 'Higher removes more shades of the screen colour'],
  ['smoothness', 'Smoothness', 'Softer, more gradual edges'],
  ['spill', 'Spill reduction', 'Washes the green glow out of edges and hair'],
]

/** Toggle + settings for removing a green (or blue…) screen. `sample` returns a picture to detect the colour from. */
function ChromaControls({ value, onChange, sample, what, owner }: {
  value: ChromaKey | null
  onChange: (k: ChromaKey | null, commit: boolean) => void
  sample: () => Promise<CanvasImageSource | null>
  what: string
  /** whose screens these are ('bg' or a layer id): set where screens can be replaced */
  owner?: string
}) {
  const commit = useStore.getState().commit
  const detect = async () => {
    const src = await sample().catch(() => null)
    if (!src) return DEFAULT_KEY.color
    const color = guessKeyColor(src)
    if (typeof VideoFrame !== 'undefined' && src instanceof VideoFrame) src.close() // a decoded GIF/WebP frame
    return color
  }
  const set = (patch: Partial<ChromaKey>, now = false) => value && onChange({ ...value, ...patch }, now)
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Green screen</span>{value && <span className="pill auto">On</span>}</div>
      <div className="field">
        <div className="lbl fx"><span>Remove green screen</span>
          <Toggle label="Remove green screen" on={!!value} onClick={async () => onChange(value ? null : keyDefaults(await detect()), true)} />
        </div>
        {!value && <p className="help sub">Makes the screen colour behind the {what} transparent. Works on images, GIF, WebP and video.</p>}
      </div>
      {value && <>
        <div className="field">
          <div className="lbl">Screen colour</div>
          <div className="key-color">
            <Swatch label="Screen colour" value={value.color} onChange={color => set({ color })} />
            <button className="btn" onClick={() => set(keyDefaults('#00ff00'), true)} title="Pure green"><i className="kc" style={{ background: '#00ff00' }} />Green</button>
            <button className="btn" onClick={() => set(keyDefaults('#0000ff'), true)} title="Pure blue"><i className="kc" style={{ background: '#0000ff' }} />Blue</button>
            <button className="btn" onClick={async () => set(keyDefaults(await detect()), true)} title="Pick the colour from the edges of the picture">Detect</button>
          </div>
        </div>
        {KEY_SLIDERS.map(([k, label, hint]) => (
          <div className="field" key={k}>
            <div className="lbl" title={hint}>{label}</div>
            <div className="range-row">
              <input type="range" min={1} max={1000} value={Math.round(value[k] * 1000)} aria-label={label} title={hint}
                onChange={e => set({ [k]: Number(e.target.value) / 1000 })} onPointerUp={commit} onKeyUp={commit} />
              <input className="in" type="number" min={1} max={1000} value={Math.round(value[k] * 1000)} aria-label={`${label} value`}
                onChange={e => set({ [k]: clamp(Number(e.target.value) || 1, 1, 1000) / 1000 })} onBlur={commit} />
            </div>
          </div>
        ))}
        <div className="lbl fx" title="Keeps thin light lines, small text, logo outlines and hair that would otherwise go with the screen; their green fringe is taken out too">
          <span>Keep fine details</span>
          <Toggle label="Keep fine details" on={value.fine !== false} onClick={() => set({ fine: value.fine === false }, true)} />
        </div>
        <div className="mini-btns">
          <button className="btn" onClick={() => set(keyDefaults(value.color), true)}>Reset settings</button>
        </div>
        <p className="help sub">Green edges left? Raise Similarity a little. Parts of the subject disappearing? Lower it.</p>
      </>}
      {value && owner && <KeyScreens key={owner} value={value} set={set} sample={sample} owner={owner} />}
    </div>
  )
}

/**
 * The separate green screens of a keyed picture (found automatically, or added by hand), each with
 * its own image / GIF / video warped onto its corners. Their outlines show on the stage while this is
 * open; one screen at a time has its four corners out to drag.
 */
function KeyScreens({ value, set, sample, owner }: {
  value: ChromaKey
  set: (patch: Partial<ChromaKey>, now?: boolean) => void
  sample: () => Promise<CanvasImageSource | null>
  owner: string
}) {
  const screens = value.screens ?? []
  const active = useStore(s => (s.screenEdit?.owner === owner ? s.screenEdit.active : null))
  const assets = useStore(s => s.assets)
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<number | null>(null)
  const { setScreenEdit, showToast, commit } = useStore.getState()
  // outlines on the stage while this section is open
  useEffect(() => {
    setScreenEdit({ owner, active: null })
    return () => { if (useStore.getState().screenEdit?.owner === owner) setScreenEdit(null) }
  }, [owner, setScreenEdit])
  const patch = (i: number, p: Partial<(typeof screens)[number]>, now = true) => set({ screens: screens.map((s, j) => (j === i ? { ...s, ...p } : s)) }, now)
  const detect = async () => {
    setBusy(true)
    try {
      const src = await sample().catch(() => null)
      if (!src) return
      const quads = detectScreens(src, value)
      if (typeof VideoFrame !== 'undefined' && src instanceof VideoFrame) src.close()
      setFound(quads.length)
      if (!quads.length) return showToast('No separate green screens found. Check the screen colour and Similarity, or add a screen by hand.')
      // screens found again keep what they showed (by order: left to right)
      set({ screens: quads.map((quad, i) => (screens[i] ? { ...screens[i], quad } : newScreen(quad, i + 1))) }, true)
      setScreenEdit({ owner, active: null })
    } finally {
      setBusy(false)
    }
  }
  const choose = async (i: number) => {
    const id = await pickScreenMedia()
    if (id) patch(i, { assetId: id })
  }
  return (
    <div className="field ks">
      <div className="lbl"><span>Replace screens</span>{screens.length > 0 && <span className="dim">{screens.length} screen{screens.length > 1 ? 's' : ''}</span>}</div>
      <div className="mini-btns">
        <button className={'btn' + (screens.length ? '' : ' primary')} onClick={() => void detect()} disabled={busy}
          title="Find each separate area of the screen colour and its four corners">{busy ? 'Detecting…' : screens.length ? 'Detect again' : 'Detect screens'}</button>
        <button className="btn" disabled={screens.length >= MAX_SCREENS}
          onClick={() => { set({ screens: [...screens, newScreen(centerQuad(), screens.length + 1)] }, true); setScreenEdit({ owner, active: screens.length }) }}>
          <Icon.plus />Add by hand
        </button>
      </div>
      {!screens.length && <p className="help sub">{found === 0 ? 'Nothing found yet. ' : ''}Each green screen gets its own image, GIF or video, warped to its corners. Things standing in front of a screen stay in front.</p>}
      {screens.map((s, i) => {
        const a = s.assetId ? assets[s.assetId] : undefined
        const on = active === i
        return (
          <div key={s.id} className={'ks-card' + (on ? ' on' : '')}>
            <div className="ks-head">
              <span className="ks-num">{i + 1}</span>
              <input className="in ks-name" value={s.name} aria-label={`Screen ${i + 1} name`} maxLength={40}
                onChange={e => patch(i, { name: e.target.value }, false)} onBlur={commit} />
              <button className={'chip-btn' + (on ? ' on' : '')} aria-pressed={on} onClick={() => setScreenEdit({ owner, active: on ? null : i })}
                title="Drag this screen's four corners on the canvas">Corners</button>
              <button className="lbtn" aria-label={`Remove ${s.name}`} title="Remove this screen"
                onClick={() => { set({ screens: screens.filter((_, j) => j !== i) }, true); setScreenEdit({ owner, active: null }) }}><Icon.trash /></button>
            </div>
            <div className="ks-media">
              <button className={'ks-thumb' + (a ? '' : ' empty')} onClick={() => void choose(i)} title={a ? `${a.name} · click to replace` : 'Choose an image, GIF or video'}>
                {a ? <img src={a.url} alt="" /> : <Icon.upload />}
                {a?.media && <span className="ks-kind">{a.media.kind === 'video' ? 'VIDEO' : 'GIF'}</span>}
              </button>
              <div className="ks-side">
                <div className="ks-fname" title={a?.name}>{a ? a.name : 'Empty: stays see-through'}</div>
                <div className="mini-btns">
                  <button className="btn" onClick={() => void choose(i)}>{a ? 'Replace…' : 'Choose media…'}</button>
                  {a && <button className="btn" onClick={() => patch(i, { assetId: '' })}>Clear</button>}
                </div>
              </div>
            </div>
            {a && <>
              <div className="seg ks-fit">
                {FITS.map(f => <button key={f.id} className={s.fit === f.id ? 'on' : ''} aria-pressed={s.fit === f.id} title={f.hint} onClick={() => patch(i, { fit: f.id })}>{f.label}</button>)}
              </div>
              <div className="range-row">
                <input type="range" min={0} max={100} value={Math.round(s.opacity * 100)} aria-label={`${s.name} opacity`}
                  onChange={e => patch(i, { opacity: Number(e.target.value) / 100 }, false)} onPointerUp={commit} onKeyUp={commit} />
                <span className="mono ks-op">{Math.round(s.opacity * 100)}%</span>
              </div>
            </>}
          </div>
        )
      })}
      {screens.length > 0 && <p className="help sub">Click <b>Corners</b> and drag the four dots on the canvas to fine-tune a screen. Hidden corners (behind a chair…) are estimated from the visible edges.</p>}
    </div>
  )
}

/** A still picture of the background to detect the screen colour from. */
async function bgSample(bg: Background): Promise<CanvasImageSource | null> {
  if (bg.kind === 'image') return bg.img
  if (bg.kind === 'video') return bg.video
  return (await bg.decoder.decode({ frameIndex: 0 })).image
}

function BackgroundKey() {
  const bg = useStore(s => s.bg)
  const bgKey = useStore(s => s.doc.bgKey)
  // turned into a layer: it is keyed there (the layer's own green screen settings)
  const asLayer = useStore(s => s.doc.layers.some(isBaseLayer))
  if (!bg || bg.name.startsWith('transparent-')) return null
  if (asLayer) return <p className="help sub">The background is a layer now (grouped or merged): select it in Layers to remove a green screen or change it.</p>
  const onChange = (k: ChromaKey | null, now: boolean) => {
    useStore.setState(s => ({ doc: { ...s.doc, bgKey: k } }))
    if (now) useStore.getState().commit()
  }
  return <ChromaControls value={bgKey} onChange={onChange} sample={() => bgSample(bg)} what="overlay" owner="bg" />
}

function LayerKey({ l }: { l: ImageLayer | FrameLayer }) {
  const asset = useStore(s => s.assets[l.assetId])
  const bg = useStore(s => s.bg)
  const { setLayer, commit } = useStore.getState()
  // the overlay's layer: keyed like the overlay was
  if (isBgLayer(l)) return bg ? <ChromaControls value={l.key} what="overlay" sample={() => bgSample(bg)} owner={l.id}
    onChange={(key, now) => { setLayer(l.id, { key }); if (now) commit() }} /> : null
  if (!asset) return null
  return <ChromaControls value={l.key} what={assetLabel(asset).toLowerCase()} sample={async () => asset.img} owner={l.kind === 'image' ? l.id : undefined}
    onChange={(key, now) => { setLayer(l.id, { key }); if (now) commit() }} />
}

const round2 = (v: number) => Math.round(v * 100) / 100

function SecondsIn({ label, value, onChange, min = 0, max = 60, step = 0.1 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  return <NumIn k="s" label={label} step={step} min={min} max={max} value={value} onChange={v => onChange(round2(clamp(v ?? min, min, max)))} />
}

/** PowerPoint-style entrance animation of one layer. */
export function AnimationSection({ l }: { l: Layer }) {
  const { setLayer, commit } = useStore.getState()
  // inside a group/template, previewing replays that group so its elements play together
  const setAnimPreview = (on: boolean) => { if (!on) return; if (l.group) replayGroup(l.group); else useStore.getState().setAnimPreview(true) }
  const a = l.anim
  const set = (patch: Partial<LayerAnim> | null, now = false) => {
    setLayer(l.id, { anim: patch === null ? null : { ...(a ?? defaultAnim()), ...patch } })
    if (now) commit()
  }
  const setType = (v: string) => {
    if (v === '') return set(null, true)
    const next = defaultAnim(v as AnimType)
    // keep timing the user already set, take the new type's natural easing
    set(a ? { ...a, type: next.type, easing: next.easing } : next, true)
    setAnimPreview(true)
  }
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Animation</span>{a && <span className="pill auto">{ANIM_TYPES.find(x => x.type === a.type)?.label}</span>}</div>
      <div className="field">
        <select className="sel-in" value={a?.type ?? ''} aria-label="Animation" onChange={e => setType(e.target.value)}>
          <option value="">None</option>
          {ANIM_TYPES.map(x => <option key={x.type} value={x.type}>{x.label}{x.type === 'typewriter' && l.kind !== 'text' ? ' (wipes images)' : ''}</option>)}
        </select>
      </div>
      {!a && <p className="help sub">Plays when the overlay starts: in the preview, in GIF/MP4 exports and when OBS loads the live link.</p>}
      {a && <>
        <div className="field grid2">
          <div><div className="lbl">Duration</div><SecondsIn label="Duration" min={0.05} max={30} value={a.duration} onChange={duration => set({ duration })} /></div>
          <div><div className="lbl">Delay</div><SecondsIn label="Delay" max={120} value={a.delay} onChange={delay => set({ delay })} /></div>
        </div>
        <div className="field">
          <div className="lbl">Speed curve</div>
          <select className="sel-in" value={a.easing} aria-label="Speed curve" disabled={a.type === 'bounce' || a.type === 'typewriter'}
            onChange={e => set({ easing: e.target.value as LayerAnim['easing'] }, true)}>
            {EASINGS.map(x => <option key={x.easing} value={x.easing}>{x.label}</option>)}
          </select>
        </div>
        <div className="field">
          <div className="lbl">Afterwards</div>
          <div className="seg">
            {AFTERS.map(x => <button key={x.after} className={a.after === x.after ? 'on' : ''} onClick={() => set({ after: x.after }, true)} aria-pressed={a.after === x.after}>{x.label}</button>)}
          </div>
        </div>
        {a.after !== 'stay' && (
          <div className="field">
            <div className="lbl">{a.after === 'loop' ? 'Visible for, then repeats' : 'Visible for, then leaves'}</div>
            <SecondsIn label="Visible for" max={600} value={a.hold} onChange={hold => set({ hold })} />
          </div>
        )}
        <div className="mini-btns">
          <button className="btn" onClick={() => setAnimPreview(true)}><Icon.play />Preview</button>
          <button className="btn" onClick={() => set(null, true)}>Remove</button>
        </div>
      </>}
    </div>
  )
}

/** Animation of a group / template as one block, and looping it like a GIF. */
function GroupAnimation({ group }: { group: string }) {
  const fx = useStore(s => s.doc.groupFx[group]) ?? { anim: null, loop: null }
  const period = useStore(s => groupPeriod(s.doc, group))
  const animated = useStore(s => groupHasAnimation(s.doc, group))
  const replaying = useStore(s => group in s.groupReplay)
  const { setGroupFx, commit, setGroupReplay } = useStore.getState()
  const setAnimPreview = (on: boolean) => { if (on) replayGroup(group) }
  const a = fx.anim
  const put = (next: typeof fx, now = false) => { setGroupFx(group, next); if (now) commit() }
  const setAnim = (patch: Partial<LayerAnim>, now = false) => a && put({ ...fx, anim: { ...a, ...patch } }, now)
  return (
    <>
      <div className="sec replay-sec">
        <button className={'btn tall' + (replaying ? ' primary' : '')} disabled={!animated}
          onClick={() => (replaying ? setGroupReplay(group, false) : replayGroup(group))}
          title="Restart this template's animations: all elements start together, each with its own delay and duration">
          {replaying ? <><Icon.pause />Stop</> : <><Icon.reset />Replay template animation</>}
        </button>
        <p className="help sub">{animated
          ? 'Every element starts together from 0, each with the delay and duration set on it. Also replays in OBS when live.'
          : 'Add an animation to the template or its elements first.'}</p>
      </div>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Template animation</span>{a && <span className="pill auto">{ANIM_TYPES.find(x => x.type === a.type)?.label}</span>}</div>
        <div className="field">
          <select className="sel-in" value={a?.type ?? ''} aria-label="Template animation" onChange={e => {
            const v = e.target.value
            if (!v) return put({ ...fx, anim: null }, true)
            const next = defaultAnim(v as AnimType)
            put({ ...fx, anim: a ? { ...a, type: next.type, easing: next.easing } : next }, true)
            setAnimPreview(true)
          }}>
            <option value="">None</option>
            {ANIM_TYPES.map(x => <option key={x.type} value={x.type}>{x.type === 'typewriter' ? 'Typewriter (wipe)' : x.label}</option>)}
          </select>
        </div>
        {!a && <p className="help sub">Moves the whole template as one block. Its elements keep their own animations on top.</p>}
        {a && <>
          <div className="field grid2">
            <div><div className="lbl">Duration</div><SecondsIn label="Template duration" min={0.05} max={30} value={a.duration} onChange={duration => setAnim({ duration })} /></div>
            <div><div className="lbl">Delay</div><SecondsIn label="Template delay" max={120} value={a.delay} onChange={delay => setAnim({ delay })} /></div>
          </div>
          <div className="field">
            <div className="lbl">Speed curve</div>
            <select className="sel-in" value={a.easing} aria-label="Template speed curve" disabled={a.type === 'bounce' || a.type === 'typewriter'}
              onChange={e => setAnim({ easing: e.target.value as LayerAnim['easing'] }, true)}>
              {EASINGS.map(x => <option key={x.easing} value={x.easing}>{x.label}</option>)}
            </select>
          </div>
          <div className="field">
            <div className="lbl">Afterwards</div>
            <div className="seg">
              {AFTERS.filter(x => x.after !== 'loop').map(x => <button key={x.after} className={a.after === x.after ? 'on' : ''} onClick={() => setAnim({ after: x.after }, true)} aria-pressed={a.after === x.after}>{x.label}</button>)}
            </div>
          </div>
          {a.after === 'exit' && (
            <div className="field"><div className="lbl">Visible for, then leaves</div><SecondsIn label="Template visible for" max={600} value={a.hold} onChange={hold => setAnim({ hold })} /></div>
          )}
        </>}
      </div>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Loop</span>{period && <span className="rmeta">every {Math.round(period * 100) / 100}s</span>}</div>
        <div className="field">
          <div className="lbl fx"><span>Repeat like a GIF</span>
            <Toggle label="Repeat like a GIF" on={fx.loop != null} onClick={() => { put({ ...fx, loop: fx.loop != null ? null : 1 }, true); if (fx.loop == null) setAnimPreview(true) }} />
          </div>
          {fx.loop != null && (
            <div className="field"><div className="lbl">Pause before repeating</div><SecondsIn label="Pause before repeating" max={600} value={fx.loop} onChange={loop => put({ ...fx, loop })} /></div>
          )}
          <p className="help sub">{fx.loop != null
            ? period ? `The template and every animation inside it start over together every ${Math.round(period * 100) / 100}s, so they never drift apart. Exports are exactly one cycle long.` : 'Add an animation to the template or its elements to have something to repeat.'
            : 'Replays the template and all animations inside it together, over and over.'}</p>
        </div>

      </div>
    </>
  )
}

/** One animation for several layers at once, started one after another. */
function BulkAnimation({ layers, title, group }: { layers: Layer[]; title: string; group?: string | null }) {
  const doc = useStore(s => s.doc)
  const { putLayers, commit } = useStore.getState()
  const setAnimPreview = (on: boolean) => { if (!on) return; if (group) replayGroup(group); else useStore.getState().setAnimPreview(true) }
  const first = layers.find(l => l.anim)?.anim
  const [type, setType] = useState<AnimType>(first?.type ?? 'fade')
  const [duration, setDuration] = useState(first?.duration ?? 0.6)
  const [stagger, setStagger] = useState(0.15)
  const apply = () => {
    // reading order: top to bottom, then left to right
    const order = [...layers].sort((p, q) => layerY(p, doc.height) - layerY(q, doc.height) || layerX(p, doc.width) - layerX(q, doc.width))
    putLayers(order.map((l, i) => ({ ...l, anim: { ...defaultAnim(type), ...(l.anim ? { after: l.anim.after, hold: l.anim.hold } : {}), duration, delay: round2(i * stagger) } })))
    commit()
    setAnimPreview(true)
  }
  const animatedCount = layers.filter(l => l.anim).length
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">{title}</span>{animatedCount > 0 && <span className="rmeta">{animatedCount} of {layers.length} animated</span>}</div>
      <div className="field">
        <select className="sel-in" value={type} aria-label="Animation for all" onChange={e => setType(e.target.value as AnimType)}>
          {ANIM_TYPES.map(x => <option key={x.type} value={x.type}>{x.label}</option>)}
        </select>
      </div>
      <div className="field grid2">
        <div><div className="lbl">Duration</div><SecondsIn label="Duration for all" min={0.05} max={30} value={duration} onChange={setDuration} /></div>
        <div><div className="lbl">One after another</div><SecondsIn label="Stagger" max={10} step={0.05} value={stagger} onChange={setStagger} /></div>
      </div>
      <div className="mini-btns">
        <button className="btn primary" onClick={apply}>Apply to {layers.length} layers</button>
        {animatedCount > 0 && <button className="btn" onClick={() => setAnimPreview(true)}><Icon.play />Preview</button>}
        {animatedCount > 0 && <button className="btn" onClick={() => { putLayers(layers.map(l => ({ ...l, anim: null }))); commit() }}>Remove</button>}
      </div>
      <p className="help sub">Each layer starts {stagger}s after the previous one, top to bottom. Pick a single layer to fine-tune it (double-click inside a group).</p>
    </div>
  )
}

function CanvasInfo() {
  const doc = useStore(s => s.doc)
  const bg = useStore(s => s.bg)
  const weather = useStore(s => !!s.doc.weather)
  const sound = useStore(s => !!s.doc.weather?.fireworks.on && s.doc.weather.fireworks.sound)
  return (
    <InspectorTabs kind="canvas" head={<div className="insp-head"><span className="title">Canvas</span><span className="rmeta">Nothing selected</span></div>} tabs={[
      { id: 'scene', label: 'Scene', dot: !!weather, render: () => <>
      <div className="no-sel">
        <div className="kv"><span>Size</span><span className="mono">{bg ? `${doc.width} × ${doc.height}` : 'None'}</span></div>
        <div className="kv"><span>Layers</span><span className="mono">{doc.layers.length}</span></div>
        <div className="kv"><span>Background</span><span className="ellipsis">{bg ? (bg.name.startsWith('transparent-') ? 'Transparent (blank)' : bg.name) : 'None'}</span></div>
      </div>
      <BackgroundKey />
      <WeatherSection />
      <ElimFxSection />
      </> },
      { id: 'sound', label: 'Sound', dot: sound, render: () => <SoundSection /> },
      { id: 'help', label: 'Tips & keys', render: () => (
      <div className="no-sel">
        <div className="tip"><Icon.text /><div><b>No coordinates needed.</b> Pick the Text tool (<kbd>T</kbd>) and drag a box over the spot on your overlay. The box height sets the font size.</div></div>
        <div className="tip"><Icon.image /><div><b>Decorate the frame.</b> Drop a logo, sticker, GIF or video onto the canvas (or use <b>Add media</b>, or paste with <kbd>Ctrl V</kbd>). It becomes a layer you can drag and resize, with green-screen removal if you need it.</div></div>
        <div className="tip"><Icon.frame /><div><b>Templates.</b> Add a <b>Frame</b> and drop a photo on it: it fits the shape by itself. Select a few layers (<kbd>Shift</kbd> click), group them with <kbd>Ctrl G</kbd> and save the group as a template.</div></div>
        <div className="shortcuts">
          <div className="eyebrow">Shortcuts</div>
          <div>Select / move <kbd>V</kbd></div>
          <div>Draw text box <kbd>T</kbd></div>
          <div>Edit text in place <kbd>Enter</kbd></div>
          <div>Nudge 1px / 10px <kbd>Arrows / Shift</kbd></div>
          <div>Duplicate <kbd>Ctrl D</kbd></div>
          <div>Select several <kbd>Shift click</kbd></div>
          <div>Select all <kbd>Ctrl A</kbd></div>
          <div>Group / ungroup <kbd>Ctrl G / Ctrl Shift G</kbd></div>
          <div>Hide / show <kbd>Ctrl Shift H</kbd></div>
          <div>Delete <kbd>Del</kbd></div>
          <div>Save project <kbd>Ctrl S</kbd></div>
          <div>View result <kbd>Ctrl E</kbd></div>
        </div>
      </div>
      ) },
    ]} />
  )
}

/** Shown on a layer that belongs to a group (e.g. an inserted template): jump to the parent or dissolve it. */
export function ParentBar({ group }: { group: string }) {
  const name = useStore(s => s.doc.groups[group])
  const count = useStore(s => s.doc.layers.filter(l => l.group === group).length)
  const period = useStore(s => groupPeriod(s.doc, group))
  const { select, ungroup } = useStore.getState()
  return (
    <div className="parent-bar">
      <Icon.group />
      <span title={period ? 'This layer\'s animation restarts with the template' : undefined}>In <b>{name}</b>{count > 1 ? ` · ${count} layers` : ''}{period ? ` · loops every ${Math.round(period * 100) / 100}s` : ''}</span>
      <button className="btn" onClick={() => { select(useStore.getState().doc.layers.filter(l => l.group === group).map(l => l.id)); useStore.setState({ inspectGroup: group }) }}>{count > 1 ? 'Select group' : 'Template settings'}</button>
      <button className="btn" onClick={() => ungroup(group)} title="Ctrl+Shift+G">Ungroup</button>
    </div>
  )
}

/** On a counter's icon or number: the count and its buttons (generator: −1 / +1 / reset / start; hook counter: +1 / eliminate / reset). */
function GeneratorSection({ link }: { link: string }) {
  const text = useStore(s => counterText(s.doc, link))
  const icon = useStore(s => counterIcon(s.doc, link))
  const player = useStore(s => counterName(s.doc, link))
  const { select, setLayer, commit } = useStore.getState()
  const count = text ? countOf(text) : null
  const hook = isHook(text)
  const out = hook && count === HOOK_MAX
  const both = <button className="btn tall" onClick={() => text && select([icon?.id, text.id, player?.id].filter(Boolean) as string[])}>{player ? 'Select all' : 'Select both'}</button>
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">{hook ? 'Hook counter' : 'Generator'}</span><span className="pill auto">Linked</span></div>
      {!text ? <p className="help sub">This counter's number was removed. Add a new one to get a counter again.</p> : hook ? <>
        <div className="gen-row">
          <b className={'gcount roman' + (out ? ' clawed' : '')}>{count ? toRoman(count) : '–'}</b>
          <button className="btn" disabled={!count} onClick={() => stepCounter(link, -1)} title="Undo one hook (−)">−1</button>
          <button className="btn gminus" disabled={out} onClick={() => stepCounter(link, 1)} title="Next hook (=)">+1</button>
        </div>
        <div className="gen-row">
          <button className="btn tall danger-btn" disabled={out} onClick={() => eliminateNow(link)}><Icon.skull />Eliminate now</button>
          <button className="btn tall" onClick={() => resetCounter(link)}><Icon.reset />Reset</button>
        </div>
        <div className="field">
          <div className="lbl">Player name</div>
          {player
            ? <input className="in" value={player.text} placeholder="Player name" aria-label="Player name" spellCheck={false} onChange={e => setPlayerName(link, e.target.value)} onBlur={() => commit()} />
            : <button className="btn tall" onClick={() => addPlayerName(link)}><Icon.plus />Add a player name</button>}
        </div>
        <div className="field grid2">
          <div><div className="lbl">Claw colour</div><Swatch label="Claw colour" value={text.clawC ?? '#a3000f'} onChange={clawC => setLayer(text.id, { clawC })} /></div>
          <div><div className="lbl">&nbsp;</div>{both}</div>
        </div>
        <ElimFxSection note="Played when this player reaches III (or Eliminate now). Its background is removed live: a black screen or a green screen." />
        <p className="help sub">It starts empty; each +1 adds a claw mark: white at I and II, bloody at III, when the picture gets the eliminated look; Eliminate now jumps straight there, Reset empties it again. The player name is never changed by counting or resetting. Double-click the picture on the canvas for +1. Swap the picture with Replace in the frame settings below.</p>
      </> : <>
        <div className="gen-row">
          <b className={'gcount' + (text.genFx && isFixed(text, text.genFx) ? ' fixed' : count === 0 ? ' zero' : '')}>{count ?? '–'}</b>
          <button className="btn gminus" disabled={count === 0} onClick={() => stepCounter(link, -1)} title="Count down (−)">−1</button>
          <button className="btn" onClick={() => stepCounter(link, 1)} title="Count up (=)">+1</button>
          <button className="btn" onClick={() => resetCounter(link)} title="Back to the start count"><Icon.reset />Reset</button>
        </div>
        <div className="field grid2">
          <div><div className="lbl">Start from</div><NumIn k="#" label="Start count" min={0} max={999} value={text.countFrom ?? DEFAULT_COUNT} onChange={v => v != null && setCounterStart(link, v)} /></div>
          <div><div className="lbl">&nbsp;</div>{both}</div>
        </div>
        <GenFxSection link={link} text={text} />
        <p className="help sub">The icon and the number move independently but stay linked. Double-click the icon on the canvas (or press <kbd>−</kbd>) to count down. The count is the number in the text, so style or word it freely ("GEN 5").</p>
      </>}
    </div>
  )
}

export function InspectorHead({ l }: { l: Layer }) {
  const { removeLayers, duplicateLayers } = useStore.getState()
  return (
    <div className="insp-head">
      <span className="dot" style={{ background: l.dot }} />
      <span className="title">{l.name}</span>
      <EyeButton ids={[l.id]} visible={l.visible} />
      <button className={'btn icon ghost mark' + (l.dead ? ' on' : '')} onClick={() => toggleMarked([l.id])} title={l.dead ? 'Clear the eliminated mark (K)' : 'Mark as eliminated: greyed out with a skull (K)'} aria-label={l.dead ? 'Unmark' : 'Mark as eliminated'} aria-pressed={!!l.dead}><Icon.skull /></button>
      <button className="btn icon ghost" onClick={() => saveTemplate([l.id])} title="Save as template" aria-label="Save as template"><Icon.template /></button>
      <button className="btn icon ghost" onClick={() => duplicateLayers([l.id])} title="Duplicate (Ctrl+D)" aria-label="Duplicate"><Icon.copy /></button>
      <button className="btn icon ghost danger" onClick={() => removeLayers([l.id])} title="Delete (Del)" aria-label="Delete"><Icon.trash /></button>
    </div>
  )
}

/**
 * A layer's inspector in tabs. A generator / hook counter part gets its Counter tab first, and a layer
 * marked eliminated shows its eliminated effect on top of the first tab, where it is seen right away.
 */
export function LayerTabs({ l, tabs }: { l: Layer; tabs: (InspectorTab | false | null | undefined)[] }) {
  const inPopup = useContext(InPopup)
  const list = tabs.filter((t): t is InspectorTab => !!t)
  const first = l.dead && !l.link ? { ...list[0], render: () => <><ElimFxSection />{list[0].render()}</> } : list[0]
  const counter: InspectorTab | null = l.link ? { id: 'counter', label: 'Counter', render: () => <GeneratorSection link={l.link!} /> } : null
  return <InspectorTabs kind={l.link ? 'counter' : l.kind} head={<InspectorHead l={l} />} bar={l.group && !inPopup ? <ParentBar group={l.group} /> : null}
    tabs={[counter, first, ...list.slice(1)]} />
}

const usePatch = (id: string) => {
  const { setLayer, commit } = useStore.getState()
  return {
    set: (patch: LayerPatch) => setLayer(id, patch),
    setNow: (patch: LayerPatch) => { setLayer(id, patch); commit() },
  }
}

export function PositionSection({ l, children }: { l: Layer; children?: React.ReactNode }) {
  const W = useStore(s => s.doc.width), H = useStore(s => s.doc.height)
  const { set, setNow } = usePatch(l.id)
  const what = l.kind === 'text' ? 'text' : l.kind
  return (
    <div className="sec">
      <div className="sec-h">
        <span className="eyebrow">Position</span>
        {isAuto(l) ? <span className="pill auto">Auto</span> : <span className="pill manual">Placed</span>}
      </div>
      <div className="field grid2">
        <div><div className="lbl">X</div><NumIn k="X" label="X" value={l.x} placeholder={`auto ${layerX(l, W)}`} onChange={v => set({ x: v == null ? null : Math.round(v) })} /></div>
        <div><div className="lbl">Y</div><NumIn k="Y" label="Y" value={l.y} placeholder={`auto ${layerY(l, H)}`} onChange={v => set({ y: v == null ? null : Math.round(v) })} /></div>
      </div>
      {children}
      <div className="mini-btns">
        <button className="btn" onClick={() => setNow({ x: null })} title="Clear X: centre horizontally">Centre H</button>
        <button className="btn" onClick={() => setNow({ y: null })} title="Clear Y: centre vertically">Centre V</button>
        <button className={'btn' + (l.locked ? ' primary' : '')} onClick={() => setNow({ locked: !l.locked })}>{l.locked ? <><Icon.lock />Locked</> : <><Icon.unlock />Lock</>}</button>
      </div>
      <p className="help sub">Drag the {what} on the canvas and these fill in. Leave X or Y empty to keep it centred on that axis.</p>
    </div>
  )
}

/** Turning a picture / frame around its centre: a slider, the exact angle, quarter turns and a reset. */
function RotationSection({ l }: { l: ImageLayer | FrameLayer }) {
  const { set, setNow } = usePatch(l.id)
  const commit = useStore.getState().commit
  const deg = l.rotation ?? 0
  const norm = (v: number) => { const d = ((v + 180) % 360 + 360) % 360 - 180; return d === -180 ? 180 : Math.round(d * 10) / 10 }
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Rotation</span>{deg !== 0 && <button className="linkbtn" onClick={() => setNow({ rotation: 0 })}>Reset</button>}</div>
      <div className="field">
        <div className="range-row">
          <input type="range" min={-180} max={180} step={1} value={deg} aria-label="Rotation" onChange={e => set({ rotation: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} />
          <input className="in" type="number" min={-360} max={360} step={1} value={deg} aria-label="Rotation degrees" onChange={e => set({ rotation: norm(Number(e.target.value) || 0) })} onBlur={commit} />
        </div>
        <div className="rot-btns">
          <button className="btn" title="Turn 90° left" onClick={() => setNow({ rotation: norm(deg - 90) })}>⟲ 90°</button>
          <button className="btn" title="Turn 90° right" onClick={() => setNow({ rotation: norm(deg + 90) })}>⟳ 90°</button>
          <button className="btn" title="Turn it upside down" onClick={() => setNow({ rotation: norm(deg + 180) })}>180°</button>
        </div>
        <p className="help sub">Or drag the round handle above it on the canvas (hold Shift for 15° steps).</p>
      </div>
    </div>
  )
}

/** Glow, outline and looping effect of a picture / frame: they follow its shape, transparent parts included. */
function ImageLookSection({ l }: { l: ImageLayer | FrameLayer }) {
  const { set, setNow } = usePatch(l.id)
  return <div className="sec">
    <div className="sec-h"><span className="eyebrow">Glow &amp; outline</span>{l.ifx && l.ifx !== 'none' && <span className="pill auto">Loops</span>}</div>
    <ImageLookEditor look={l} onChange={(p, now) => (now ? setNow(p) : set(p))} />
  </div>
}

/** A picture's glow, outline and looping effect: a picture layer's, a frame's, a Player's Item slot's. */
export function ImageLookEditor({ look: l, onChange, only, note = 'Follows the picture\'s own shape: a transparent PNG glows around its outline, not its box.' }: {
  look: SlotLook; onChange: (p: Partial<SlotLook>, now?: boolean) => void
  /** the effects offered (all when not given) */
  only?: (fx: ImageFx) => boolean
  note?: string
}) {
  const set = (p: Partial<SlotLook>) => onChange(p), setNow = (p: Partial<SlotLook>) => onChange(p, true)
  const info = imageFxInfo(l.ifx ?? 'none')
  const offered = only ? IMAGE_FX.filter(x => only(x.fx)) : IMAGE_FX
  const groups = [...new Set(offered.map(x => x.group).filter(Boolean))]
  const pick = (ifx: ImageFx) => {
    const next = imageFxInfo(ifx)
    setNow({ ifx, ...(next.color ? { ifxC: next.color } : {}), ...(imageFxNeedsGlow(ifx) && !l.glow ? { glow: true, glowB: l.glowB || 24 } : {}) })
  }
  return (
    <>
      <div className="field">
        <div className="lbl fx"><span>Glow</span><Toggle label="Image glow" on={!!l.glow} onClick={() => setNow({ glow: !l.glow })} /></div>
        {l.glow && <div className="grid2 subfx"><Swatch label="Glow colour" value={l.glowC} onChange={glowC => set({ glowC })} /><NumIn k="B" label="Glow size" min={0} max={200} value={l.glowB} onChange={v => set({ glowB: clamp(v ?? 0, 0, 200) })} /></div>}
      </div>
      <div className="field">
        <div className="lbl fx"><span>Outline</span><Toggle label="Image outline" on={!!l.stroke} onClick={() => setNow({ stroke: !l.stroke })} /></div>
        {l.stroke && <div className="grid2 subfx"><Swatch label="Outline colour" value={l.strokeC} onChange={strokeC => set({ strokeC })} /><NumIn k="W" label="Outline width" min={1} max={100} value={l.strokeW} onChange={v => set({ strokeW: clamp(v ?? 0, 0, 100) })} /></div>}
      </div>
      <div className="field">
        <div className="lbl">Effect</div>
        <select className="sel-in" value={l.ifx ?? 'none'} aria-label="Image effect" onChange={e => pick(e.target.value as ImageFx)}>
          <option value="none">None</option>
          {groups.map(g => (
            <optgroup key={g} label={g}>
              {offered.filter(x => x.group === g).map(x => <option key={x.fx} value={x.fx}>{x.label}</option>)}
            </optgroup>
          ))}
        </select>
        {l.ifx && l.ifx !== 'none' && <>
          <p className="help sub">{info.hint} Loops in the editor, in GIF / MP4 exports and in OBS.</p>
          <div className="grid2 subfx">
            <div><div className="lbl">Seconds per cycle</div><SecondsIn label="Seconds per cycle" min={0.3} max={20} value={l.ifxSpeed} onChange={ifxSpeed => set({ ifxSpeed })} /></div>
            {info.color && <div><div className="lbl">Effect colour</div><Swatch label="Effect colour" value={l.ifxC || info.color} onChange={ifxC => set({ ifxC })} /></div>}
          </div>
          {!info.noOp && <FxSlider label="Effect opacity" hint="How see-through the effect is. The picture itself keeps its own opacity." min={0} max={100}
            value={Math.round((l.ifxOp ?? 1) * 100)} onChange={v => set({ ifxOp: v / 100 })} />}
          {!info.noDen && <FxSlider label="Density" hint={info.reach && !info.spots ? 'How strong the motion is. 100% is as designed.' : 'How much of the effect: flames, drips, sparks, glints… 100% is as designed.'} min={25} max={200}
            value={Math.round((l.ifxDen ?? 1) * 100)} onChange={v => set({ ifxDen: v / 100 })} />}
        </>}
      </div>
      {note && <p className="help sub">{note}</p>}
    </>
  )
}

/** The lit path a winner takes to the next match: its colour, thickness, soft glow, and a look like a picture's. */
function WinnerPathSection({ l }: { l: BracketLayer }) {
  const auto = l.design === 'esports' ? l.style.win : l.style.accent
  const look = l.pathLook
  const on = !!look
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Winner's path</span>{look && look.ifx !== 'none' && pathFxOk(look.ifx) && <span className="pill auto">Loops</span>}</div>
      <div className="field grid2">
        <div>
          <div className="lbl" title="The lit path's colour (and the travelling name pill's)">Colour {l.pathC && <button className="linkbtn" onClick={() => updateBracket(l.id, { pathC: '' })} title="Back to the design's own colour">Auto</button>}</div>
          <Swatch label="Winner's path colour" value={l.pathC || auto} onChange={v => updateBracket(l.id, { pathC: v }, false)} />
        </div>
        <div><div className="lbl" title="Thickness of the lit path a winner takes to the next match">Thickness</div><NumIn k="W" label="Winner's path thickness" min={0.5} max={20} value={l.style.pathW} onChange={v => v != null && updateBracket(l.id, { style: { ...l.style, pathW: clamp(v, 0.5, 20) } }, false)} /></div>
      </div>
      <FxSlider label="Soft glow" hint="The faint glow drawn along the lit path (0 = none, 100% = as designed)" min={0} max={300} value={Math.round((l.pathGlow ?? 1) * 100)} onChange={v => updateBracket(l.id, { pathGlow: v / 100 }, false)} />
      <div className="field">
        <div className="lbl fx"><span title="Glow, outline and looping effects on the lit path, like a picture's">Glow, outline &amp; effects</span>
          <Toggle label="Winner's path effects" on={on} onClick={() => updateBracket(l.id, { pathLook: on ? null : { ...SLOT_LOOK, glow: true, glowC: l.pathC || auto, glowB: 14 } })} />
        </div>
        {!on && <p className="help sub">The same glow, outline and effects as pictures (fire, electric, frost, glitter…), on the path a winner lights up.</p>}
      </div>
      {look && <ImageLookEditor look={look} only={pathFxOk} note="On the lit paths only: the plain lines stay as they are."
        onChange={(p, now) => l.pathLook && updateBracket(l.id, { pathLook: { ...l.pathLook, ...p } }, !!now)} />}
    </div>
  )
}

/** How a bracket's winners travel to their next match: the name pill, or a picture dragging sparks. */
function TravelSection({ l }: { l: BracketLayer }) {
  const img = useStore(s => (l.travelImage ? s.assets[l.travelImage] : undefined))
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Winner's trip</span></div>
      <div className="field">
        <div className="seg" role="radiogroup" aria-label="Travelling winner">
          <button role="radio" aria-checked={l.travel === 'pill'} className={l.travel === 'pill' ? 'on' : ''} onClick={() => updateBracket(l.id, { travel: 'pill' })}>Name pill</button>
          <button role="radio" aria-checked={l.travel === 'image'} className={l.travel === 'image' ? 'on' : ''} onClick={() => (img ? updateBracket(l.id, { travel: 'image' }) : void pickTravelImage(l.id))}>Image</button>
        </div>
        <p className="help sub">{l.travel === 'image' ? 'The picture travels along the line to the next match, throwing sparks like metal dragged on the ground.' : 'The winner\'s logo and name travel along the line to the next match.'}</p>
      </div>
      <FxSlider label="Travel speed" hint={`How fast the winner travels to the next match: 100% = ${TRAVEL.toFixed(2)} s, 200% = twice as fast`} min={25} max={400} value={Math.round(l.travelSpeed * 100)} onChange={v => updateBracket(l.id, { travelSpeed: v / 100 }, false)} />
      {l.travel === 'image' && <>
        <div className="bk-event">
          <button className="bk-logo-thumb" onClick={() => void pickTravelImage(l.id)} title={img ? 'Replace the picture' : 'Choose a picture'} aria-label={img ? 'Replace travelling picture' : 'Choose travelling picture'}>
            {img ? <img src={img.url} alt="" /> : <Icon.plus />}
          </button>
          <div><b>Travelling picture</b><span>{img ? img.name : 'None yet: the name pill is used until you pick one.'}</span></div>
        </div>
        <FxSlider label="Picture size" hint="The travelling picture's size (100% = the design's default)" min={30} max={400} value={Math.round(l.travelSize * 100)} onChange={v => updateBracket(l.id, { travelSize: v / 100 }, false)} />
      </>}
    </div>
  )
}

/** a percent slider with a number box (effect opacity, density) */
function FxSlider({ label, hint, min, max, value, onChange }: { label: string; hint: string; min: number; max: number; value: number; onChange: (v: number) => void }) {
  const commit = useStore.getState().commit
  return (
    <div className="field subfx">
      <div className="lbl" title={hint}>{label}</div>
      <div className="range-row">
        <input type="range" min={min} max={max} value={value} aria-label={label} title={hint} onChange={e => onChange(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} />
        <input className="in" type="number" min={min} max={max} value={value} aria-label={`${label} percent`}
          onChange={e => onChange(clamp(Number(e.target.value) || min, min, max))} onBlur={commit} />
      </div>
    </div>
  )
}

function ImageInspector({ l }: { l: ImageLayer }) {
  const asset = useStore(s => s.assets[l.assetId])
  const bg = useStore(s => (isBgLayer(l) ? s.bg : null))
  const { set, setNow } = usePatch(l.id)
  const commit = useStore.getState().commit
  // a carousel's texts on its picture size with it
  const sized = (patch: Partial<ImageLayer>) => {
    const { width: W, height: H } = useStore.getState().doc
    const from = { x: layerX(l, W), y: layerY(l, H), w: l.w, h: l.h }, riders = ridersOf(l.id)
    set(patch)
    followBox(l.id, from, riders)
  }
  const setW = (w: number) => sized(l.lockAspect ? { w, h: Math.max(1, Math.round(w * l.h / l.w)) } : { w })
  const setH = (h: number) => sized(l.lockAspect ? { h, w: Math.max(1, Math.round(h * l.w / l.h)) } : { h })
  return (
    <LayerTabs l={l} tabs={[
      { id: 'media', label: 'Media', render: () => <>
      {isBgLayer(l) ? <div className="sec">
        <div className="sec-h"><span className="eyebrow">Background</span>{bg && bg.kind !== 'image' && <span className="pill auto">Loops</span>}</div>
        <div className="img-preview">
          <div className="thumb">{bg?.kind === 'image' ? <img src={bg.url} alt="" /> : <Icon.image />}</div>
          <div className="meta">
            <b>{bg?.name ?? 'No overlay'}</b>
            {bg ? `The slide's overlay as a layer · ${bg.width} × ${bg.height}${bg.kind !== 'image' ? ` · ${bg.kind === 'video' ? 'video' : 'animation'} ${bg.duration.toFixed(1)}s` : ''}` : 'Import an overlay to show it here.'}
          </div>
        </div>
        <div className="mini-btns">
          <button className="btn" onClick={() => void pickAndImportBackground()}><Icon.image />Replace overlay…</button>
          <button className="btn" onClick={() => resetImageSize(l.id)} title="Back to covering the whole canvas">Fill canvas</button>
        </div>
      </div> : isCarousel(l) ? <CarouselSection l={l} /> : <div className="sec">
        <div className="sec-h"><span className="eyebrow">{assetLabel(asset)}</span>{asset?.media && <span className="pill auto">Loops</span>}</div>
        <div className="img-preview">
          <div className="thumb">{asset ? <img src={asset.url} alt="" /> : <Icon.warn />}</div>
          <div className="meta">
            <b>{asset?.name ?? 'Missing file'}</b>
            {asset ? `${asset.img.naturalWidth} × ${asset.img.naturalHeight} original${asset.media ? ` · ${asset.media.duration.toFixed(1)}s` : ''}` : 'Pick the file again to restore it.'}
          </div>
        </div>
        <div className="mini-btns">
          <button className="btn" onClick={() => replaceLayerImage(l.id)}><Icon.image />Replace…</button>
          <button className="btn" disabled={!asset} onClick={() => resetImageSize(l.id)} title="Reset to the original pixel size">Original size</button>
        </div>
        <button className="btn car-make" onClick={() => void addCarouselItems(l.id)} title="Add more pictures or videos: they take turns in this box, with a transition of your choice"><Icon.plus />Make a carousel: add pictures…</button>
      </div>}
      <LayerKey l={l} />
      </> },
      { id: 'style', label: 'Style', render: () => <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Appearance</span></div>
        <div className="field">
          <div className="lbl">Opacity</div>
          <div className="range-row">
            <input type="range" min={0} max={100} value={Math.round(l.opacity * 100)} aria-label="Opacity" onChange={e => set({ opacity: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} />
            <input className="in" type="number" min={0} max={100} value={Math.round(l.opacity * 100)} aria-label="Opacity percent"
              onChange={e => set({ opacity: clamp(Number(e.target.value) || 0, 0, 100) / 100 })} onBlur={commit} />
          </div>
        </div>
      </div>
      <ImageLookSection l={l} />
      </> },
      { id: 'motion', label: 'Motion', dot: moving(l), render: () => <AnimationSection l={l} /> },
      { id: 'layout', label: 'Layout', render: () => <>
      <PositionSection l={l}>
        <div className="field grid2">
          <div><div className="lbl">Width</div><NumIn k="W" label="Width" min={1} value={l.w} onChange={v => v != null && v >= 1 && setW(Math.round(v))} /></div>
          <div><div className="lbl">Height</div><NumIn k="H" label="Height" min={1} value={l.h} onChange={v => v != null && v >= 1 && setH(Math.round(v))} /></div>
        </div>
        <div className="aspect-row"><span>Keep proportions</span><Toggle label="Keep proportions" on={l.lockAspect} onClick={() => setNow({ lockAspect: !l.lockAspect })} /></div>
        <p className="help sub">Hold <kbd>Shift</kbd> while resizing to do the opposite.</p>
      </PositionSection>
      <RotationSection l={l} />
      </> },
    ]} />
  )
}

const SHAPE_LABEL: Record<FrameShape, string> = { circle: 'Circle', rounded: 'Rounded', rect: 'Square', hexagon: 'Hexagon', diamond: 'Diamond' }

function FrameInspector({ l }: { l: FrameLayer }) {
  const asset = useStore(s => s.assets[l.assetId])
  const editing = useStore(s => s.editing === l.id)
  const { set, setNow } = usePatch(l.id)
  const { commit, setEditing } = useStore.getState()
  const setW = (w: number) => set(l.lockAspect ? { w, h: Math.max(1, Math.round(w * l.h / l.w)) } : { w })
  const setH = (h: number) => set(l.lockAspect ? { h, w: Math.max(1, Math.round(h * l.w / l.h)) } : { h })
  return (
    <LayerTabs l={l} tabs={[
      { id: 'frame', label: 'Frame', render: () => <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">{asset ? `${assetLabel(asset)} in frame` : 'Image in frame'}</span></div>
        <div className="img-preview">
          <div className="thumb">{asset ? <img src={asset.url} alt="" /> : <Icon.image />}</div>
          <div className="meta">
            <b>{asset?.name ?? (l.assetId ? 'Missing image' : 'Empty frame')}</b>
            {asset ? 'Fills the frame. Double-click the frame to move the picture inside.' : 'Drop an image, GIF or video on the frame, paste one, or pick a file.'}
          </div>
        </div>
        <div className="mini-btns">
          <button className="btn" onClick={() => pickAndFillFrame(l.id)}><Icon.image />{asset ? 'Replace…' : 'Choose image…'}</button>
          {asset && <button className="btn" onClick={() => setNow({ assetId: '' })} title="Empty the frame">Remove</button>}
        </div>
        {asset && <>
          <div className="field">
            <div className="lbl">Zoom</div>
            <div className="range-row">
              <input type="range" min={100} max={400} value={Math.round(l.zoom * 100)} aria-label="Zoom" onChange={e => set({ zoom: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} />
              <input className="in" type="number" min={100} max={1000} value={Math.round(l.zoom * 100)} aria-label="Zoom percent"
                onChange={e => set({ zoom: clamp(Number(e.target.value) || 100, 100, 1000) / 100 })} onBlur={commit} />
            </div>
          </div>
          <div className="mini-btns">
            <button className={'btn' + (editing ? ' primary' : '')} onClick={() => setEditing(editing ? null : l.id)}>{editing ? 'Done moving' : 'Move image'}</button>
            <button className="btn" onClick={() => setNow({ zoom: 1, panX: 0, panY: 0 })} title="Centre the image and fit it again">Reset fit</button>
          </div>
        </>}
      </div>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Shape</span></div>
        <div className="seg shapes">
          {FRAME_SHAPES.map(sh => (
            <button key={sh} className={l.shape === sh ? 'on' : ''} onClick={() => setNow(sh === 'circle' && l.shape !== 'circle' && l.lockAspect ? { shape: sh, h: l.w } : { shape: sh })} title={SHAPE_LABEL[sh]} aria-label={SHAPE_LABEL[sh]} aria-pressed={l.shape === sh}>
              <i className={'shape-ico ' + sh} />
            </button>
          ))}
        </div>
        {l.shape === 'rounded' && (
          <div className="field">
            <div className="lbl">Corner radius</div>
            <NumIn k="R" label="Corner radius" min={0} value={l.radius} onChange={v => set({ radius: clamp(Math.round(v ?? 0), 0, 100000) })} />
          </div>
        )}
        <div className="field">
          <div className="lbl fx"><span>Border</span><Toggle label="Border" on={l.border} onClick={() => setNow({ border: !l.border })} /></div>
          {l.border && <div className="grid2 subfx"><Swatch label="Border colour" value={l.borderC} onChange={borderC => set({ borderC })} /><NumIn k="W" label="Border width" min={1} max={500} value={l.borderW} onChange={v => set({ borderW: clamp(v ?? 0, 0, 500) })} /></div>}
        </div>
      </div>
      <LayerKey l={l} />
      </> },
      { id: 'style', label: 'Style', render: () => <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Appearance</span></div>
        <div className="field">
          <div className="lbl">Opacity</div>
          <div className="range-row">
            <input type="range" min={0} max={100} value={Math.round(l.opacity * 100)} aria-label="Opacity" onChange={e => set({ opacity: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} />
            <input className="in" type="number" min={0} max={100} value={Math.round(l.opacity * 100)} aria-label="Opacity percent"
              onChange={e => set({ opacity: clamp(Number(e.target.value) || 0, 0, 100) / 100 })} onBlur={commit} />
          </div>
        </div>
      </div>
      <ImageLookSection l={l} />
      </> },
      { id: 'motion', label: 'Motion', dot: moving(l), render: () => <AnimationSection l={l} /> },
      { id: 'layout', label: 'Layout', render: () => <>
      <PositionSection l={l}>
        <div className="field grid2">
          <div><div className="lbl">Width</div><NumIn k="W" label="Width" min={1} value={l.w} onChange={v => v != null && v >= 1 && setW(Math.round(v))} /></div>
          <div><div className="lbl">Height</div><NumIn k="H" label="Height" min={1} value={l.h} onChange={v => v != null && v >= 1 && setH(Math.round(v))} /></div>
        </div>
        <div className="aspect-row"><span>Keep proportions</span><Toggle label="Keep proportions" on={l.lockAspect} onClick={() => setNow({ lockAspect: !l.lockAspect })} /></div>
      </PositionSection>
      <RotationSection l={l} />
      </> },
    ]} />
  )
}

/** Several layers selected, or a whole group. */
function SelectionInspector({ ids, group }: { ids: string[]; group: string | null }) {
  const doc = useStore(s => s.doc)
  const { groupLayers, ungroup, renameGroup, duplicateLayers, removeLayers, putLayers, setLayer, commit } = useStore.getState()
  const picked = doc.layers.filter(l => ids.includes(l.id))
  // the overlay's row picked too (it becomes a layer when grouped or merged)
  const withBg = useStore(s => s.bgPicked && !!s.bg && !s.doc.layers.some(isBaseLayer))
  const b = boundsOf(picked, doc.width, doc.height)
  const locked = picked.every(l => l.locked)
  const moveTo = (x: number | null, y: number | null) => {
    const dx = x == null ? 0 : x - b.x, dy = y == null ? 0 : y - b.y
    putLayers(picked.map(l => ({ ...l, x: layerX(l, doc.width) + dx, y: layerY(l, doc.height) + dy })))
  }
  const kinds = { text: 0, image: 0, frame: 0, bracket: 0, chat: 0, table: 0, shape: 0, items: 0 }
  for (const l of picked) kinds[l.kind]++
  const summary = [...(Object.entries(kinds) as [keyof typeof kinds, number][]).filter(([, n]) => n).map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`), ...(withBg ? ['background'] : [])].join(' · ')
  const canMerge = picked.filter(l => l.visible).length + (withBg ? 1 : 0) >= 2
  return (
    <>
      <div className="insp-head">
        <span className="title">{group ? doc.groups[group] + (withBg ? ' + background' : '') : `${picked.length} layer${picked.length > 1 ? 's' : ''}${withBg ? ' + background' : ''}`}</span>
        <EyeButton ids={ids} visible={picked.some(l => l.visible)} label={group ? 'group' : 'layers'} />
        <button className={'btn icon ghost mark' + (picked.every(l => l.dead) ? ' on' : '')} onClick={() => toggleMarked(ids)} title={picked.every(l => l.dead) ? 'Clear the eliminated mark (K)' : `Mark ${group ? 'the group' : 'these layers'} as eliminated: greyed out with a skull (K)`} aria-label={picked.every(l => l.dead) ? 'Unmark' : 'Mark as eliminated'} aria-pressed={picked.every(l => l.dead)}><Icon.skull /></button>
        <button className="btn icon ghost" onClick={() => duplicateLayers(ids)} title="Duplicate (Ctrl+D)" aria-label="Duplicate"><Icon.copy /></button>
        <button className="btn icon ghost danger" onClick={() => removeLayers(ids)} title="Delete (Del)" aria-label="Delete"><Icon.trash /></button>
      </div>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">{group ? 'Group' : 'Selection'}</span><span className="rmeta">{summary}</span></div>
        {group && (
          <div className="field">
            <div className="lbl">Name</div>
            <input className="in" value={doc.groups[group]} aria-label="Group name" onChange={e => renameGroup(group, e.target.value)}
              onBlur={e => { if (!e.target.value.trim()) renameGroup(group, 'Group'); commit() }} />
          </div>
        )}
        <div className="mini-btns">
          {group && withBg
            ? <button className="btn primary" onClick={() => addBackgroundToGroup(group)} title="Ctrl+G">Add background to group</button>
            : group
            ? <><button className="btn" onClick={() => ungroup(group)} title="Ctrl+Shift+G">Ungroup</button>
              <button className="btn" onClick={() => groupLayers(ids)} title="Put this group inside a new group (Ctrl+G)">Group into new</button></>
            : <button className="btn primary" onClick={() => groupLayers(ids)} title="Ctrl+G">Group</button>}
          {canMerge && <button className="btn" onClick={() => void mergeSelected()} title="Merge into one image (Ctrl+E): still layers only, Ctrl+Z to undo">Merge</button>}
          <button className="btn" onClick={() => saveTemplate(ids)}><Icon.template />Save as template</button>
        </div>
        <p className="help sub">{group
          ? 'Click any of its layers to pick the whole group; double-click to go a level in (a group inside it, then one layer). Drag the corner to scale everything together.'
          : 'Grouped layers move, scale and get saved together. Merge turns still layers into one image.'}{withBg && ' The background becomes a layer, looking just the same.'}</p>
      </div>
      {picked.every(l => l.dead) && <ElimFxSection />}
      {group && <GroupAnimation group={group} />}
      <BulkAnimation key={ids.join()} layers={picked} group={group} title={group ? 'Element animations' : 'Animation'} />
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Position</span><span className="rmeta">{Math.round(b.w)} × {Math.round(b.h)}</span></div>
        <div className="field grid2">
          <div><div className="lbl">X</div><NumIn k="X" label="X" value={Math.round(b.x)} onChange={v => v != null && moveTo(Math.round(v), null)} /></div>
          <div><div className="lbl">Y</div><NumIn k="Y" label="Y" value={Math.round(b.y)} onChange={v => v != null && moveTo(null, Math.round(v))} /></div>
        </div>
        <div className="mini-btns">
          <button className="btn" onClick={() => { moveTo(Math.round((doc.width - b.w) / 2), null); commit() }}>Centre H</button>
          <button className="btn" onClick={() => { moveTo(null, Math.round((doc.height - b.h) / 2)); commit() }}>Centre V</button>
          <button className={'btn' + (locked ? ' primary' : '')} onClick={() => { for (const l of picked) setLayer(l.id, { locked: !locked }); commit() }}>{locked ? <><Icon.lock />Locked</> : <><Icon.unlock />Lock</>}</button>
        </div>
      </div>
    </>
  )
}

/** Looping text effect. Pulse / neon flicker animate the glow, so picking one turns it on; effects with a colour start from theirs. */
function TextFxField({ l }: { l: TextLayer }) {
  const { set, setNow } = usePatch(l.id)
  const info = fxInfo(l.fx)
  const groups = [...new Set(TEXT_FX.map(x => x.group).filter(Boolean))]
  const pick = (fx: TextFx) => {
    const next = fxInfo(fx)
    setNow({ fx, ...(next.color ? { fxC: next.color } : {}), ...(fxNeedsGlow(fx) ? { glow: true, glowB: l.glowB || 18 } : {}) })
  }
  return (
    <div className="field">
      <div className="lbl fx"><span>Text effect</span>{l.fx !== 'none' && <span className="pill auto">Loops</span>}</div>
      <select className="sel-in" value={l.fx} aria-label="Text effect" onChange={e => pick(e.target.value as TextFx)}>
        <option value="none">None</option>
        {groups.map(g => (
          <optgroup key={g} label={g}>
            {TEXT_FX.filter(x => x.group === g).map(x => <option key={x.fx} value={x.fx}>{x.label}</option>)}
          </optgroup>
        ))}
      </select>
      {l.fx !== 'none' && <>
        <p className="help sub">{info.hint} Loops in the editor, in GIF / MP4 exports and in OBS.</p>
        <div className="grid2 subfx">
          <div><div className="lbl">Seconds per cycle</div><SecondsIn label="Seconds per cycle" min={0.3} max={20} value={l.fxSpeed} onChange={fxSpeed => set({ fxSpeed })} /></div>
          {info.color && <div><div className="lbl">Effect colour</div><Swatch label="Effect colour" value={l.fxC} onChange={fxC => set({ fxC })} /></div>}
        </div>
      </>}
    </div>
  )
}

function TextInspector({ l }: { l: TextLayer }) {
  const fonts = useStore(s => s.fonts)
  const commit = useStore.getState().commit
  const { set, setNow } = usePatch(l.id)
  const weights = weightsFor(l.font, fonts)
  const fontMissing = !isFontAvailable(l.font, fonts)
  const aligns: [Align, () => React.ReactElement][] = [['left', Icon.alignLeft], ['center', Icon.alignCenter], ['right', Icon.alignRight], ['justify', Icon.alignJustify]]

  return (
    <LayerTabs l={l} tabs={[
      { id: 'text', label: 'Text', render: () => <>
        <div className="sec">
          <div className="sec-h"><span className="eyebrow">Text</span></div>
          <textarea className="in" spellCheck={false} value={l.text} aria-label="Text" onChange={e => set({ text: e.target.value })} onBlur={commit} />
        </div>

        <div className="sec">
          <div className="sec-h"><span className="eyebrow">Typography</span></div>
          <div className="field grid2">
            <div>
              <div className="lbl">Font</div>
              <select className="sel-in" value={l.font} aria-label="Font" onChange={e => {
                if (e.target.value === '__upload') { pickAndAddFont(); return }
                const font = e.target.value
                const ws = weightsFor(font, fonts)
                setNow({ font, weight: ws.includes(l.weight) ? l.weight : ws[Math.min(2, ws.length - 1)] })
              }}>
                {BUILTIN_FONTS.map(f => <option key={f.family}>{f.family}</option>)}
                {fonts.length > 0 && <optgroup label="Your fonts">{fonts.map(f => <option key={f.family}>{f.family}</option>)}</optgroup>}
                {fontMissing && <option value={l.font}>{l.font} (missing)</option>}
                <option value="__upload">Upload font…</option>
              </select>
            </div>
            <div>
              <div className="lbl">Weight</div>
              <select className="sel-in" value={l.weight} aria-label="Weight" onChange={e => setNow({ weight: Number(e.target.value) })}>
                {(weights.includes(l.weight) ? weights : [...weights, l.weight]).map(w => <option key={w} value={w}>{WEIGHT_NAMES[w] ?? w}</option>)}
              </select>
            </div>
          </div>
          {fontMissing && <div className="warn"><Icon.warn />"{l.font}" isn't installed. A fallback font is shown. Upload the font file to fix this.</div>}
          <div className="field">
            <div className="lbl">Size</div>
            <div className="range-row">
              <input type="range" min={8} max={400} value={Math.min(400, l.size)} aria-label="Size" onChange={e => set({ size: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} />
              <input className="in" type="number" min={4} max={2000} value={l.size} aria-label="Size in pixels"
                onChange={e => e.target.value && set({ size: clamp(Number(e.target.value), 4, 2000) })} onBlur={commit} />
            </div>
          </div>
          <div className="field">
            <div className="lbl">Bold · align within box</div>
            <div className="style-row">
              <div className="seg bold-seg">
                <button className={l.bold ? 'on' : ''} onClick={() => setNow({ bold: !l.bold })} title="Bold (Ctrl+B)" aria-label="Bold" aria-pressed={l.bold}><Icon.bold /></button>
              </div>
              <div className="seg">
                {aligns.map(([a, Ico]) => (
                  <button key={a} className={l.align === a ? 'on' : ''} onClick={() => setNow({ align: a })} title={a === 'justify' ? 'Justify: spread each line to the box width (the last line of several stays left)' : `Align ${a}`} aria-label={a === 'justify' ? 'Justify' : `Align ${a}`} aria-pressed={l.align === a}><Ico /></button>
                ))}
              </div>
            </div>
            {l.bold && !realBoldWeight(l.font) && <p className="help sub">{l.font} has no bold weight, so its letters are thickened instead.</p>}
          </div>
          <div className="field grid2">
            <div><div className="lbl">Letter spacing</div><NumIn k="↔" label="Letter spacing" step={0.5} value={l.track} onChange={v => set({ track: v ?? 0 })} /></div>
            <div><div className="lbl">Line height</div><NumIn k="↕" label="Line height" step={0.05} min={0.5} max={3} value={l.lh} onChange={v => v != null && set({ lh: clamp(v, 0.5, 3) })} /></div>
          </div>
        </div>
      </> },
      { id: 'style', label: 'Style', render: () => <>
        <div className="sec">
          <div className="sec-h"><span className="eyebrow">Fill & effects</span></div>
          <div className="field">
            <div className="seg">
              <button className={l.fill === 'solid' ? 'on' : ''} onClick={() => setNow({ fill: 'solid' })}>Solid</button>
              <button className={l.fill === 'gradient' ? 'on' : ''} onClick={() => setNow({ fill: 'gradient' })}>Gradient</button>
            </div>
          </div>
          <div className={'field' + (l.fill === 'gradient' ? ' grid2' : '')}>
            <Swatch label={l.fill === 'gradient' ? 'Top colour' : 'Colour'} value={l.c1} onChange={c1 => set({ c1 })} />
            {l.fill === 'gradient' && <Swatch label="Bottom colour" value={l.c2} onChange={c2 => set({ c2 })} />}
          </div>
          <div className="field">
            <div className="lbl fx"><span>Glow</span><Toggle label="Glow" on={l.glow} onClick={() => setNow({ glow: !l.glow })} /></div>
            {l.glow && <div className="grid2 subfx"><Swatch label="Glow colour" value={l.glowC} onChange={glowC => set({ glowC })} /><NumIn k="B" label="Glow blur" min={0} max={200} value={l.glowB} onChange={v => set({ glowB: clamp(v ?? 0, 0, 200) })} /></div>}
          </div>
          <TextFxField l={l} />
          <div className="field">
            <div className="lbl fx"><span>Outline</span><Toggle label="Outline" on={l.stroke} onClick={() => setNow({ stroke: !l.stroke })} /></div>
            {l.stroke && <div className="grid2 subfx"><Swatch label="Outline colour" value={l.strokeC} onChange={strokeC => set({ strokeC })} /><NumIn k="W" label="Outline width" min={1} max={60} value={l.strokeW} onChange={v => set({ strokeW: clamp(v ?? 0, 0, 60) })} /></div>}
          </div>
        </div>
      </> },
      { id: 'motion', label: 'Motion', dot: moving(l, !!l.marquee), render: () => <>
        <RunningTextSection l={l} />
        <AnimationSection l={l} />
      </> },
      { id: 'layout', label: 'Layout', render: () => <>
        <PositionSection l={l}>
          <div className="field"><div className="lbl">Box width</div><NumIn k="W" label="Width" min={10} value={l.w} onChange={v => v != null && set({ w: Math.max(10, Math.round(v)) })} /></div>
        </PositionSection>
      </> },
    ]} />
  )
}

const SPEEDS: [string, number][] = [['Slow', 60], ['Normal', 120], ['Fast', 260]]

/** running text: the text scrolls through its box on one line, like a news ticker */
function RunningTextSection({ l }: { l: TextLayer }) {
  const { set, setNow } = usePatch(l.id)
  const m = l.marquee
  const W = useStore(s => s.doc.width)
  const patch = (p: Partial<Marquee>, now = false) => m && (now ? setNow : set)({ marquee: { ...m, ...p } })
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Running text</span>{m && <span className="pill manual">On</span>}</div>
      <div className="field">
        <div className="lbl fx"><span>Scroll the text through its box</span>
          <Toggle label="Running text" on={!!m} onClick={() => setNow(m
            ? { marquee: null }
            // a narrow box is widened: a ticker reads best across most of the canvas
            : { marquee: { ...DEFAULT_MARQUEE }, ...(l.w < W * 0.5 ? { w: Math.round(W * 0.8), x: Math.round(W * 0.1) } : {}) })} />
        </div>
        {!m && <p className="help sub">News-ticker style: one line that keeps moving. Great for announcements, donor thank-yous or socials.</p>}
      </div>
      {m && <>
        <div className="field">
          <div className="lbl"><span>Speed</span><span className="mono">{Math.round(m.speed)} px/s</span></div>
          <div className="seg">
            {SPEEDS.map(([label, v]) => <button key={label} className={Math.round(m.speed) === v ? 'on' : ''} onClick={() => patch({ speed: v }, true)}>{label}</button>)}
          </div>
          <div className="range-row" style={{ marginTop: 8 }}>
            <input type="range" min={10} max={600} value={m.speed} aria-label="Speed" onChange={e => patch({ speed: Number(e.target.value) })} onPointerUp={() => useStore.getState().commit()} onKeyUp={() => useStore.getState().commit()} />
          </div>
        </div>
        <div className="field grid2">
          <div>
            <div className="lbl">Direction</div>
            <div className="seg">
              <button className={m.dir === 'left' ? 'on' : ''} onClick={() => patch({ dir: 'left' }, true)} title="Moves to the left (reads naturally)">← Left</button>
              <button className={m.dir === 'right' ? 'on' : ''} onClick={() => patch({ dir: 'right' }, true)} title="Moves to the right">Right →</button>
            </div>
          </div>
          <div><div className="lbl">Gap</div><NumIn k="px" label="Gap between repeats" min={0} max={4000} value={m.gap} onChange={v => patch({ gap: clamp(Math.round(v ?? 0), 0, 4000) })} /></div>
        </div>
        <div className="field"><div className="lbl fx"><span>Soft edges</span><Toggle label="Soft edges" on={m.fade} onClick={() => patch({ fade: !m.fade }, true)} /></div></div>
        <p className="help sub">The text box is the window it runs through: widen it with the side handles. Several lines are joined into one. Looping text effects (fire, glitch…) pause while it runs; glow and outline stay.</p>
      </>}
    </div>
  )
}

const BRACKET_THEMES: { name: string; style: Omit<BracketStyle, 'font' | 'nameFont' | 'win' | 'lose' | 'cardFill' | 'card2' | 'cardAngle' | 'outlineW' | 'outlineC' | 'winOutlineC' | 'lineW' | 'pathW'> }[] = [
  { name: 'Dark', style: { card: DEFAULT_STYLE.card, text: DEFAULT_STYLE.text, muted: DEFAULT_STYLE.muted, accent: DEFAULT_STYLE.accent, line: DEFAULT_STYLE.line } },
  { name: 'Light', style: { card: '#ffffff', text: '#1d2230', muted: '#8a93a3', accent: '#2f6bff', line: '#c9d0dc' } },
  { name: 'Blood', style: { card: '#140c0d', text: '#f4e9e9', muted: '#8f6f72', accent: '#c4121f', line: '#4a2226' } },
  { name: 'Cyan', style: { card: '#0e1020', text: '#eaf6ff', muted: '#6f7aa8', accent: '#19e3ff', line: '#2a3160' } },
]

/** gradient presets for the match cards: from → to */
const CARD_GRADIENTS: [string, string, string][] = [
  ['Night', '#1b1f27', '#3a2350'], ['Ocean', '#0f2a44', '#1b6b8f'], ['Sunset', '#5a1a2e', '#c2491d'],
  ['Neon', '#2a0f4a', '#0f6b6b'], ['Gold', '#3a2a0a', '#8a6a1a'], ['Ember', '#2b0b0b', '#7a1f10'],
]
/** gradient directions: degrees, arrow */
const CARD_ANGLES: [number, string, string][] = [[0, '→', 'Left to right'], [90, '↓', 'Top to bottom'], [45, '↘', 'Diagonal down'], [315, '↗', 'Diagonal up']]

const STYLE_SWATCHES: [keyof Omit<BracketStyle, 'font' | 'nameFont' | 'win' | 'lose' | 'cardFill' | 'card2' | 'cardAngle' | 'outlineW' | 'outlineC' | 'winOutlineC' | 'lineW' | 'pathW'>, string][] = [['card', 'Card'], ['text', 'Names'], ['muted', 'Seeds & titles'], ['accent', 'Accent'], ['line', 'Lines']]

/** a split bracket's half: which one this is, where its other half is (this slide or another), sending it to another slide, joining them back */
function SplitInfo({ l }: { l: BracketLayer }) {
  const slides = useAllSlides()
  const slideId = useStore(s => s.slideId)
  const upper = l.view !== 'lower'
  const here = slides.find(x => x.id === slideId)
  const partner = slides.flatMap(x => x.doc.layers.filter(y => y.kind === 'bracket' && y.split === l.split && y.id !== l.id).map(y => ({ slide: x, id: y.id })))[0]
  const away = partner && partner.slide.id !== slideId ? partner.slide : null
  const targets = slides.filter(x => x.role === 'slide' && x.id !== slideId)
  const other = upper ? 'lower' : 'upper'
  const goTo = () => {
    if (!partner) return
    const s = useStore.getState()
    if (away) s.switchSlide(away.id)
    useStore.getState().select(partner.id)
  }
  return (
    <div className="field bk-split">
      <div className="lbl">Split bracket <span className="dim">results stay in sync</span></div>
      <div className="bk-split-card">
        <span className={'bk-split-ico' + (upper ? ' up' : '')} aria-hidden="true"><i /><i /></span>
        <div>
          <b>{upper ? 'Upper bracket' : 'Lower bracket'}</b>
          <span>{!partner ? 'Its other half was deleted.'
            : away ? `The ${other} bracket is on the slide "${away.doc.name}".`
            : upper ? 'With the grand final. The lower bracket is its own element.' : 'The upper bracket and the grand final are their own element.'}</span>
        </div>
      </div>
      <div className="mini-btns">
        {partner && <button className="btn" onClick={goTo}>{away ? `Go to the ${other} bracket` : `Select the ${other} bracket`}</button>}
        <button className="btn" onClick={() => joinBracket(l.id)} title="One element showing the whole bracket again (the other half is removed, on whichever slide it is)">Join back</button>
      </div>
      <div className="lbl bk-switch-lbl">Send this half to a slide <span className="dim">it stays in sync</span></div>
      <select className="sel-in" value="" aria-label="Send this half to another slide" onChange={e => {
        const v = e.target.value
        if (v) void sendHalfToSlide(l.id, v === '__new' ? null : v)
      }}>
        <option value="">{here ? `On "${here.doc.name}"…` : 'Choose a slide…'}</option>
        {targets.map(x => <option key={x.id} value={x.id}>{x.doc.name}</option>)}
        <option value="__new">New slide</option>
      </select>
    </div>
  )
}

/** broadcast design: the banner's texts and event logo, and the note strip under the bracket */
function BroadcastBanner({ l }: { l: BracketLayer }) {
  const logo = useStore(s => (l.eventLogo ? s.assets[l.eventLogo] : undefined))
  const { commit } = useStore.getState()
  const text = (k: 'tag' | 'dates' | 'note', label: string, ph: string, max: number) => (
    <div className="field">
      <div className="lbl">{label}</div>
      <input className="in" value={l[k] ?? ''} placeholder={ph} maxLength={max} aria-label={label}
        onChange={e => updateBracket(l.id, { [k]: e.target.value }, false)} onBlur={() => commit()} />
    </div>
  )
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Banner &amp; note</span><span className="rmeta">Broadcast design</span></div>
      <div className="bk-event">
        <button className="bk-logo-thumb" onClick={() => void pickEventLogo(l.id)} title={logo ? 'Replace the event logo' : 'Add the event logo'} aria-label={logo ? 'Replace event logo' : 'Add event logo'}>
          {logo ? <img src={logo.url} alt="" /> : <Icon.plus />}
        </button>
        <div><b>Event logo</b><span>In the banner, and on the slots still to be decided.</span></div>
        {logo && <button className="lbtn" onClick={() => updateBracket(l.id, { eventLogo: '' })} title="Remove the event logo" aria-label="Remove event logo"><Icon.trash /></button>}
      </div>
      <div className="grid2">
        {text('tag', 'Left of the title', 'e.g. Season 4', 60)}
        {text('dates', 'Right of the title', 'e.g. Oct 15 - 18', 60)}
      </div>
      {text('note', 'Note under the bracket', l.bestOf ? `e.g. All series are best of ${l.bestOf}` : 'e.g. All series are best of 5', 120)}
      <p className="help sub">The title is the tournament name above. Leave a field empty to hide it.</p>
    </div>
  )
}

/** a team's logo: thumbnail, upload / replace, remove */
function TeamLogoRow({ l, team }: { l: BracketLayer; team: string }) {
  const id = l.logos[team]
  const asset = useStore(s => (id ? s.assets[id] : undefined))
  return (
    <div className="bk-logo">
      <button className="bk-logo-thumb" onClick={() => void pickTeamLogo(l.id, team)} title={asset ? 'Replace logo' : 'Add logo'} aria-label={`${asset ? 'Replace' : 'Add'} logo for ${team}`}>
        {asset ? <img src={asset.url} alt="" /> : <Icon.plus />}
      </button>
      <span className="bk-logo-name">{team || '—'}</span>
      {asset && <button className="lbtn" onClick={() => removeTeamLogo(l.id, team)} title="Remove logo" aria-label={`Remove logo for ${team}`}><Icon.trash /></button>}
    </div>
  )
}

/** date, time and best-of of one match */
function MatchSchedule({ l, m }: { l: BracketLayer; m: Match }) {
  const info = matchInfo(l, m.id)
  return (
    <div className="bk-sched">
      <input className="in" type="date" value={info.date} aria-label={`Match ${m.num} date`} onChange={e => setMatchInfo(l.id, m.id, { date: e.target.value })} />
      <input className="in" type="time" value={info.time} aria-label={`Match ${m.num} time`} onChange={e => setMatchInfo(l.id, m.id, { time: e.target.value })} />
      <select className="sel-in" value={info.bo ?? ''} aria-label={`Match ${m.num} best of`} onChange={e => setMatchInfo(l.id, m.id, { bo: e.target.value === '' ? null : Number(e.target.value) })}
        title="Best of for this match (Default = the bracket's)">
        <option value="">{l.bestOf ? `BO${l.bestOf}` : 'BO –'}</option>
        <option value={0}>No BO</option>
        {[1, 3, 5, 7, 9].map(n => <option key={n} value={n}>BO{n}</option>)}
      </select>
    </div>
  )
}

/** a bracket: tournament settings, players, the matches' results, and its look */
function BracketInspector({ l }: { l: BracketLayer }) {
  const fonts = useStore(s => s.fonts)
  const { commit } = useStore.getState()
  const [draft, setDraft] = useState(l.players.join('\n'))
  const [title, setTitle] = useState(l.title)
  // follow changes made elsewhere (undo, shuffle, the canvas): adjusted while rendering, not in an effect
  const [seen, setSeen] = useState({ players: l.players, title: l.title })
  if (seen.players !== l.players || seen.title !== l.title) {
    setSeen({ players: l.players, title: l.title })
    if (seen.players !== l.players) setDraft(l.players.join('\n'))
    if (seen.title !== l.title) setTitle(l.title)
  }
  const ms = resolve(l)
  const champ = championOf(ms)
  const n = l.players.length
  const k = Math.log2(bracketSize(n))
  const double = l.format === 'double' && k >= 2
  const played = Object.keys(l.results).length
  const total = matchCount(l) + (ms.some(m => m.id === 'GF2' && !m.unused) ? 1 : 0)
  const pending = parsePlayers(draft)
  const dirty = pending.join('\n') !== l.players.join('\n')
  const keepsResults = pending.length === n

  const applyPlayers = () => {
    if (pending.length < 2) { useStore.getState().showToast('A bracket needs at least 2 players.'); return }
    updateBracket(l.id, { players: pending, logos: renamedLogos(l, pending) })
    if (!keepsResults && played) useStore.getState().showToast('The number of players changed, so the results were cleared.')
  }
  const reshape = (patch: Partial<BracketLayer>) => {
    if (played && !window.confirm('This changes the matches, so the results entered so far will be cleared. Continue?')) return
    updateBracket(l.id, patch)
  }
  const setStyle = (patch: Partial<BracketStyle>, now = false) => updateBracket(l.id, { style: { ...l.style, ...patch } }, now)

  // the matches to fill in, round by round (byes and the unneeded second final left out)
  const rounds: { title: string; list: Match[] }[] = []
  for (const m of ms) {
    if (m.walkover) continue
    const t = roundTitle(m.side, m.round, m.side === 'L' ? 2 * k - 2 : k, double)
    const r = rounds.find(x => x.title === t) ?? rounds[rounds.push({ title: t, list: [] }) - 1]
    r.list.push(m)
  }
  rounds.sort((a, b) => Math.min(...a.list.map(m => m.num)) - Math.min(...b.list.map(m => m.num)))
  const who = (p: Match['p1']) => (typeof p === 'number' ? l.players[p] || `Player ${p + 1}` : p === 'bye' ? 'Bye' : 'TBD')
  const score = (m: Match, side: 1 | 2, v: number | null) => {
    const r = { ...(l.results[m.id] ?? { s1: null, s2: null, win: null }), [side === 1 ? 's1' : 's2']: v }
    // both scores in and different: the higher one wins (a tie leaves the pick to you)
    if (r.s1 != null && r.s2 != null && r.s1 !== r.s2) r.win = r.s1 > r.s2 ? 1 : 2
    setMatchResult(l.id, m.id, r)
  }

  return (
    <LayerTabs l={l} tabs={[
      { id: 'setup', label: 'Setup', render: () => <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Tournament</span>{champ != null ? <span className="pill manual">Winner: {who(champ)}</span> : <span className="pill auto">{played} / {total} played</span>}</div>
        <div className="field">
          <div className="lbl">Name</div>
          <input className="in" value={title} placeholder="Tournament name (optional)" maxLength={80} aria-label="Tournament name"
            onChange={e => { setTitle(e.target.value); updateBracket(l.id, { title: e.target.value }, false) }} onBlur={() => commit()} />
        </div>
        <div className="field">
          <div className="lbl">Format</div>
          <div className="seg">
            <button className={l.format === 'single' ? 'on' : ''} onClick={() => l.format !== 'single' && reshape({ format: 'single' })}>Single elimination</button>
            <button className={l.format === 'double' ? 'on' : ''} onClick={() => l.format !== 'double' && reshape({ format: 'double' })}>Double elimination</button>
          </div>
        </div>
        {double && (l.split ? <SplitInfo l={l} /> : (
          <div className="field">
            <div className="lbl">Show</div>
            <div className="seg">
              {(['all', 'upper', 'lower'] as const).map(v => <button key={v} className={l.view === v ? 'on' : ''} onClick={() => l.view !== v && updateBracket(l.id, { view: v })}>{v === 'all' ? 'Both brackets' : v === 'upper' ? 'Upper only' : 'Lower only'}</button>)}
            </div>
            <p className="help sub">Each one keeps its own size: resize it, switch, and it comes back as you left it.</p>
            <div className="lbl bk-switch-lbl">Switch animation</div>
            <div className="seg sm" role="radiogroup" aria-label="Switch animation">
              {(['none', 'fade', 'slide', 'zoom', 'flip'] as const).map(v => <button key={v} role="radio" aria-checked={l.switchFx === v} className={l.switchFx === v ? 'on' : ''}
                title={v === 'none' ? 'Switch at once' : v === 'fade' ? 'One fades out as the other fades in' : v === 'slide' ? 'Slides up to the lower bracket, down back to the upper one' : v === 'zoom' ? 'A gentle zoom through' : 'Flips over like a card'}
                onClick={() => updateBracket(l.id, { switchFx: v })}>{v[0].toUpperCase() + v.slice(1)}</button>)}
            </div>
            {l.switchFx !== 'none' && <Slider label="Switch time" value={l.switchDur} min={0.15} max={2} step={0.05} unit="s" onChange={v => updateBracket(l.id, { switchDur: v }, false)} />}
            <button className="btn bk-split-btn" onClick={() => splitBracket(l.id)} title="The upper and the lower bracket as two elements: move and resize each on its own, the results stay in sync">
              <Icon.copy />Split upper &amp; lower into two elements
            </button>
          </div>
        ))}
        {double && <div className="field grid2">
          <div>
            <div className="lbl" title="The title over the upper bracket. Empty = none.">Upper title</div>
            <input className="in" value={l.upperLabel} placeholder="None" maxLength={60} aria-label="Upper bracket title"
              onChange={e => updateBracket(l.id, { upperLabel: e.target.value }, false)} onBlur={() => commit()} />
          </div>
          <div>
            <div className="lbl" title="The title over the lower bracket. Empty = none.">Lower title</div>
            <input className="in" value={l.lowerLabel} placeholder="None" maxLength={60} aria-label="Lower bracket title"
              onChange={e => updateBracket(l.id, { lowerLabel: e.target.value }, false)} onBlur={() => commit()} />
          </div>
        </div>}
        {double && <p className="help sub bk-sections-help">Empty a title to remove it, and the room it takes.{(l.upperLabel !== 'UPPER BRACKET' || l.lowerLabel !== 'LOWER BRACKET') &&
          <> <button className="linkbtn" onClick={() => updateBracket(l.id, { upperLabel: 'UPPER BRACKET', lowerLabel: 'LOWER BRACKET' })}>Reset</button></>}</p>}
        <div className="lbl fx">
          {l.format === 'single'
            ? <><span>Match for 3rd place</span><Toggle label="Match for 3rd place" on={l.third} onClick={() => reshape({ third: !l.third })} /></>
            : <><span>Grand final reset</span><Toggle label="Grand final reset" on={l.reset} onClick={() => reshape({ reset: !l.reset })} /></>}
        </div>
        <div className="field bk-bestof">
          <div className="lbl">Best of <span className="dim">shown as "M1 - BO5" on every match</span></div>
          <select className="sel-in" value={l.bestOf} aria-label="Best of" onChange={e => updateBracket(l.id, { bestOf: Number(e.target.value) })}>
            <option value={0}>Not shown</option>
            {[1, 3, 5, 7, 9].map(n => <option key={n} value={n}>BO{n}</option>)}
          </select>
        </div>
      </div>
      {l.design === 'broadcast' && <BroadcastBanner l={l} />}

      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Players</span><span className="pill auto">{n}</span></div>
        <textarea className="in bk-edit" value={draft} spellCheck={false} aria-label="Players, one per line, in seed order" onChange={e => setDraft(e.target.value)} />
        {dirty && (
          <div className="mini-btns">
            <button className="btn primary" onClick={applyPlayers}>{keepsResults ? 'Update names' : `Apply ${pending.length} players`}</button>
            <button className="btn" onClick={() => setDraft(l.players.join('\n'))}>Undo</button>
          </div>
        )}
        <p className="help sub">One per line, in seed order. Renaming keeps the results; adding or removing players starts the bracket over.</p>
        <div className="mini-btns">
          <button className="btn" onClick={() => (!played || window.confirm('Shuffling the seeds clears the results. Continue?')) && shufflePlayers(l.id)}>Shuffle seeds</button>
          <button className="btn" disabled={!played} onClick={() => window.confirm('Clear every result?') && clearResults(l.id)}><Icon.reset />Clear results</button>
        </div>
      </div>

      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Team logos</span><span className="pill auto">{l.players.filter(p => l.logos[p.trim()]).length} / {n}</span></div>
        <div className="bk-logos">
          {[...new Set(l.players.map(p => p.trim()))].map(team => <TeamLogoRow key={team} l={l} team={team} />)}
        </div>
        <p className="help sub">PNG with transparency works best. GIFs and videos animate. Logos follow the team name, so shuffling keeps them.</p>
      </div>

      </> },
      { id: 'results', label: 'Results', render: () => <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Matches</span><span className="pill auto">{played} / {total}</span></div>
        <p className="help sub bk-hint">Click a name to make them the winner (click again to undo), or type the scores. Double-clicking a name on the canvas works too.</p>
        {rounds.map(r => (
          <div key={r.title} className="bk-round">
            <div className="bk-round-h">{r.title}</div>
            {r.list.map(m => {
              const open = typeof m.p1 === 'number' && typeof m.p2 === 'number' && !m.unused
              return (
                <div key={m.id} className={'bk-match' + (m.ready ? ' ready' : '') + (!open ? ' waiting' : '')}>
                  <span className="bk-num">{m.num}</span>
                  {([1, 2] as const).map(side => {
                    const p = side === 1 ? m.p1 : m.p2
                    const won = m.winner !== null && m.winner === p
                    return (
                      <div key={side} className={'bk-side' + (won ? ' won' : m.winner !== null ? ' lost' : '')}>
                        <button className="bk-name" disabled={!open} onClick={() => pickWinner(l.id, m.id, side)} title={open ? (won ? 'Undo the win' : `${who(p)} wins`) : undefined}>{who(p)}</button>
                        <input className="in bk-score" type="number" min={0} max={999} disabled={!open} aria-label={`${who(p)} score`}
                          value={(side === 1 ? m.res.s1 : m.res.s2) ?? ''}
                          onChange={e => score(m, side, e.target.value === '' ? null : Math.max(0, Math.min(999, Math.round(Number(e.target.value)))))} />
                      </div>
                    )
                  })}
                  <MatchSchedule l={l} m={m} />
                </div>
              )
            })}
          </div>
        ))}
      </div>

      </> },
      { id: 'style', label: 'Style', render: () => <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Layout</span></div>
        <div className="field">
          <div className="lbl">Design <span className="dim">colours and fonts come along</span></div>
          <BracketDesignPicker compact value={l.design} onPick={d => d !== l.design && setBracketLayout(l.id, { design: d })} />
        </div>
        <div className="field">
          <div className="lbl">Direction</div>
          <div className="seg">
            <button className={l.orient === 'horizontal' ? 'on' : ''} onClick={() => l.orient !== 'horizontal' && setBracketLayout(l.id, { orient: 'horizontal' })}>Horizontal →</button>
            <button className={l.orient === 'vertical' ? 'on' : ''} onClick={() => l.orient !== 'vertical' && setBracketLayout(l.id, { orient: 'vertical' })}>Vertical ↑</button>
          </div>
        </div>
      </div>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Theme &amp; fonts</span></div>
        <div className="field">
          <div className="lbl">Theme</div>
          <div className="seg">
            {BRACKET_THEMES.map(t => <button key={t.name} className={(Object.keys(t.style) as (keyof typeof t.style)[]).every(c => l.style[c] === t.style[c]) ? 'on' : ''} onClick={() => setStyle(t.style, true)}>{t.name}</button>)}
          </div>
        </div>
        <div className="field">
          <div className="lbl">Font</div>
          <select className="sel-in" value={l.style.font} aria-label="Bracket font" onChange={e => {
            if (e.target.value === '__upload') { pickAndAddFont(); return }
            setStyle({ font: e.target.value }, true)
          }}>
            {BUILTIN_FONTS.map(f => <option key={f.family}>{f.family}</option>)}
            {fonts.length > 0 && <optgroup label="Your fonts">{fonts.map(f => <option key={f.family}>{f.family}</option>)}</optgroup>}
            <option value="__upload">Upload font…</option>
          </select>
        </div>
        {l.design !== 'classic' && l.design !== 'neon' && <div className="field">
          <div>
            <div className="lbl">{l.design === 'broadcast' ? 'Title font' : l.nameLook ? 'Score font' : 'Team name font'}</div>
            <select className="sel-in" value={l.style.nameFont} aria-label="Team name font" onChange={e => {
              if (e.target.value === '__upload') { pickAndAddFont(); return }
              setStyle({ nameFont: e.target.value }, true)
            }}>
              {BUILTIN_FONTS.map(f => <option key={f.family}>{f.family}</option>)}
              {fonts.length > 0 && <optgroup label="Your fonts">{fonts.map(f => <option key={f.family}>{f.family}</option>)}</optgroup>}
              <option value="__upload">Upload font…</option>
            </select>
          </div>
        </div>}
      </div>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Colours</span></div>
        <div className="bk-swatches">
          {STYLE_SWATCHES.map(([key, label]) => <div key={key}><div className="lbl">{label}</div><Swatch label={label} value={l.style[key]} onChange={v => setStyle({ [key]: v })} /></div>)}
        </div>
        <div className="field bk-fill">
          <div className="lbl">Card fill</div>
          <div className="seg">
            <button className={l.style.cardFill !== 'gradient' ? 'on' : ''} onClick={() => setStyle({ cardFill: 'solid' }, true)}>Solid</button>
            <button className={l.style.cardFill === 'gradient' ? 'on' : ''} onClick={() => setStyle({ cardFill: 'gradient' }, true)}>Gradient</button>
          </div>
          {l.style.cardFill === 'gradient' && <>
            <div className="bk-grads">
              {CARD_GRADIENTS.map(([name, a, b]) => (
                <button key={name} className={l.style.card === a && l.style.card2 === b ? 'on' : ''} title={name} aria-label={`${name} gradient`}
                  style={{ background: `linear-gradient(${(l.style.cardAngle + 90) % 360}deg, ${a}, ${b})` }} onClick={() => setStyle({ card: a, card2: b }, true)}><span>{name}</span></button>
              ))}
            </div>
            <div className="grid2 subfx">
              <div><div className="lbl">From</div><Swatch label="Gradient start" value={l.style.card} onChange={v => setStyle({ card: v })} /></div>
              <div><div className="lbl">To</div><Swatch label="Gradient end" value={l.style.card2} onChange={v => setStyle({ card2: v })} /></div>
            </div>
            <div className="bk-dir subfx">
              <div className="seg">
                {CARD_ANGLES.map(([deg, arrow, label]) => <button key={deg} className={l.style.cardAngle === deg ? 'on' : ''} title={label} aria-label={label} onClick={() => setStyle({ cardAngle: deg }, true)}>{arrow}</button>)}
              </div>
              <button className="btn" title="Swap the two colours" onClick={() => setStyle({ card: l.style.card2, card2: l.style.card }, true)}>⇄ Swap</button>
            </div>
          </>}
        </div>
      </div>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Team names</span></div>
        <div className="field grid2 bk-names">
          {l.design === 'classic' && <div><div className="lbl">Winner's name</div><div className="help sub bk-note">Names colour, on the accent row</div></div>}
          {l.design !== 'classic' && <div><div className="lbl">Winner's name</div><Swatch label="Winner's name colour" value={l.style.win} onChange={v => setStyle({ win: v })} /></div>}
          <div><div className="lbl">Loser's name</div><Swatch label="Loser's name colour" value={l.style.lose} onChange={v => setStyle({ lose: v })} /></div>
        </div>
        {!l.nameLook && <div className="field">
          <div className="lbl">Outline width</div>
          <div className="range-row">
            <input type="range" min={0} max={12} step={0.5} value={l.style.outlineW} aria-label="Name outline width" onChange={e => setStyle({ outlineW: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} />
            <input className="in" type="number" min={0} max={12} step={0.5} value={l.style.outlineW} aria-label="Name outline width value" onChange={e => setStyle({ outlineW: clamp(Number(e.target.value) || 0, 0, 12) })} onBlur={commit} />
          </div>
          {l.style.outlineW > 0 && <div className="grid2 subfx">
            <div><div className="lbl">Outline</div><Swatch label="Name outline colour" value={l.style.outlineC} onChange={v => setStyle({ outlineC: v })} /></div>
            <div><div className="lbl">Winner's outline</div><Swatch label="Winner's name outline colour" value={l.style.winOutlineC} onChange={v => setStyle({ winOutlineC: v })} /></div>
          </div>}
        </div>}
        <div className="field">
          <div className="lbl fx"><span>Style the names like a text box</span>
            <Toggle label="Custom name style" on={!!l.nameLook} onClick={() => updateBracket(l.id, { nameLook: l.nameLook ? null : defaultNameLook(l) })} />
          </div>
          {!l.nameLook && <p className="help sub">Font, weight, capitals, letter spacing, gradient, glow, outline and looping effects for every team name. The size stays the design's.</p>}
        </div>
        {l.nameLook && <>
          <TextLookEditor noSize look={l.nameLook} onChange={(p, now) => l.nameLook && updateBracket(l.id, { nameLook: { ...l.nameLook, ...p } }, !!now)} />
          <p className="help sub">With a solid colour, winners and losers take the colours above; with a gradient they keep it and losers dim. Turn it off to go back to the design's own names.</p>
        </>}
      </div>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Lines</span></div>
        <div className="field grid2">
          <div><div className="lbl" title="Thickness of the bracket lines">Line thickness</div><NumIn k="W" label="Line thickness" min={0.5} max={16} value={l.style.lineW} onChange={v => v != null && setStyle({ lineW: clamp(v, 0.5, 16) })} /></div>
        </div>
      </div>
      <WinnerPathSection l={l} />
      </> },
      { id: 'motion', label: 'Motion', dot: moving(l, l.loop), render: () => <>
      <TravelSection l={l} />
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Replay</span>{l.loop && <span className="pill auto">Loops</span>}</div>
        <div className="field">
          <div className="lbl fx"><span title="Replays the results over and over: round by round the winners travel on and the losers dim, then it starts again">Replay results in a loop</span><Toggle label="Replay results in a loop" on={l.loop} onClick={() => updateBracket(l.id, { loop: !l.loop }, true)} /></div>
          {l.loop && <>
            <div className="grid2 subfx">
              <div><div className="lbl">Pause at the end</div><SecondsIn label="Pause at the end" min={0} max={15} value={l.loopHold} onChange={loopHold => updateBracket(l.id, { loopHold })} /></div>
              <div><div className="lbl">One replay</div><div className="bk-loop-len mono">{played ? `${bracketLoopLength(l).toFixed(1)} s` : 'no results yet'}</div></div>
            </div>
            <p className="help sub">Loops in the editor, in OBS and in GIF / MP4 exports.</p>
          </>}
        </div>
      </div>
      <AnimationSection l={l} />
      </> },
      { id: 'layout', label: 'Layout', render: () => <>
      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Size</span><span className="rmeta">{l.w} × {l.h}</span></div>
        <div className="field">
          <div className="lbl fx"><span>Cards fit the team names</span><Toggle label="Cards fit the team names" on={l.fitNames} onClick={() => updateBracket(l.id, { fitNames: !l.fitNames })} /></div>
          <p className="help sub">{l.fitNames ? 'Every card is as wide as the longest name needs: short names make it narrower, long ones wider. The text keeps its size.' : 'Cards keep the design\'s width; a long name is shortened with …'}</p>
        </div>
        <div className="bk-scale">
          <FxSlider label="Text size" hint="Every card's text: names, scores and the schedule (100% = the design's own)" min={50} max={300} value={Math.round(l.textScale * 100)} onChange={v => updateBracket(l.id, { textScale: v / 100 }, false)} />
          <FxSlider label="Card width" hint="Every card's width; the text keeps its size (100% = the design's own)" min={50} max={300} value={Math.round(l.cardW * 100)} onChange={v => updateBracket(l.id, { cardW: v / 100 }, false)} />
          <FxSlider label="Card height" hint="Every card's height; the text keeps its size (100% = the design's own)" min={50} max={300} value={Math.round(l.cardH * 100)} onChange={v => updateBracket(l.id, { cardH: v / 100 }, false)} />
          {(l.textScale !== 1 || l.cardW !== 1 || l.cardH !== 1) && (
            <button className="linkbtn" onClick={() => updateBracket(l.id, { textScale: 1, cardW: 1, cardH: 1 })}>Reset card & text size</button>
          )}
          <p className="help sub">{l.split ? `Applies to every card of the ${l.view === 'lower' ? 'lower' : 'upper'} bracket only (the other half has its own); it grows or shrinks with them.`
            : l.format === 'double' && l.view !== 'all' ? `Applies to every card of the ${l.view} bracket view only (each view keeps its own); it grows or shrinks with them.`
            : 'Applies to every card; the bracket grows or shrinks with them.'} Rows grow with bigger text; a long name is shortened with … (make the cards wider, or turn on Cards fit the team names).</p>
        </div>
        <div className="field bk-gap">
          <div className="lbl">Width <span className="dim">height follows the bracket</span></div>
          <NumIn k="W" label="Width" min={200} max={20000} value={l.w} onChange={v => v != null && v >= 50 && useStore.getState().setLayer(l.id, { w: Math.round(v), h: bracketHeightFor(l, Math.round(v)) })} />
          <p className="help sub">Drag a side of the bracket on the canvas to stretch it only wider or taller (the rounds and matches spread out, text keeps its size); drag the corner to scale it all.</p>
          {(l.sx > 1.001 || l.sy > 1.001) && (
            <div className="bk-stretch">
              <span className="mono dim">↔ {l.sx.toFixed(2)}× · ↕ {l.sy.toFixed(2)}×</span>
              <button className="linkbtn" onClick={() => updateBracket(l.id, { sx: 1, sy: 1 }, true)}>Reset stretch</button>
            </div>
          )}
        </div>
      </div>
      <PositionSection l={l} />
      </> },
    ]} />
  )
}

/** One layer's inspector, whatever its kind: the right panel's, and the Ads popup's for an ad's own text or media. */
export function LayerInspector({ l }: { l: Layer }) {
  if (l.kind === 'image') return <ImageInspector key={l.id} l={l} />
  if (l.kind === 'frame') return <FrameInspector key={l.id} l={l} />
  if (l.kind === 'bracket') return <BracketInspector key={l.id} l={l} />
  if (l.kind === 'chat') return <ChatInspector key={l.id} l={l} />
  if (l.kind === 'table') return <TableInspector key={l.id} l={l} />
  if (l.kind === 'shape') return <ShapeInspector key={l.id} l={l} />
  if (l.kind === 'items') return <ItemsInspector key={l.id} l={l} />
  return <TextInspector key={l.id} l={l} />
}

export function Inspector() {
  const l = useStore(selectedLayer)
  const sel = useStore(s => s.sel)
  const group = useStore(selectedGroup)
  let body
  const inspectGroup = useStore(s => s.inspectGroup)
  const bgPicked = useStore(s => s.bgPicked)
  if (sel.length > 1 || (bgPicked && sel.length > 0) || (group && inspectGroup === group)) body = <SelectionInspector ids={sel} group={group} />
  else if (!l) body = <CanvasInfo />
  else body = <LayerInspector l={l} />
  return (
    <aside className="side right">
      <div className="scroll">{body}</div>
    </aside>
  )
}
