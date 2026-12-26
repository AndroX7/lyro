import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '../store'
import type { AdBreak, FrameLayer, ImageLayer, ShapeLayer, TextLayer } from '../types'
import { Swatch } from './Inspector'
import { Icon } from './icons'
import { adBreakOf } from '../lib/ads'
import { MAX_ADS, addAd, addAdMedia, adFields, adsOf, docShowing, mediaOf, moveAd, pickAdPic, removeAd, removeAdMedia, renameAd, setAdPic, setAdText, switchAd } from '../lib/adContent'
import { addAdBreak, pickShapeImage, setAdBreak, setAdSpeed } from '../lib/gameSet'
import { drawScene } from '../lib/render'
import { inGroup } from '../lib/groups'
import { layerX, layerY } from '../lib/geometry'
import { assetLabel } from '../lib/media'

/**
 * The Ads popup: creating the ad break (how many ads), then editing it: the list of ads (add, copy,
 * rename, reorder, remove, put on screen), each ad's texts and pictures block by block with a live
 * preview of it on screen, and the blocks' backgrounds (shared by all ads).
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
      <div className={'dialog ads-dialog' + (ads ? ' edit' : '')}>
        <div className="dialog-head tr-head">
          <div>
            <h3 id="adsTitle">{ads ? 'Ads' : 'Add ads'}</h3>
            <p>{ads ? 'Each ad has its own texts and pictures in the same blocks. Switch between them live; Show ads shrinks the slide to make room.' : 'Ad blocks around the slide: Show ads shrinks everything (the background too) into the corner and uncovers them.'}</p>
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
  const hasBg = useStore(s => !!s.bg)
  return <>
    <div className="ads-create">
      <div className="ads-schema" aria-hidden="true"><i className="col" /><i className="pic" /><i className="b1" /><i className="b2" /></div>
      <div>
        <div className="lbl">How many ads?</div>
        <div className="tb-step-row">
          <button className="btn icon" disabled={count <= 1} onClick={() => setCount(c => c - 1)} aria-label="Fewer ads">−</button>
          <input className="in mono" inputMode="numeric" value={count} aria-label="Number of ads"
            onChange={e => { const v = Number(e.target.value.replace(/\D/g, '')); if (Number.isFinite(v)) setCount(Math.max(1, Math.min(MAX_ADS, v))) }} />
          <button className="btn icon" disabled={count >= MAX_ADS} onClick={() => setCount(c => c + 1)} aria-label="More ads">+</button>
        </div>
        <p className="help sub">They share the eleven blocks (an ice blue gradient to begin with, each block's background yours to change); each ad gets its own texts and pictures. You can add or remove ads later.</p>
      </div>
    </div>
    <div className="dialog-foot">
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!hasBg} onClick={() => addAdBreak(count)}>Add {count} {count === 1 ? 'ad' : 'ads'}</button>
    </div>
  </>
}

/* ---------- editing ---------- */

function EditAds({ ads }: { ads: AdBreak }) {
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

  return <>
    <div className="ads-edit">
      <div className="ads-list" role="listbox" aria-label="Ads">
        {list.map((v, i) => (
          <div key={v.id} role="option" aria-selected={i === sel} className={'ads-item' + (i === sel ? ' sel' : '')} onClick={() => setPick(i)}>
            <span className={'ads-live' + (i === current ? ' on' : '')} title={i === current ? 'In the blocks now' : ''} />
            {i === sel
              ? <input className="in" value={v.name} aria-label="Ad name" onChange={e => renameAd(i, e.target.value)} onBlur={() => commit()} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
              : <span className="ads-name">{v.name}</span>}
          </div>
        ))}
        <div className="ads-list-btns">
          <button className="btn" disabled={list.length >= MAX_ADS} onClick={() => { const i = addAd(sel); if (i >= 0) setPick(i) }} title="A new ad, copying this one's texts and pictures"><Icon.plus />Add ad</button>
          <div className="mini-btns">
            <button className="btn icon" disabled={sel === 0} onClick={() => { moveAd(sel, -1); setPick(sel - 1) }} aria-label="Move up" title="Move up"><Icon.up /></button>
            <button className="btn icon" disabled={sel === list.length - 1} onClick={() => { moveAd(sel, 1); setPick(sel + 1) }} aria-label="Move down" title="Move down"><Icon.down /></button>
            <button className="btn icon danger" disabled={list.length <= 1} onClick={() => { if (confirm(`Remove "${ad.name}"?`)) { removeAd(sel); setPick(Math.max(0, sel - 1)) } }} aria-label="Remove ad" title="Remove this ad"><Icon.trash /></button>
          </div>
        </div>
      </div>

      <div className="ads-main">
        <AdPreview i={sel} media={media} focus={focused} onFocus={setFocus} />
        <div className="ads-actions">
          {sel === current && ads.on
            ? <span className="pill manual">On screen</span>
            : <button className="btn primary" onClick={() => { switchAd(sel); setAdBreak(true) }}>Show “{ad.name}”</button>}
          {sel !== current && <button className="btn" onClick={() => switchAd(sel)} title="Put its content in the blocks without showing the ads">Switch to it</button>}
          {ads.on && <button className="btn" onClick={() => setAdBreak(false)}>Hide ads</button>}
        </div>
        <fieldset className="ads-sec ads-media">
          <legend>Pictures &amp; videos <span className="dim">(this ad only)</span></legend>
          <p className="help sub">Drag them anywhere on the preview (the corner resizes); they show only while “{ad.name}” is on. On the canvas they move like any layer.</p>
          {media.map(l => <MediaRow key={l.id} l={l} on={l.id === focus} onFocus={() => setFocus(l.id)} />)}
          <button className="btn" onClick={() => void addAdMedia(sel).then(id => id && setFocus(id))}><Icon.plus />Add picture / video</button>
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
        <AdBlocks group={ads.group} />
        <div className="field ads-speed">
          <div className="lbl fx"><span title="How long the slide takes to shrink or grow">Show / hide speed</span><span className="mono dim">{ads.duration.toFixed(1)} s</span></div>
          <div className="range-row"><input type="range" min={0.2} max={3} step={0.1} value={ads.duration} aria-label="Ad break speed"
            onChange={e => setAdSpeed(Number(e.target.value))} onPointerUp={() => commit()} onKeyUp={() => commit()} /></div>
        </div>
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

/** One of an ad's pictures / videos: its size (proportions kept, around its centre) and remove. */
function MediaRow({ l, on, onFocus }: { l: ImageLayer; on: boolean; onFocus: () => void }) {
  const asset = useStore(s => s.assets[l.assetId])
  const W = useStore(s => s.doc.width)
  const { setLayer, commit } = useStore.getState()
  const resize = (w: number) => {
    const h = Math.max(1, Math.round(w * l.h / l.w))
    const x = layerX(l, W), y = layerY(l, useStore.getState().doc.height)
    setLayer(l.id, { w, h, x: Math.round(x + (l.w - w) / 2), y: Math.round(y + (l.h - h) / 2) })
  }
  return (
    <div className={'ads-pic ads-mrow' + (on ? ' on' : '')} onPointerDown={onFocus}>
      <span className="ads-thumb">{asset ? <img src={asset.url} alt="" /> : null}</span>
      <span className="ads-mname" title={l.name}>{l.name}<span className="dim"> · {assetLabel(asset)}</span></span>
      <input type="range" min={16} max={W} step={1} value={Math.min(W, l.w)} aria-label={`${l.name} size`}
        onChange={e => resize(Number(e.target.value))} onPointerUp={() => commit()} onKeyUp={() => commit()} />
      <button className="btn icon danger" onClick={() => removeAdMedia(l.id)} aria-label={`Remove ${l.name}`} title="Remove"><Icon.trash /></button>
    </div>
  )
}

/**
 * Ad `i` on screen (the break shown, its content in the blocks), drawn small. Redrawn once per change,
 * on the next frame, so typing never waits for it; the stage's own drawing is untouched. The ad's own
 * pictures / videos are dragged on it (the corner of the picked one resizes it, proportions kept).
 */
function AdPreview({ i, media, focus, onFocus }: { i: number; media: ImageLayer[]; focus: ImageLayer | null; onFocus: (id: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const doc = useStore(s => s.doc)
  const bg = useStore(s => s.bg)
  const assets = useStore(s => s.assets)
  const drag = useRef<{ id: string; mode: 'move' | 'size'; px: number; py: number; x: number; y: number; w: number; h: number } | null>(null)
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const c = ref.current
      const ctx = c?.getContext('2d')
      if (!c || !ctx) return
      const k = c.width / doc.width
      c.height = Math.round(doc.height * k)
      ctx.setTransform(k, 0, 0, k, 0, 0)
      const src = !bg ? null : bg.kind === 'image' ? bg.img : bg.kind === 'video' ? bg.video : null
      drawScene(ctx, { ...docShowing(doc, i), weather: null }, src, assets, { instantMarks: true })
      if (focus) {
        // the picked one: its box and the resize corner
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        const x = layerX(focus, doc.width) * k, y = layerY(focus, doc.height) * k, w = focus.w * k, h = focus.h * k
        ctx.strokeStyle = '#4da3ff'; ctx.lineWidth = 1.5
        ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h))
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x + w - 5, y + h - 5, 10, 10); ctx.strokeRect(x + w - 5, y + h - 5, 10, 10)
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
    // the picked one's corner first, then the top-most picture under the pointer
    let hit: ImageLayer | undefined, mode: 'move' | 'size' = 'move'
    if (focus) {
      const b = box(focus)
      if (Math.abs(p.x - (b.x + b.w)) < 9 * p.px && Math.abs(p.y - (b.y + b.h)) < 9 * p.px) { hit = focus; mode = 'size' }
    }
    hit ??= media.find(l => { const b = box(l); return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h })
    onFocus(hit?.id ?? null)
    if (!hit) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: hit.id, mode, px: p.x, py: p.y, ...box(hit) }
  }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current
    if (!d) return
    const p = at(e)
    const dx = p.x - d.px, dy = p.y - d.py
    if (d.mode === 'move') useStore.getState().setLayer(d.id, { x: Math.round(d.x + dx), y: Math.round(d.y + dy) })
    else {
      // proportions kept: follow whichever way the corner went further
      const k = Math.max(16 / d.w, Math.max((d.w + dx) / d.w, (d.h + dy) / d.h))
      useStore.getState().setLayer(d.id, { w: Math.max(1, Math.round(d.w * k)), h: Math.max(1, Math.round(d.h * k)) })
    }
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
