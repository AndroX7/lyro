import { useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { Layer, TextLayer } from '../types'
import { Icon } from './icons'
import { pickAndAddImage } from '../lib/actions'

function ReplaceField({ l, selected, onNext }: { l: TextLayer; selected: boolean; onNext: (id: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const { setLayer, commit, select } = useStore.getState()
  useLayoutEffect(() => {
    const t = ref.current
    if (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }
  }, [l.text])
  return (
    <div className={'rfield' + (selected ? ' sel' : '')}>
      <div className="rfield-top" onClick={() => select(l.id)}>
        <span className="dot" style={{ background: l.dot }} />
        <span className="rname">{l.name}</span>
        <span className="rmeta">{l.font} · {l.size}px</span>
      </div>
      <textarea
        ref={ref} id={'rf-' + l.id} className="rinput" rows={1} spellCheck={false} value={l.text}
        aria-label={l.name}
        onFocus={() => select(l.id)}
        onChange={e => setLayer(l.id, { text: e.target.value })}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onNext(l.id) } }}
      />
    </div>
  )
}

function ReplaceList() {
  const all = useStore(s => s.doc.layers)
  const layers = all.filter((l): l is TextLayer => l.kind === 'text')
  const sel = useStore(s => s.sel)
  const hasBg = useStore(s => !!s.bg)
  if (!layers.length) {
    return (
      <div className="empty-note"><b>No text yet</b>
        {all.length ? 'Only image layers so far. Add text to get live fields here.' : hasBg ? <>Press <kbd>T</kbd> and drag a box on the image, or use <b className="inline">Add text</b>.</> : 'Import an overlay image to begin.'}
      </div>
    )
  }
  const next = (id: string) => {
    const i = layers.findIndex(l => l.id === id)
    const n = layers[i + 1]
    if (n) document.getElementById('rf-' + n.id)?.focus()
    else (document.activeElement as HTMLElement | null)?.blur()
  }
  return <>{layers.map(l => <ReplaceField key={l.id} l={l} selected={l.id === sel} onNext={next} />)}</>
}

function LayerKind({ l }: { l: Layer }) {
  const url = useStore(s => (l.kind === 'image' ? s.assets[l.assetId]?.url : undefined))
  if (l.kind === 'text') return <span className="kind" title="Text"><Icon.text /></span>
  return <span className="kind" title="Image">{url ? <img src={url} alt="" /> : <Icon.warn />}</span>
}

function LayerRow({ l, i, count, selected }: { l: Layer; i: number; count: number; selected: boolean }) {
  const { select, setLayer, commit, moveLayer } = useStore.getState()
  const [renaming, setRenaming] = useState(false)
  const toggle = (k: 'visible' | 'locked') => (e: React.MouseEvent) => { e.stopPropagation(); setLayer(l.id, { [k]: !l[k] }); commit() }
  const move = (d: -1 | 1) => (e: React.MouseEvent) => { e.stopPropagation(); moveLayer(l.id, d) }
  return (
    <div className={'lrow' + (selected ? ' sel' : '') + (l.visible ? '' : ' hidden')} onClick={() => select(l.id)}>
      <span className="dot" style={{ background: l.dot }} />
      <LayerKind l={l} />
      <span className="lname" onDoubleClick={() => setRenaming(true)}>
        {renaming ? (
          <input autoFocus defaultValue={l.name} onFocus={e => e.target.select()}
            onBlur={e => { setLayer(l.id, { name: e.target.value.trim() || l.name }); commit(); setRenaming(false) }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(false) }} />
        ) : l.name}
      </span>
      <button className="lbtn" disabled={i === 0} onClick={move(-1)} title="Move up" aria-label="Move up"><Icon.up /></button>
      <button className="lbtn" disabled={i === count - 1} onClick={move(1)} title="Move down" aria-label="Move down"><Icon.down /></button>
      <button className={'lbtn' + (l.visible ? '' : ' active')} onClick={toggle('visible')} title={l.visible ? 'Hide' : 'Show'} aria-label={l.visible ? 'Hide' : 'Show'}>{l.visible ? <Icon.eye /> : <Icon.eyeOff />}</button>
      <button className={'lbtn' + (l.locked ? ' active' : '')} onClick={toggle('locked')} title={l.locked ? 'Unlock' : 'Lock position'} aria-label={l.locked ? 'Unlock' : 'Lock'}>{l.locked ? <Icon.lock /> : <Icon.unlock />}</button>
    </div>
  )
}

function LayerList() {
  const layers = useStore(s => s.doc.layers)
  const sel = useStore(s => s.sel)
  if (!layers.length) return <div className="empty-note"><b>No layers</b>Text layers you add show up here.</div>
  return <>{layers.map((l, i) => <LayerRow key={l.id} l={l} i={i} count={layers.length} selected={l.id === sel} />)}</>
}

export function LeftPanel() {
  const [tab, setTab] = useState<'replace' | 'layers'>('replace')
  const count = useStore(s => s.doc.layers.filter(l => l.kind === 'text').length)
  const hasBg = useStore(s => !!s.bg)
  const tool = useStore(s => s.tool)
  const { addTextLayer, setTool, showToast } = useStore.getState()
  return (
    <aside className="side left">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'replace'} className={'tab' + (tab === 'replace' ? ' on' : '')} onClick={() => setTab('replace')}>Replace</button>
        <button role="tab" aria-selected={tab === 'layers'} className={'tab' + (tab === 'layers' ? ' on' : '')} onClick={() => setTab('layers')}>Layers</button>
      </div>
      <div className="scroll">
        {tab === 'replace' ? (
          <div className="pane">
            <div className="pane-head"><span className="eyebrow">Live text</span>{count > 0 && <span className="rmeta">{count} fields</span>}</div>
            <p className="help">Type new values here. The layout stays where you placed it.</p>
            <ReplaceList />
          </div>
        ) : (
          <div className="pane">
            <div className="pane-head"><span className="eyebrow">Layers</span><span className="rmeta">Top layer first</span></div>
            <p className="help">Double-click a name to rename it.</p>
            <LayerList />
          </div>
        )}
      </div>
      <div className="side-foot">
        <button className="btn" disabled={!hasBg} title="Adds a text layer centred on the canvas"
          onClick={() => { addTextLayer({ text: 'New text' }); showToast('Added in the centre. Drag it where you want it.') }}>
          <Icon.plus />Add text
        </button>
        <button className={'btn' + (tool === 'text' ? ' primary' : '')} disabled={!hasBg} title="Drag a box on the image (T)"
          onClick={() => setTool(tool === 'text' ? 'select' : 'text')}>
          <Icon.text />Draw box <kbd>T</kbd>
        </button>
        <button className="btn wide" disabled={!hasBg} title="Add a logo, badge or decoration on top of the overlay (or drop / paste an image)" onClick={pickAndAddImage}>
          <Icon.image />Add image element
        </button>
      </div>
    </aside>
  )
}
