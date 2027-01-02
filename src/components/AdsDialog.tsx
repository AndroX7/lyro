import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '../store'
import type { AdBreak, AdContent, Doc, FrameLayer, ImageLayer, Layer, ShapeLayer, TextLayer } from '../types'
import { LayerInspector, Swatch } from './Inspector'
import { InPopup } from './inPopup'
import { ImageFitSeg } from './ShapeInspector'
import { Icon } from './icons'
import { AD_SCALE, adBreakOf } from '../lib/ads'
import { BLOCKS, MAX_ADS, addAd, addBlock, blockEdgeAt, edgePatches, type BlockEdge, removeBlock, resizeAdArea, splitBlock, withAdArea, addAdMedia, addAdCarousel, addAdText, adBlocks, adFields, adsOf, docShowing, itemsOf, mediaOf, moveAd, moveAdItem, paintBlocks, pickAdPic, setBlockCount, removeAd, removeAdMedia, renameAd, setAdPic, setAdText, switchAd } from '../lib/adContent'
import { addAdBreak, pickShapeImage, setAdBreak, setAdSpeed } from '../lib/gameSet'
import { drawScene } from '../lib/render'
import { inGroup } from '../lib/groups'
import { layerRect, layerX, layerY, snapMove, type Rect } from '../lib/geometry'
import { assetLabel } from '../lib/media'
import { carRiders, carTextOff, fitRiders, isCarousel } from '../lib/carousel'
import { followBox, ridersOf } from '../lib/carouselActions'
import { CarouselSection } from './CarouselSection'

/**
 * The Ads popup: creating the ad break (a layout: the ready-made template or custom, and how many
 * ads), then editing it: the list of ads (add, copy, rename, reorder, remove, put on screen) and each
 * ad's content with a live preview of it on screen. Template: the texts and pictures block by block.
 * Custom: a layout canvas where the ad's own texts, pictures and videos are placed freely (each with
 * every setting a layer has, in the inspector beside it) and the blocks are moved, sized and coloured.
 */
export function AdsDialog() {
  const open = useStore(s => s.adsOpen)
  if (!open) return null
  return <AdsDialogInner />
}

const close = () => useStore.setState({ adsOpen: false })

function AdsDialogInner() {
  const ads = useStore(s => adBreakOf(s.doc))
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="adsTitle" onPointerDown={e => { if (e.target === e.currentTarget) close() }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <div className={'dialog ads-dialog' + (ads ? ' edit' : '') + (ads?.layout === 'custom' ? ' custom' : '')}>
        <div className="dialog-head tr-head">
          <div>
            <h3 id="adsTitle">{ads ? 'Ads' : 'Add ads'}</h3>
            <p>{!ads ? 'Ad blocks around the slide: Show ads shrinks everything (the background too) into the corner and uncovers them.'
              : ads.layout === 'custom' ? 'Lay out each ad: its own texts, pictures and videos anywhere in the blocks, with every setting a layer has. Switch between ads live; Show ads shrinks the slide to make room.'
                : 'Each ad has its own texts and pictures in the same blocks. Switch between them live; Show ads shrinks the slide to make room.'}</p>
          </div>
          <button className="btn icon ghost tr-x" onClick={close} aria-label="Close">×</button>
        </div>
        {ads ? <EditAds ads={ads} /> : <CreateAds />}
      </div>
    </div>
  )
}

/* ---------- creating ---------- */

function CreateAds() {
  const [count, setCount] = useState(3)
  const [layout, setLayout] = useState<'template' | 'custom'>('template')
  const [blockCount, setBlockN] = useState(BLOCKS.default)
  const [draw, setDraw] = useState(false)
  const hasBg = useStore(s => !!s.bg)
  const choice = (id: 'template' | 'custom', title: string, note: string) => (
    <button role="radio" aria-checked={layout === id} className={'ads-layout' + (layout === id ? ' on' : '')} onClick={() => setLayout(id)}>
      <div className={'ads-schema' + (id === 'custom' ? ' plain' : '')} aria-hidden="true">
        <i className="col" /><i className="pic" /><i className="b1" /><i className="b2" />
        {id === 'custom' ? <><i className="t1">T</i><i className="m1" /></> : <><i className="f1" /><i className="f2" /></>}
      </div>
      <b>{title}</b>
      <span>{note}</span>
    </button>
  )
  return <>
    <div className="lbl ads-lbl">Layout</div>
    <div className="ads-layouts" role="radiogroup" aria-label="Ad layout">
      {choice('template', 'Template', 'Ready-made blocks (hero art, reasons, combo, counter pick): each ad fills in their texts and pictures.')}
      {choice('custom', 'Custom', 'Plain blocks, as many as you like, that you colour, move and size: each ad gets texts, pictures and videos of its own, placed anywhere.')}
    </div>
    {layout === 'custom' && <div className="ads-create">
      <div className="lbl">Blocks</div>
      <div className="seg sm" role="radiogroup" aria-label="How the blocks start">
        <button role="radio" aria-checked={!draw} className={draw ? '' : 'on'} onClick={() => setDraw(false)}>Laid out for me</button>
        <button role="radio" aria-checked={draw} className={draw ? 'on' : ''} onClick={() => setDraw(true)}>Draw my own</button>
      </div>
      {draw
        ? <p className="help sub">No blocks to begin with: in the Ads popup (Blocks) drag on the layout to draw each one, any size and place; give it any shape (rounded, pill, slanted…), split it where you click, and drag the line between two blocks to share the space your way.</p>
        : <>
          <div className="lbl">How many blocks?</div>
          <Stepper value={blockCount} min={BLOCKS.min} max={BLOCKS.max} onChange={setBlockN} label="Number of blocks" />
          <p className="help sub">{blockCount === BLOCKS.default ? 'Eleven: the template’s places (nine down the left, two along the bottom).' : 'Laid out evenly down the left and along the bottom.'} You can change them later in the Ads popup (Blocks): draw more, split, resize, reshape.</p>
        </>}
    </div>}
    <div className="ads-create">
      <div>
        <div className="lbl">How many ads?</div>
        <Stepper value={count} min={1} max={MAX_ADS} onChange={setCount} label="Number of ads" />
        <p className="help sub">They share the blocks (each block's background yours to change); each ad gets its own {layout === 'custom' ? 'texts, pictures and videos' : 'texts and pictures'}. You can add or remove ads later.</p>
      </div>
    </div>
    <div className="dialog-foot">
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!hasBg} onClick={() => addAdBreak(count, layout, layout === 'custom' && draw ? 0 : blockCount)}>Add {count} {count === 1 ? 'ad' : 'ads'}</button>
    </div>
  </>
}

/** − [n] + kept in min…max; a typed number counts once it is done (Enter / leaving the box), so typing 20 never passes through 2 */
function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const done = () => {
    if (draft == null) return
    const v = Number(draft.replace(/\D/g, ''))
    setDraft(null)
    if (draft.trim() && Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v)))
  }
  return (
    <div className="tb-step-row">
      <button className="btn icon" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer (${label})`}>−</button>
      <input className="in mono" inputMode="numeric" value={draft ?? value} aria-label={label}
        onChange={e => setDraft(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); setDraft(null) } }} />
      <button className="btn icon" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More (${label})`}>+</button>
    </div>
  )
}

/* ---------- editing ---------- */

function EditAds({ ads }: { ads: AdBreak }) {
  return ads.layout === 'custom' ? <CustomAds ads={ads} /> : <TemplateAds ads={ads} />
}

/** The ads, to pick one: add (a copy of the picked one), reorder, remove; the one picked is renamed in place. */
function AdList({ list, sel, current, onPick }: { list: AdContent[]; sel: number; current: number; onPick: (i: number) => void }) {
  const ad = list[sel]
  const commit = useStore.getState().commit
  return (
    <div className="ads-list" role="listbox" aria-label="Ads">
      {list.map((v, i) => (
        <div key={v.id} role="option" aria-selected={i === sel} className={'ads-item' + (i === sel ? ' sel' : '')} onClick={() => onPick(i)}>
          <span className={'ads-live' + (i === current ? ' on' : '')} title={i === current ? 'In the blocks now' : ''} />
          {i === sel
            ? <input className="in" value={v.name} aria-label="Ad name" onChange={e => renameAd(i, e.target.value)} onBlur={() => commit()} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
            : <span className="ads-name">{v.name}</span>}
        </div>
      ))}
      <div className="ads-list-btns">
        <button className="btn" disabled={list.length >= MAX_ADS} onClick={() => { const i = addAd(sel); if (i >= 0) onPick(i) }} title="A new ad, copying this one's content"><Icon.plus />Add ad</button>
        <div className="mini-btns">
          <button className="btn icon" disabled={sel === 0} onClick={() => { moveAd(sel, -1); onPick(sel - 1) }} aria-label="Move up" title="Move up"><Icon.up /></button>
          <button className="btn icon" disabled={sel === list.length - 1} onClick={() => { moveAd(sel, 1); onPick(sel + 1) }} aria-label="Move down" title="Move down"><Icon.down /></button>
          <button className="btn icon danger" disabled={list.length <= 1} onClick={() => { if (confirm(`Remove "${ad.name}"?`)) { removeAd(sel); onPick(Math.max(0, sel - 1)) } }} aria-label="Remove ad" title="Remove this ad"><Icon.trash /></button>
        </div>
      </div>
    </div>
  )
}

/** Put the picked ad on screen, or in the blocks without showing the break; hide the break. */
function AdActions({ ads, ad, sel, current }: { ads: AdBreak; ad: AdContent; sel: number; current: number }) {
  return (
    <div className="ads-actions">
      {sel === current && ads.on
        ? <span className="pill manual">On screen</span>
        : <button className="btn primary" onClick={() => { switchAd(sel); setAdBreak(true) }}>Show “{ad.name}”</button>}
      {sel !== current && <button className="btn" onClick={() => switchAd(sel)} title="Put its content in the blocks without showing the ads">Switch to it</button>}
      {ads.on && <button className="btn" onClick={() => setAdBreak(false)}>Hide ads</button>}
    </div>
  )
}

function AdSpeed({ ads }: { ads: AdBreak }) {
  const commit = useStore.getState().commit
  return (
    <div className="field ads-speed">
      <div className="lbl fx"><span title="How long the slide takes to shrink or grow">Show / hide speed</span><span className="mono dim">{ads.duration.toFixed(1)} s</span></div>
      <div className="range-row"><input type="range" min={0.2} max={3} step={0.1} value={ads.duration} aria-label="Ad break speed"
        onChange={e => setAdSpeed(Number(e.target.value))} onPointerUp={() => commit()} onKeyUp={() => commit()} /></div>
    </div>
  )
}

function TemplateAds({ ads }: { ads: AdBreak }) {
  const doc = useStore(s => s.doc)
  const { list, current } = useMemo(() => adsOf(doc, ads), [doc, ads])
  const [pick, setPick] = useState(current)
  const sel = Math.min(pick, list.length - 1)
  const ad = list[sel]
  const fields = useMemo(() => adFields(doc, ads), [doc, ads])
  // the fields, block by block (the block a field sits in is its own group), in reading order: the left
  // column top to bottom, then the bottom band left to right
  const sections = useMemo(() => {
    const W = doc.width, colW = W * (1 - ads.scale)
    const out: { name: string; texts: TextLayer[]; pics: FrameLayer[]; key: number }[] = []
    for (const l of [...fields.pics, ...fields.texts]) {
      const name = (l.group && doc.groups[l.group]) || 'Other'
      let sec = out.find(x => x.name === name)
      if (!sec) {
        const x = l.x ?? 0, y = l.y ?? 0
        out.push(sec = { name, texts: [], pics: [], key: x + l.w / 2 < colW ? y : 100000 + x })
      }
      sec.key = Math.min(sec.key, (l.x ?? 0) + l.w / 2 < colW ? (l.y ?? 0) : 100000 + (l.x ?? 0))
      if (l.kind === 'frame') sec.pics.push(l)
      else sec.texts.push(l)
    }
    for (const sec of out) sec.texts.sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
    return out.sort((a, b) => a.key - b.key)
  }, [fields, doc, ads.scale])
  const textOf = (l: TextLayer) => (sel === current ? l.text : ad.texts[l.id] ?? l.text)
  const picOf = (l: FrameLayer) => (sel === current ? l.assetId : ad.pics[l.id] ?? l.assetId)
  const commit = useStore.getState().commit
  // the ad's own pictures / videos, and the one picked on the preview
  const media = useMemo(() => mediaOf(doc, ad.id), [doc, ad.id])
  const [focus, setFocus] = useState<string | null>(null)
  const focused = media.find(l => l.id === focus) ?? null
  const blocks = fields.blocks
  const [targets, setTargets] = useState<Set<string>>(() => new Set(blocks.map(b => b.id)))

  return <>
    <div className="ads-edit">
      <AdList list={list} sel={sel} current={current} onPick={setPick} />

      <div className="ads-main">
        <AdPreview i={sel} media={media} focus={focused} onFocus={setFocus} />
        <AdActions ads={ads} ad={ad} sel={sel} current={current} />
        <fieldset className="ads-sec ads-media">
          <legend>Pictures &amp; videos <span className="dim">(this ad only)</span></legend>
          <p className="help sub">Drag them anywhere on the preview (the corner resizes, a side stretches it that way only); they show only while “{ad.name}” is on. On the canvas they move like any layer.</p>
          {media.map(l => <MediaRow key={l.id} l={l} on={l.id === focus} onFocus={() => setFocus(l.id)} />)}
          <div className="mini-btns">
            <button className="btn" onClick={() => void addAdMedia(sel).then(id => id && setFocus(id))}><Icon.plus />Add picture / video</button>
            <button className="btn" onClick={() => void addAdCarousel(sel).then(id => id && setFocus(id))} title="Several pictures / videos taking turns in one box, with a transition"><Icon.plus />Add carousel</button>
          </div>
          {focused && isCarousel(focused) && <div className="ads-car"><CarouselSection l={focused} texts={false} /></div>}
        </fieldset>
        <div className="ads-fields">
          {sections.map(sec => (
            <fieldset key={sec.name} className="ads-sec">
              <legend>{sec.name}</legend>
              {sec.pics.map(l => <PicField key={l.id} name={l.name} id={picOf(l)} onPick={() => void pickAdPic(sel, l.id)} onClear={() => setAdPic(sel, l.id, '')} />)}
              {sec.texts.map(l => {
                const v = textOf(l)
                const lines = v.split('\n').length
                return (
                  <label key={l.id} className="ads-text">
                    <span>{l.name}</span>
                    {lines > 1 || v.length > 40
                      ? <textarea className="in" rows={Math.max(2, lines)} value={v} onChange={e => setAdText(sel, l.id, e.target.value)} onBlur={() => commit()} />
                      : <input className="in" value={v} onChange={e => setAdText(sel, l.id, e.target.value)} onBlur={() => commit()} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />}
                  </label>
                )
              })}
            </fieldset>
          ))}
        </div>
        <BlockPaint blocks={blocks} targets={targets} onTargets={setTargets} />
        <AdBlocks group={ads.group} />
        <AdSpeed ads={ads} />
      </div>
    </div>
    <div className="dialog-foot"><button className="btn primary" onClick={close}>Done</button></div>
  </>
}

function PicField({ name, id, onPick, onClear }: { name: string; id: string; onPick: () => void; onClear: () => void }) {
  const url = useStore(s => (id ? s.assets[id]?.url : undefined))
  return (
    <div className="ads-pic">
      <span>{name}</span>
      <button className="ads-thumb" onClick={onPick} title={url ? 'Change picture' : 'Choose picture'}>{url ? <img src={url} alt="" /> : <Icon.plus />}</button>
      {url && <button className="linkbtn" onClick={onClear}>Remove</button>}
    </div>
  )
}

/** the size handles: the corner (proportions kept unless the layer is set free; Shift flips it), the sides (that way only) */
type SizeHandle = 'se' | 'e' | 'w' | 's' | 'n'
/** the handles of box `b` and where they sit (a text has no top / bottom ones: its height follows its lines) */
function handlesOf(b: Rect, text: boolean): [SizeHandle, number, number][] {
  const mx = b.x + b.w / 2, my = b.y + b.h / 2
  const out: [SizeHandle, number, number][] = [['se', b.x + b.w, b.y + b.h], ['e', b.x + b.w, my], ['w', b.x, my]]
  if (!text) out.push(['s', mx, b.y + b.h], ['n', mx, b.y])
  return out
}
/** the handle of box `b` under point `p` (within `tol`), the corner first */
function handleAt(b: Rect, p: { x: number; y: number }, tol: number, text: boolean): SizeHandle | null {
  for (const [h, x, y] of handlesOf(b, text)) if (Math.abs(p.x - x) < tol && Math.abs(p.y - y) < tol) return h
  return null
}
const handleCursor = (h: SizeHandle) => (h === 'se' ? 'nwse-resize' : h === 'e' || h === 'w' ? 'ew-resize' : 'ns-resize')
/** box `b` sized by side handle `h` (not the corner) by (dx, dy): that way only, at least `min`, kept inside W × H */
function sideSize(b: Rect, h: Exclude<SizeHandle, 'se'>, dx: number, dy: number, W: number, H: number, min: number): Rect {
  const { x, y, w, h: bh } = b
  if (h === 'e') return { x, y, w: Math.min(W - x, Math.max(min, w + dx)), h: bh }
  if (h === 's') return { x, y, w, h: Math.min(H - y, Math.max(min, bh + dy)) }
  if (h === 'w') { const nx = Math.max(0, Math.min(x + w - min, x + dx)); return { x: nx, y, w: x + w - nx, h: bh } }
  const ny = Math.max(0, Math.min(y + bh - min, y + dy))
  return { x, y: ny, w, h: y + bh - ny }
}

/** One of an ad's pictures / videos: its size (proportions kept, around its centre) and remove. */
function MediaRow({ l, on, onFocus }: { l: ImageLayer; on: boolean; onFocus: () => void }) {
  const asset = useStore(s => s.assets[l.assetId])
  const W = useStore(s => s.doc.width)
  const { setLayer } = useStore.getState()
  // the size from where the slider was grabbed (a carousel's texts on its picture size with it)
  const from = useRef<{ box: { x: number; y: number; w: number; h: number }; riders: TextLayer[] } | null>(null)
  const resize = (w: number) => {
    const h = Math.max(1, Math.round(w * l.h / l.w))
    const x = layerX(l, W), y = layerY(l, useStore.getState().doc.height)
    from.current ??= { box: { x, y, w: l.w, h: l.h }, riders: ridersOf(l.id) }
    setLayer(l.id, { w, h, x: Math.round(x + (l.w - w) / 2), y: Math.round(y + (l.h - h) / 2) })
    followBox(l.id, from.current.box, from.current.riders)
  }
  const commit = () => { from.current = null; useStore.getState().commit() }
  return (
    <div className={'ads-pic ads-mrow' + (on ? ' on' : '')} onPointerDown={onFocus}>
      <span className="ads-thumb">{asset ? <img src={asset.url} alt="" /> : null}</span>
      <span className="ads-mname" title={l.name}>{l.name}<span className="dim"> · {isCarousel(l) ? `Carousel, ${l.carousel.items.length}` : assetLabel(asset)}</span></span>
      <input type="range" min={16} max={W} step={1} value={Math.min(W, l.w)} aria-label={`${l.name} size`}
        onChange={e => resize(Number(e.target.value))} onPointerUp={() => commit()} onKeyUp={() => commit()} />
      <button className="btn icon danger" onClick={() => removeAdMedia(l.id)} aria-label={`Remove ${l.name}`} title="Remove"><Icon.trash /></button>
    </div>
  )
}

/**
 * Ad `i` on screen (the break shown, its content in the blocks), drawn small. Redrawn once per change,
 * on the next frame, so typing never waits for it; the stage's own drawing is untouched. The ad's own
 * pictures / videos are dragged on it (the corner of the picked one resizes it, proportions kept; a side
 * stretches it that way only).
 */
function AdPreview({ i, media, focus, onFocus }: { i: number; media: ImageLayer[]; focus: ImageLayer | null; onFocus: (id: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const doc = useStore(s => s.doc)
  const bg = useStore(s => s.bg)
  const assets = useStore(s => s.assets)
  const drag = useRef<{ id: string; mode: 'move' | SizeHandle; px: number; py: number; x: number; y: number; w: number; h: number; riders: TextLayer[] } | null>(null)
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const c = ref.current
      const ctx = c?.getContext('2d')
      if (!c || !ctx) return
      const k = c.width / doc.width
      c.height = Math.round(doc.height * k)
      ctx.setTransform(k, 0, 0, k, 0, 0)
      const src = !bg ? null : bg.kind === 'image' ? bg.img : bg.kind === 'video' ? bg.video : null
      drawScene(ctx, { ...docShowing(doc, i), weather: null }, src, assets, { instantMarks: true, carouselPin: focus ? [focus.id] : undefined })
      if (focus) {
        // the picked one: its box and the size handles
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        const x = layerX(focus, doc.width) * k, y = layerY(focus, doc.height) * k, w = focus.w * k, h = focus.h * k
        ctx.strokeStyle = '#4da3ff'; ctx.lineWidth = 1.5
        ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h))
        ctx.fillStyle = '#ffffff'
        for (const [hd, hx, hy] of handlesOf({ x, y, w, h }, false)) { const s = hd === 'se' ? 5 : 4; ctx.fillRect(hx - s, hy - s, s * 2, s * 2); ctx.strokeRect(hx - s, hy - s, s * 2, s * 2) }
      }
    })
    return () => cancelAnimationFrame(raf)
  }, [doc, bg, assets, i, focus])
  // canvas pixels → slide pixels
  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) * doc.width / r.width, y: (e.clientY - r.top) * doc.width / r.width, px: doc.width / r.width }
  }
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = at(e)
    const box = (l: ImageLayer) => ({ x: layerX(l, doc.width), y: layerY(l, doc.height), w: l.w, h: l.h })
    // the picked one's handles first, then the top-most picture under the pointer
    let hit: ImageLayer | undefined, mode: 'move' | SizeHandle = 'move'
    const hd = focus && handleAt(box(focus), p, 9 * p.px, false)
    if (focus && hd) { hit = focus; mode = hd }
    hit ??= media.find(l => { const b = box(l); return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h })
    onFocus(hit?.id ?? null)
    if (!hit) return
    e.currentTarget.setPointerCapture(e.pointerId)
    // (a carousel's texts on its picture go along)
    drag.current = { id: hit.id, mode, px: p.x, py: p.y, ...box(hit), riders: ridersOf(hit.id) }
  }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current
    const p = at(e)
    if (!d) {
      // the handle to grab shows by the pointer
      const hd = focus && handleAt({ x: layerX(focus, doc.width), y: layerY(focus, doc.height), w: focus.w, h: focus.h }, p, 9 * p.px, false)
      const cur = hd ? handleCursor(hd) : ''
      if (e.currentTarget.style.cursor !== cur) e.currentTarget.style.cursor = cur
      return
    }
    const dx = p.x - d.px, dy = p.y - d.py
    if (d.mode === 'move') useStore.getState().setLayer(d.id, { x: Math.round(d.x + dx), y: Math.round(d.y + dy) })
    else if (d.mode !== 'se') {
      // a side: that way only
      const r = sideSize(d, d.mode, dx, dy, Infinity, Infinity, 16)
      useStore.getState().setLayer(d.id, { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) })
    } else {
      // proportions kept: follow whichever way the corner went further
      const k = Math.max(16 / d.w, Math.max((d.w + dx) / d.w, (d.h + dy) / d.h))
      useStore.getState().setLayer(d.id, { w: Math.max(1, Math.round(d.w * k)), h: Math.max(1, Math.round(d.h * k)) })
    }
    followBox(d.id, d, d.riders)
  }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    useStore.getState().commit()
  }
  return <canvas ref={ref} className={'ads-preview' + (media.length ? ' movable' : '')} width={640} aria-label="Preview of this ad on screen"
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
}

/** Each block's background, for all ads: a two-colour gradient or a picture covering it. */
export function AdBlocks({ group }: { group: string }) {
  const blocks = useStore(useShallow(s => s.doc.layers.filter((l): l is ShapeLayer => l.kind === 'shape' && !!l.block && inGroup(s.doc, l, group))))
  if (!blocks.length) return null
  const { setLayer, commit, putLayers } = useStore.getState()
  const list = [...blocks].reverse()
  return (
    <fieldset className="ads-sec adblocks">
      <legend>Block backgrounds <span className="dim">(all ads)</span></legend>
      <div className="mini-btns">
        <button className="btn" onClick={() => { putLayers(blocks.map(l => ({ ...l, paint: 'linear' as const, ...ICE(l) }))); commit() }} title="Every block back to the ice blue gradient">All ice blue</button>
      </div>
      {list.map(l => (
        <div key={l.id} className="adblock">
          <span className="adblock-name">{l.block}</span>
          <div className="seg sm">
            <button className={l.paint !== 'image' ? 'on' : ''} onClick={() => { setLayer(l.id, { paint: 'linear' }); commit() }}>Gradient</button>
            <button className={l.paint === 'image' ? 'on' : ''} onClick={() => (l.img ? (setLayer(l.id, { paint: 'image' }), commit()) : void pickShapeImage(l.id))}>Image</button>
          </div>
          {l.paint === 'image'
            ? <button className="btn sm" onClick={() => void pickShapeImage(l.id)}>{l.img ? 'Change…' : 'Choose…'}</button>
            : <span className="key-color">
              <Swatch label={`${l.block} colour 1`} value={l.c1} onChange={c1 => setLayer(l.id, { c1 })} />
              <Swatch label={`${l.block} colour 2`} value={l.c2} onChange={c2 => setLayer(l.id, { c2 })} />
            </span>}
        </div>
      ))}
    </fieldset>
  )
}

/** the ice blue gradient a block starts with (lighter for the title bars) */
const ICE = (l: ShapeLayer) => (l.block?.endsWith(' title') ? { c1: '#3a9bd9', c2: '#8fdcff', angle: 0 } : { c1: '#0e2f52', c2: '#2c7fb8', angle: 90 })

/* ---------- block colours (Block 1…11) ---------- */

/**
 * One colour for any of the blocks: tick the blocks (1…11, in reading order: down the column, then
 * along the bottom), and the colours picked go on all of them at once, as they are picked.
 */
function BlockPaint({ blocks, targets, onTargets, onHover }: { blocks: ShapeLayer[]; targets: Set<string>; onTargets: (t: Set<string>) => void; onHover?: (id: string | null) => void }) {
  const assets = useStore(s => s.assets)
  if (!blocks.length) return null
  const on = blocks.filter(b => targets.has(b.id))
  const first = on[0] ?? blocks[0]
  const ids = on.map(b => b.id)
  const set = (patch: Parameters<typeof paintBlocks>[1], commit = false) => paintBlocks(ids, patch, commit)
  const gradient = first.paint === 'linear' || first.paint === 'radial'
  const picture = first.paint === 'image'
  const picUrl = (b: ShapeLayer) => (b.paint === 'image' && b.img ? assets[b.img]?.url : undefined)
  // a picture already in the ticked blocks is reused when switching back to Picture; else one is picked
  const usePicture = () => { const img = on.find(b => b.img && assets[b.img])?.img; if (img) set({ paint: 'image', img } as never, true); else void pickShapeImage(ids) }
  const toggle = (id: string) => { const t = new Set(targets); if (t.has(id)) t.delete(id); else t.add(id); onTargets(t) }
  return (
    <fieldset className="ads-sec blockpaint">
      <legend>Block backgrounds <span className="dim">(all ads)</span></legend>
      <div className="bp-chips" role="group" aria-label="Blocks to colour">
        {blocks.map((b, n) => (
          <button key={b.id} className={'bp-chip' + (targets.has(b.id) ? ' on' : '')} aria-pressed={targets.has(b.id)} title={b.block}
            style={{ background: b.paint === 'solid' ? b.c1 : b.paint === 'image' ? (picUrl(b) ? `center / cover url("${picUrl(b)}")` : undefined) : `linear-gradient(135deg, ${b.c1}, ${b.c2})` }}
            onClick={() => toggle(b.id)} onPointerEnter={() => onHover?.(b.id)} onPointerLeave={() => onHover?.(null)}>{n + 1}</button>
        ))}
        <button className="linkbtn" onClick={() => onTargets(new Set(blocks.map(b => b.id)))}>All</button>
        <button className="linkbtn" onClick={() => onTargets(new Set())}>None</button>
      </div>
      {on.length ? <div className="bp-row">
        <div className="seg sm">
          <button className={!gradient && !picture ? 'on' : ''} onClick={() => set({ paint: 'solid' }, true)}>Solid</button>
          <button className={gradient ? 'on' : ''} onClick={() => set({ paint: 'linear' }, true)}>Gradient</button>
          <button className={picture ? 'on' : ''} onClick={usePicture} title="A picture covering each ticked block">Picture</button>
        </div>
        {picture ? <span className="bp-pic">
          <span className="ads-thumb">{picUrl(first) ? <img src={picUrl(first)} alt="" /> : <Icon.image />}</span>
          <button className="btn sm" onClick={() => void pickShapeImage(ids)}>{picUrl(first) ? 'Change…' : 'Choose…'}</button>
          <ImageFitSeg value={first.imgFit} onChange={imgFit => set({ imgFit }, true)} />
        </span> : <span className="key-color">
          <Swatch label="Block colour 1" value={first.c1} onChange={c1 => set(first.paint === 'linear' || first.paint === 'radial' || first.paint === 'solid' ? { c1 } : { c1, paint: 'solid' })} />
          {gradient && <Swatch label="Block colour 2" value={first.c2} onChange={c2 => set({ c2 })} />}
        </span>}
        {gradient && <label className="bp-range" title="Gradient direction">
          <span>Angle</span>
          <input type="range" min={0} max={360} step={5} value={first.angle} aria-label="Gradient angle"
            onChange={e => set({ angle: Number(e.target.value) })} onPointerUp={() => useStore.getState().commit()} onKeyUp={() => useStore.getState().commit()} />
        </label>}
        <label className="bp-range" title="How see-through the blocks are">
          <span>Opacity</span>
          <input type="range" min={0} max={1} step={0.05} value={first.opacity} aria-label="Block opacity"
            onChange={e => set({ opacity: Number(e.target.value) })} onPointerUp={() => useStore.getState().commit()} onKeyUp={() => useStore.getState().commit()} />
        </label>
      </div> : <p className="help sub">Tick the blocks to colour.</p>}
      <p className="help sub">{on.length === blocks.length ? 'Every block' : `${on.length} of ${blocks.length} blocks`} take{on.length === 1 ? 's' : ''} the colours (or the picture, cropped to cover each) as you pick them.</p>
    </fieldset>
  )
}

/**
 * How big the ad area is (the column's width and the band's height, as a share of the slide): the
 * picture shrinks less or more, and the blocks and the ads' texts / media follow. Worked out from the
 * project as it was when the slider was grabbed, so dragging back and forth never drifts.
 */
function AdArea({ ads }: { ads: AdBreak }) {
  const origin = useRef<Doc | null>(null)
  const pct = Math.round((1 - ads.scale) * 100)
  const start = () => { origin.current ??= useStore.getState().doc }
  const end = () => { if (origin.current) { origin.current = null; useStore.getState().commit() } }
  return (
    <div className="field ads-speed ads-area">
      <div className="lbl fx"><span title="The left column's width and the bottom band's height, as a share of the slide">Ad area</span><span className="mono dim">{pct}%</span></div>
      <div className="range-row"><input type="range" min={Math.round((1 - AD_SCALE.max) * 100)} max={Math.round((1 - AD_SCALE.min) * 100)} step={1} value={pct} aria-label="Ad area size"
        onPointerDown={start} onKeyDown={start}
        onChange={e => resizeAdArea(origin.current ?? useStore.getState().doc, 1 - Number(e.target.value) / 100)} onPointerUp={end} onKeyUp={end} onBlur={end} /></div>
    </div>
  )
}

/* ---------- custom layout ---------- */

function CustomAds({ ads }: { ads: AdBreak }) {
  const doc = useStore(s => s.doc)
  const { list, current } = useMemo(() => adsOf(doc, ads), [doc, ads])
  const [pick, setPick] = useState(current)
  const sel = Math.min(pick, list.length - 1)
  const ad = list[sel]
  const items = useMemo(() => itemsOf(doc, ad.id), [doc, ad.id])
  const blocks = useMemo(() => adBlocks(doc), [doc])
  // no block yet (Draw my own): straight to drawing them
  const [mode, setMode] = useState<'items' | 'blocks'>(() => (blocks.length ? 'items' : 'blocks'))
  const [tool, setTool] = useState<BlockTool>(() => (blocks.length ? 'pick' : 'draw'))
  const [targets, setTargets] = useState<Set<string>>(() => new Set(blocks.map(b => b.id)))
  const [hover, setHover] = useState<string | null>(null)
  // the picked layer is the editor's own selection, so Delete, Ctrl+D, arrows and undo work on it too
  const picked = useStore(s => (s.sel.length === 1 ? s.doc.layers.find(l => l.id === s.sel[0]) ?? null : null))
  const movable: Layer[] = mode === 'items' ? items : blocks
  const focus = picked && movable.some(l => l.id === picked.id) ? picked : null
  const choose = (id: string | null) => useStore.getState().select(id ? [id] : null)
  const pickAd = (i: number) => { setPick(i); choose(null) }
  const pickMode = (m: 'items' | 'blocks') => { setMode(m); setTool('pick'); choose(null) }
  const toolBtn = (t: BlockTool) => setTool(tool === t ? 'pick' : t)
  // a block drawn or split off gets painted with the others
  const added = (id: string) => setTargets(t => new Set(t).add(id))
  const add = (id: string | null) => { if (id) { setMode('items'); choose(id) } }

  return <>
    <div className="ads-edit custom">
      <AdList list={list} sel={sel} current={current} onPick={pickAd} />

      <div className="ads-main">
        <div className="ads-tools">
          <div className="seg sm" role="tablist" aria-label="What the canvas moves">
            <button role="tab" aria-selected={mode === 'items'} className={mode === 'items' ? 'on' : ''} onClick={() => pickMode('items')} title="Move and size this ad's texts, pictures and videos">Texts &amp; media</button>
            <button role="tab" aria-selected={mode === 'blocks'} className={mode === 'blocks' ? 'on' : ''} onClick={() => pickMode('blocks')} title="Move and size the blocks (shared by every ad)">Blocks</button>
          </div>
          {mode === 'blocks' && <>
            <button className={'btn' + (tool === 'draw' ? ' on' : '')} aria-pressed={tool === 'draw'} disabled={blocks.length >= BLOCKS.max} onClick={() => toolBtn('draw')} title="Drag on the layout to draw a new block (dragging on an empty spot always draws one)"><Icon.plus />Draw block</button>
            <button className={'btn' + (tool === 'split' ? ' on' : '')} aria-pressed={tool === 'split'} disabled={!blocks.length || blocks.length >= BLOCKS.max} onClick={() => toolBtn('split')} title="Click a block where it should be cut in two (Shift: the other way)">Split</button>
            <button className="btn danger" disabled={!focus} onClick={() => focus && removeBlock(focus.id)} title={focus ? 'Remove the picked block (a neighbour grows into its place)' : 'Pick a block on the canvas first'}><Icon.trash />Remove</button>
          </>}
          {mode === 'blocks' && <label className="ads-bcount" title="How many blocks: changing it lays them all out again evenly (colours are kept)">
            <span>How many</span>
            <Stepper value={blocks.length} min={BLOCKS.min} max={BLOCKS.max} label="Number of blocks"
              onChange={n => { if (n === blocks.length) return; setBlockCount(n); setTargets(new Set(adBlocks(useStore.getState().doc).map(b => b.id))) }} />
          </label>}
          <span className="grow" />
          {mode === 'items' && <>
            <button className="btn" onClick={() => add(addAdText(sel))}><Icon.plus />Text</button>
            <button className="btn" onClick={() => void addAdMedia(sel).then(add)}><Icon.plus />Picture / video</button>
            <button className="btn" onClick={() => void addAdCarousel(sel).then(add)} title="Several pictures / videos taking turns in one box, with a transition"><Icon.plus />Carousel</button>
          </>}
        </div>
        <LayoutCanvas i={sel} adId={ad.id} movable={movable} focus={focus} onFocus={choose} numbers={mode === 'blocks' ? blocks : null} hover={hover} area={mode === 'blocks'}
          tool={mode === 'blocks' ? tool : 'pick'} onTool={setTool} onAdded={added} />
        <p className="help sub ads-hint">{mode === 'items'
          ? 'Drag to move, the corner to size (a text’s corner scales its letters too), a side to stretch it that way only. Snaps to the blocks and the other items; hold Alt to place freely. Arrows nudge, Delete removes, Ctrl+D duplicates.'
          : tool === 'draw' ? 'Drag on the layout to draw a block (it snaps to the other blocks’ edges; hold Alt to draw freely). Its shape, outline and glow are in the panel on the right.'
          : tool === 'split' ? 'Click a block where to cut it: the line shows where (it snaps to the middle and to the other blocks’ edges). Shift cuts the other way.'
          : 'Drag a block to move it, its corner to size it, the line between two blocks to share their space; drag on an empty spot to draw a new one. Pick a block for its shape (rounded, pill, slanted…) on the right. The picture’s edge (or the Ad area slider) sizes the whole ad area. How many lays them all out again evenly, colours kept.'}</p>
        <AdActions ads={ads} ad={ad} sel={sel} current={current} />
        <fieldset className="ads-sec ads-items">
          <legend>{ad.name}: texts &amp; media <span className="dim">(top first)</span></legend>
          {items.length ? items.map((l, n) => <ItemRow key={l.id} l={l} on={focus?.id === l.id} first={n === 0} last={n === items.length - 1}
            onPick={() => { setMode('items'); choose(l.id) }} />)
            : <p className="help sub">Nothing yet: add a text, a picture or a video. Each one shows only while “{ad.name}” is on.</p>}
        </fieldset>
        <AdArea ads={ads} />
        <BlockPaint blocks={blocks} targets={targets} onTargets={setTargets} onHover={setHover} />
        <AdSpeed ads={ads} />
      </div>

      <div className="ads-insp scroll">
        <InPopup.Provider value={true}>
          {focus ? <LayerInspector l={focus} /> : <div className="ads-insp-empty">
            <Icon.file />
            <p>{mode === 'blocks' ? 'Pick a block on the canvas for its shape, outline, glow and shadow (its background is set below, for several blocks at once).' : 'Pick a text, picture or video on the canvas (or in the list) for all its settings: font, colours, effects, animation…'}</p>
            <p className="dim">Animations play each time the ads come in, and when another ad goes on.</p>
          </div>}
        </InPopup.Provider>
      </div>
    </div>
    <div className="dialog-foot"><button className="btn primary" onClick={close}>Done</button></div>
  </>
}

/** One of the ad's texts / pictures / videos: pick it, put it over / under the others, duplicate or remove it. */
function ItemRow({ l, on, first, last, onPick }: { l: Layer; on: boolean; first: boolean; last: boolean; onPick: () => void }) {
  const url = useStore(s => (l.kind === 'image' ? s.assets[l.assetId]?.url : undefined))
  const kind = useStore(s => (l.kind === 'image' ? (isCarousel(l) ? `Carousel, ${l.carousel.items.length}` : assetLabel(s.assets[l.assetId])) : 'Text'))
  const { duplicateLayers, removeLayers, setLayer, commit } = useStore.getState()
  return (
    <div className={'ads-pic ads-mrow ads-irow' + (on ? ' on' : '')} onClick={onPick}>
      <span className="ads-thumb">{url ? <img src={url} alt="" /> : <b className="ads-t">T</b>}</span>
      <span className="ads-mname" title={l.kind === 'text' ? l.text : l.name}>{l.kind === 'text' ? l.text.split('\n')[0] || l.name : l.name}<span className="dim"> · {kind}{l.anim ? ' · animated' : ''}</span></span>
      <div className="mini-btns" onClick={e => e.stopPropagation()}>
        <button className={'btn icon ghost' + (l.visible ? '' : ' off')} onClick={() => { setLayer(l.id, { visible: !l.visible }); commit() }} aria-label={l.visible ? 'Hide' : 'Show'} title={l.visible ? 'Hide' : 'Show'}>{l.visible ? <Icon.eye /> : <Icon.eyeOff />}</button>
        <button className="btn icon ghost" disabled={first} onClick={() => moveAdItem(l.id, true)} aria-label="Bring forward" title="Over the one above"><Icon.up /></button>
        <button className="btn icon ghost" disabled={last} onClick={() => moveAdItem(l.id, false)} aria-label="Send backward" title="Under the one below"><Icon.down /></button>
        <button className="btn icon ghost" onClick={() => duplicateLayers([l.id])} aria-label="Duplicate" title="Duplicate"><Icon.copy /></button>
        <button className="btn icon ghost danger" onClick={() => removeLayers([l.id])} aria-label={`Remove ${l.name}`} title="Remove"><Icon.trash /></button>
      </div>
    </div>
  )
}

type LayoutDrag = { id: string; mode: 'move' | SizeHandle; px: number; py: number; box: Rect; size: number; kind: Layer['kind']; aspect: boolean }
/** dragging the picture's edge: the ad area's size, from the project as it was when grabbed */
type AreaDrag = { mode: 'area'; axis: 'x' | 'y'; origin: Doc }
/** drawing a new block from (x0, y0); moving the line between blocks */
type DrawDrag = { mode: 'draw'; x0: number; y0: number }
type EdgeDrag = { mode: 'edge'; edge: BlockEdge }
/** what a press does in Blocks mode: pick / move / size (and draw on an empty spot), always draw, cut a block in two */
type BlockTool = 'pick' | 'draw' | 'split'

/** `v` pulled to the nearest of `to` within `tol` (and that line, for a guide) */
function snapTo(v: number, to: number[], tol: number): [number, number | null] {
  let best: number | null = null
  for (const t of to) if (Math.abs(t - v) < tol && (best == null || Math.abs(t - v) < Math.abs(best - v))) best = t
  return best == null ? [v, null] : [best, best]
}

/**
 * The layout canvas: ad `i` on screen, big enough to work on, where its texts / media (or the blocks)
 * are dragged and sized, and blocks drawn, split and their shared edges moved. While dragging nothing is
 * written to the project: what changes is only drawn here (no re-render, no stage redraw, no live
 * publish), at most once per frame; letting go writes it in one step. The rest redraws only when
 * something changes.
 */
function LayoutCanvas({ i, adId, movable, focus, onFocus, numbers, hover, area, tool, onTool, onAdded }: {
  i: number; adId: string; movable: Layer[]; focus: Layer | null; onFocus: (id: string | null) => void; numbers: ShapeLayer[] | null; hover: string | null
  /** the picture's edge can be dragged to size the ad area (Blocks mode) */
  area: boolean
  tool: BlockTool; onTool: (t: BlockTool) => void
  /** a block was drawn / split off */
  onAdded: (id: string) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const doc = useStore(s => s.doc)
  const bg = useStore(s => s.bg)
  const assets = useStore(s => s.assets)
  const drag = useRef<LayoutDrag | AreaDrag | DrawDrag | EdgeDrag | null>(null)
  /** the whole project as the ad area being dragged would make it (drawn here only until let go) */
  const liveDoc = useRef<Doc | null>(null)
  /** the dragged layers' places / sizes so far, and the snap guides */
  const live = useRef<{ patches: Map<string, Partial<Layer>>; gx: number | null; gy: number | null } | null>(null)
  /** the block being drawn; where the Split tool would cut */
  const draft = useRef<Rect | null>(null)
  const cut = useRef<{ id: string; axis: 'x' | 'y'; at: number } | null>(null)
  const W = doc.width, H = doc.height

  const paint = () => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    // crisp on the screen, never more pixels than the slide has
    const want = Math.min(W, Math.round(c.clientWidth * (window.devicePixelRatio || 1)))
    if (want > 0 && c.width !== want) c.width = want
    const hh = Math.round(c.width * H / W)
    if (c.height !== hh) c.height = hh
    const k = c.width / W
    const lv = live.current
    let d: Doc = docShowing(liveDoc.current ?? doc, i)
    if (lv) d = { ...d, layers: d.layers.map(l => { const p = lv.patches.get(l.id); return p ? { ...l, ...p } as Layer : l }) }
    ctx.setTransform(k, 0, 0, k, 0, 0)
    const src = !bg ? null : bg.kind === 'image' ? bg.img : bg.kind === 'video' ? bg.video : null
    drawScene(ctx, { ...d, weather: null }, src, assets, { instantMarks: true, carouselPin: focus ? [focus.id] : undefined })
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const dpr = c.width / Math.max(1, c.clientWidth)
    // as drawn now (a layer being dragged, or the whole area): its place in `d`
    const rectOf = (l: Layer) => { const r = layerRect(d.layers.find(x => x.id === l.id) ?? l, W, H); return { x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k } }
    // the blocks' numbers (Blocks mode), the one hovered in the colour list
    if (numbers) {
      ctx.font = `700 ${Math.round(12 * dpr)}px system-ui, sans-serif`
      ctx.textBaseline = 'middle'; ctx.textAlign = 'center'
      numbers.forEach((b, n) => {
        const r = rectOf(b)
        ctx.setLineDash([4 * dpr, 3 * dpr]); ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = dpr
        ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.w) - 1, Math.round(r.h) - 1)
        ctx.setLineDash([])
        const s = 18 * dpr
        ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.beginPath(); ctx.arc(r.x + s * 0.7, r.y + s * 0.7, s / 2, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = '#fff'; ctx.fillText(String(n + 1), r.x + s * 0.7, r.y + s * 0.7 + 0.5)
      })
    }
    const hov = hover ? d.layers.find(l => l.id === hover) : null
    if (hov) { const r = rectOf(hov); ctx.fillStyle = 'rgba(77,163,255,.28)'; ctx.fillRect(r.x, r.y, r.w, r.h) }
    // snap guides
    if (lv) {
      ctx.strokeStyle = '#ff4fd8'; ctx.lineWidth = dpr
      if (lv.gx != null) { ctx.beginPath(); ctx.moveTo(Math.round(lv.gx * k) + 0.5, 0); ctx.lineTo(Math.round(lv.gx * k) + 0.5, c.height); ctx.stroke() }
      if (lv.gy != null) { ctx.beginPath(); ctx.moveTo(0, Math.round(lv.gy * k) + 0.5); ctx.lineTo(c.width, Math.round(lv.gy * k) + 0.5); ctx.stroke() }
    }
    if (area) {
      // the picture's edges: drag them to size the ad area
      const sc = adBreakOf(d)?.scale ?? 1, cx = Math.round(W * (1 - sc) * k) + 0.5, ty = Math.round(H * sc * k) + 0.5
      ctx.strokeStyle = drag.current?.mode === 'area' ? '#ff4fd8' : '#4da3ff'; ctx.lineWidth = 2 * dpr
      ctx.setLineDash([6 * dpr, 4 * dpr])
      ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, ty); ctx.lineTo(c.width, ty); ctx.stroke()
      ctx.setLineDash([])
      const hs = 5 * dpr
      ctx.fillStyle = '#ffffff'
      for (const [x, y] of [[cx, ty / 2], [(cx + c.width) / 2, ty], [cx, ty]]) { ctx.fillRect(x - hs, y - hs, hs * 2, hs * 2); ctx.strokeRect(x - hs, y - hs, hs * 2, hs * 2) }
    }
    // the block being drawn
    const dr = draft.current
    if (dr) {
      ctx.fillStyle = 'rgba(255,79,216,.18)'; ctx.fillRect(dr.x * k, dr.y * k, dr.w * k, dr.h * k)
      ctx.strokeStyle = '#ff4fd8'; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([5 * dpr, 3 * dpr])
      ctx.strokeRect(Math.round(dr.x * k) + 0.5, Math.round(dr.y * k) + 0.5, Math.round(dr.w * k), Math.round(dr.h * k))
      ctx.setLineDash([])
    }
    // where the Split tool cuts
    const ct = cut.current, cb = ct && d.layers.find(l => l.id === ct.id)
    if (ct && cb) {
      const r = rectOf(cb), at = Math.round(ct.at * k) + 0.5
      ctx.strokeStyle = '#ff4fd8'; ctx.lineWidth = 2 * dpr; ctx.setLineDash([6 * dpr, 4 * dpr])
      ctx.beginPath()
      if (ct.axis === 'x') { ctx.moveTo(at, r.y); ctx.lineTo(at, r.y + r.h) } else { ctx.moveTo(r.x, at); ctx.lineTo(r.x + r.w, at) }
      ctx.stroke(); ctx.setLineDash([])
    }
    if (focus) {
      // the picked one: its box and the size handles (the corner, and the sides)
      const r = rectOf(focus)
      ctx.strokeStyle = '#4da3ff'; ctx.lineWidth = 1.5 * dpr
      ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.w), Math.round(r.h))
      ctx.fillStyle = '#ffffff'
      for (const [hd, hx, hy] of handlesOf(r, focus.kind === 'text')) {
        const hs = (hd === 'se' ? 5 : 4) * dpr
        ctx.fillRect(hx - hs, hy - hs, hs * 2, hs * 2); ctx.strokeRect(hx - hs, hy - hs, hs * 2, hs * 2)
      }
    }
  }
  // the latest drawing (with this render's doc and props), asked for at most once per frame
  const paintRef = useRef(paint)
  useLayoutEffect(() => { paintRef.current = paint })
  const queued = useRef(0)
  const schedule = () => { if (!queued.current) queued.current = requestAnimationFrame(() => { queued.current = 0; paintRef.current() }) }
  useEffect(schedule, [doc, bg, assets, i, focus, numbers, hover, area])
  // a tool put away: its preview goes
  useEffect(() => { cut.current = null; schedule() }, [tool])
  useEffect(() => {
    const c = ref.current
    if (!c) return
    // resizing the popup, and fonts arriving late, redraw it
    const ro = new ResizeObserver(schedule)
    ro.observe(c)
    document.fonts.addEventListener('loadingdone', schedule)
    return () => { ro.disconnect(); document.fonts.removeEventListener('loadingdone', schedule); cancelAnimationFrame(queued.current); queued.current = 0 }
  }, [])

  // canvas pixels → slide pixels (and one screen pixel in slide pixels)
  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * W / r.width, px: W / r.width }
  }
  /** which of the picture's edges is under the pointer (Blocks mode): its left one sizes the area by width, its bottom one by height */
  const edgeAt = (p: { x: number; y: number; px: number }): 'x' | 'y' | null => {
    const sc = adBreakOf(doc)?.scale
    if (!area || tool !== 'pick' || sc == null) return null
    const cx = W * (1 - sc), ty = H * sc, near = 7 * p.px
    if (Math.abs(p.x - cx) < near && p.y < ty + near) return 'x'
    if (Math.abs(p.y - ty) < near && p.x > cx - near) return 'y'
    return null
  }
  /** the line between blocks under the pointer (Blocks mode, picking) */
  const lineAt = (p: { x: number; y: number; px: number }) => (numbers && tool === 'pick' ? blockEdgeAt(numbers, p.x, p.y, 6 * p.px) : null)
  /** the lines a drawn block / a cut / a moved edge snap to: the slide's and the ad area's edges, every other block's edges */
  const snapLines = (axis: 'x' | 'y', skip: (id: string) => boolean = () => false) => {
    const sc = adBreakOf(doc)?.scale ?? 1
    const out = axis === 'x' ? [0, W, W * (1 - sc)] : [0, H, H * sc]
    for (const b of numbers ?? []) if (!skip(b.id)) {
      const a = axis === 'x' ? b.x ?? 0 : b.y ?? 0, s = axis === 'x' ? b.w : b.h
      out.push(a, a + s)
    }
    return out
  }
  /** where the Split tool would cut the block under the pointer: across its longer side (Shift: the other way), snapped to its middle and the other blocks' edges */
  const cutAt = (p: { x: number; y: number; px: number }, shift: boolean) => {
    const b = numbers?.find(l => l.visible && !l.locked && (() => { const r = layerRect(l, W, H); return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h })())
    if (!b) return null
    const r = layerRect(b, W, H)
    const axis: 'x' | 'y' = (r.h >= r.w) !== shift ? 'y' : 'x'
    const lo = axis === 'x' ? r.x : r.y, len = axis === 'x' ? r.w : r.h, keep = Math.min(8, len / 4)
    const [v] = snapTo(axis === 'x' ? p.x : p.y, [lo + len / 2, ...snapLines(axis, id => id === b.id)], 6 * p.px)
    return { id: b.id, axis, at: Math.round(Math.min(lo + len - keep, Math.max(lo + keep, v))) }
  }
  /** the picked one's size handle under the pointer (picking) */
  const focusHandle = (p: { x: number; y: number; px: number }) => (tool === 'pick' && focus ? handleAt(layerRect(focus, W, H), p, 10 * p.px, focus.kind === 'text') : null)
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    const p = at(e)
    const onHandle = focusHandle(p)
    const edge = onHandle ? null : edgeAt(p)
    if (edge) {
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { mode: 'area', axis: edge, origin: doc }
      schedule()
      return
    }
    if (tool === 'split') {
      const ct = cutAt(p, e.shiftKey)
      cut.current = null
      if (!ct) return
      const id = splitBlock(ct.id, { axis: ct.axis, at: ct.at })
      if (id) { onAdded(id); onTool('pick') }
      return
    }
    const line = onHandle ? null : lineAt(p)
    if (line) {
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { mode: 'edge', edge: line }
      return
    }
    const inside = (l: Layer) => { const b = layerRect(l, W, H); return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h }
    let hit: Layer | undefined, mode: 'move' | SizeHandle = 'move'
    // the picked one's handles first, then the top-most under the pointer (a hidden one cannot be grabbed)
    if (onHandle) { hit = focus!; mode = onHandle }
    // (a carousel's text only while its picture is the one shown)
    if (tool === 'pick') hit ??= movable.find(l => l.visible && inside(l) && !carTextOff(doc, l, focus ? [focus.id] : []))
    // Blocks mode: the Draw tool, or an empty spot, draws a new block
    if (!hit && numbers) {
      onFocus(null)
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { mode: 'draw', x0: p.x, y0: p.y }
      return
    }
    onFocus(hit?.id ?? null)
    if (!hit) return
    if (hit.locked) { useStore.getState().showToast('This layer is locked. Unlock it in its settings to move it.'); return }
    e.currentTarget.setPointerCapture(e.pointerId)
    const aspect = hit.kind === 'image' ? hit.lockAspect !== e.shiftKey : hit.kind === 'shape' ? e.shiftKey !== hit.lockAspect : true
    drag.current = { id: hit.id, mode, px: p.x, py: p.y, box: layerRect(hit, W, H), size: hit.kind === 'text' ? hit.size : 0, kind: hit.kind, aspect }
  }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current
    const el = e.currentTarget
    const cursor = (cur: string) => { if (el.style.cursor !== cur) el.style.cursor = cur }
    if (!d) {
      const p = at(e)
      if (tool === 'split') {
        // the cut follows the pointer
        const ct = cutAt(p, e.shiftKey), was = cut.current
        cursor(ct ? (ct.axis === 'x' ? 'col-resize' : 'row-resize') : 'not-allowed')
        if (ct?.id !== was?.id || ct?.at !== was?.at || ct?.axis !== was?.axis) { cut.current = ct; schedule() }
        return
      }
      if (tool === 'draw') return cursor('crosshair')
      // the handle / edge / line to grab shows by the pointer
      const hd = focusHandle(p)
      if (hd) return cursor(handleCursor(hd))
      const edge = edgeAt(p), line = edge ? null : lineAt(p)
      const ax = edge ?? line?.axis
      return cursor(ax === 'x' ? 'ew-resize' : ax === 'y' ? 'ns-resize' : '')
    }
    const p = at(e)
    if (d.mode === 'area') {
      const sc = d.axis === 'x' ? 1 - p.x / W : p.y / H
      liveDoc.current = withAdArea(d.origin, Math.min(AD_SCALE.max, Math.max(AD_SCALE.min, Math.round(sc * 100) / 100)))
      schedule()
      return
    }
    if (d.mode === 'draw') {
      // from where it was grabbed to the pointer, on the slide, its moving corner snapped to the other blocks
      let x1 = Math.min(W, Math.max(0, p.x)), y1 = Math.min(H, Math.max(0, p.y)), gx: number | null = null, gy: number | null = null
      let x0 = d.x0, y0 = d.y0
      if (!e.altKey) {
        const tol = 6 * p.px
        ;[x0] = snapTo(x0, snapLines('x'), tol); [y0] = snapTo(y0, snapLines('y'), tol)
        ;[x1, gx] = snapTo(x1, snapLines('x'), tol); [y1, gy] = snapTo(y1, snapLines('y'), tol)
      }
      draft.current = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
      live.current = { patches: new Map(), gx, gy }
      schedule()
      return
    }
    if (d.mode === 'edge') {
      // the line between blocks: all of them on it follow, snapped to the other blocks' edges
      const moving = new Set([...d.edge.starts, ...d.edge.ends])
      let [v, g] = [d.edge.axis === 'x' ? p.x : p.y, null as number | null]
      if (!e.altKey) [v, g] = snapTo(v, snapLines(d.edge.axis, id => moving.has(id)), 6 * p.px)
      const patches = edgePatches(numbers ?? [], d.edge, v) as Map<string, Partial<Layer>>
      live.current = { patches, gx: d.edge.axis === 'x' ? g : null, gy: d.edge.axis === 'y' ? g : null }
      schedule()
      return
    }
    const dx = p.x - d.px, dy = p.y - d.py
    const { x, y, w, h } = d.box
    let patch: Partial<Layer>, gx: number | null = null, gy: number | null = null
    if (d.mode === 'move') {
      let nx = x + dx, ny = y + dy
      if (!e.altKey) {
        // snap to the blocks and this ad's other items (not to other ads' things, which are not on)
        const near = docShowing(doc, i)
        const ads = adBreakOf(near)!
        const snapDoc = { ...near, layers: near.layers.filter(l => inGroup(near, l, ads.group) && (!l.ad || l.ad === adId)) }
        const sn = snapMove({ x: nx, y: ny, w, h }, new Set([d.id]), snapDoc, 6 * p.px)
        nx = sn.x; ny = sn.y; gx = sn.gx; gy = sn.gy
      }
      // kept on the slide: inside the ad break's space
      nx = Math.min(W - Math.min(w, W), Math.max(0, nx)); ny = Math.min(H - Math.min(h, H), Math.max(0, ny))
      patch = { x: Math.round(nx), y: Math.round(ny) }
    } else if (d.mode !== 'se') {
      // a side: that way only (a text's: its width, the letters keep their size)
      const r = sideSize(d.box, d.mode, dx, dy, W, H, d.kind === 'text' ? 20 : 8)
      patch = d.kind === 'text'
        ? { x: Math.round(r.x), y: Math.round(y), w: Math.round(r.w) }
        : { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) } as Partial<Layer>
    } else if (d.kind === 'text') {
      // a text's corner scales it: its width and its letters together
      const k = Math.min((W - x) / w, Math.max(0.1, (w + dx) / w))
      patch = { x: Math.round(x), y: Math.round(y), w: Math.max(20, Math.round(w * k)), size: Math.max(6, Math.round(d.size * k)) }
    } else {
      let nw = Math.max(8, w + dx), nh = Math.max(8, h + dy)
      if (d.aspect) { const k = Math.max(8 / w, Math.max(nw / w, nh / h)); nw = w * k; nh = h * k }
      const fit = Math.min(1, (W - x) / nw, (H - y) / nh)
      if (d.aspect) { nw *= fit; nh *= fit } else { nw = Math.min(nw, W - x); nh = Math.min(nh, H - y) }
      patch = { x: Math.round(x), y: Math.round(y), w: Math.max(1, Math.round(nw)), h: Math.max(1, Math.round(nh)) } as Partial<Layer>
    }
    const patches = new Map<string, Partial<Layer>>([[d.id, patch]])
    // a carousel's picture takes its texts along (the ones on the picture shown), sized with it
    const car = doc.layers.find(l => l.id === d.id)
    if (car && isCarousel(car)) {
      const to = { x: patch.x ?? x, y: patch.y ?? y, w: (patch as Partial<ImageLayer>).w ?? w, h: (patch as Partial<ImageLayer>).h ?? h }
      for (const t of fitRiders(carRiders(doc, car, [car.id]), d.box, to, W, H)) patches.set(t.id, { x: t.x, y: t.y, w: t.w, size: t.size, track: t.track, strokeW: t.strokeW, glowB: t.glowB })
    }
    live.current = { patches, gx, gy }
    schedule()
  }
  const up = () => {
    const d = drag.current, lv = live.current, dr = draft.current
    drag.current = null
    live.current = null
    draft.current = null
    if (!d) return
    if (d.mode === 'area') {
      const next = liveDoc.current
      liveDoc.current = null
      if (next?.ads) resizeAdArea(d.origin, next.ads.scale, true)
      schedule()
      return
    }
    if (d.mode === 'draw') {
      // a click (or a sliver) draws nothing
      const id = dr && dr.w >= 12 && dr.h >= 12 ? addBlock(dr) : null
      if (id) { onAdded(id); if (tool === 'draw') onTool('pick') }
      schedule()
      return
    }
    if (lv?.patches.size) {
      const s = useStore.getState()
      s.putLayers(s.doc.layers.flatMap(l => { const p = lv.patches.get(l.id); return p ? [{ ...l, ...p } as Layer] : [] }))
      s.commit()
    }
    schedule()
  }
  // double-click a text: straight to typing it in the inspector
  const dbl = () => { if (focus?.kind === 'text') document.querySelector<HTMLTextAreaElement>('.ads-insp textarea')?.focus() }
  return <canvas ref={ref} className="ads-preview ads-layout-canvas" style={{ aspectRatio: `${W} / ${H}` }} aria-label="Layout of this ad: drag to move, the corner to size"
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={dbl}
    onPointerLeave={() => { if (cut.current) { cut.current = null; schedule() } }} />
}
