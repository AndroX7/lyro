import { memo, useEffect, useRef, useState } from 'react'
import { useAllSlides, useStore } from '../store'
import type { ParkedSlide } from '../types'
import { Icon } from './icons'
import { addBlankSlide, addDesignedTransition, deleteSlide, drawThumb, duplicateSlide, take } from '../lib/slides'
import { useLive } from '../lib/liveScene'

/**
 * Slides strip under the canvas: click a slide to edit it, ▶ (or Ctrl+Enter for the edited one)
 * puts it on air in OBS with the transition picked on the left (Auto = the slide's own, else the default).
 */
export function SlideBar() {
  const all = useAllSlides()
  const slideId = useStore(s => s.slideId)
  const doc = useStore(s => s.doc)
  const onAir = useStore(s => s.onAir)
  const transitions = useStore(s => s.transitions)
  const takeTransition = useStore(s => s.takeTransition)
  const defaultTransition = useStore(s => s.defaultTransition)
  const liveOn = useLive(s => s.on)
  const by = useLive(s => s.take?.by)
  const [addOpen, setAddOpen] = useState<React.CSSProperties | null>(null)
  const addRef = useRef<HTMLDivElement>(null)
  useClickAway(addRef, !!addOpen, () => setAddOpen(null))

  const air = all.filter(x => x.role === 'slide')
  const designed = all.filter(x => x.role === 'transition')
  const onAirName = all.find(x => x.id === onAir)?.doc.name
  const editing = all.find(x => x.id === slideId)
  const { setTakeTransition, setTransitionsOpen } = useStore.getState()
  const defName = transitions.find(t => t.id === defaultTransition)?.name ?? 'Cut'

  return (
    <div className="slidebar" aria-label="Slides">
      <div className="sb-head">
        <span className="eyebrow">Slides</span>
        <span className={'sb-onair' + (onAir ? ' on' : '')} title={by ? `Last switched by ${by}` : undefined}>
          <i />{onAirName ? <>On air: <b>{onAirName}</b></> : 'Nothing on air'}{!liveOn && onAir && <span className="dim"> (OBS: go live)</span>}
        </span>
        <div className="spacer" />
        <label className="sb-trans" title="Transition for the next take">
          <span>Transition</span>
          <select className="sel-in" value={takeTransition ?? ''} onChange={e => setTakeTransition(e.target.value || null)}>
            <option value="">Auto ({editing?.transIn ? transitions.find(t => t.id === editing.transIn)?.name ?? defName : defName})</option>
            {transitions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <button className="btn" onClick={() => setTransitionsOpen(true)} title="Edit transitions, stingers and the default"><Icon.transition />Transitions…</button>
        <button className="btn primary take-btn" disabled={editing?.role !== 'slide' || (onAir === slideId)}
          onClick={() => take(slideId)} title="Put the slide you are editing on air (Ctrl+Enter)">
          <Icon.play />Take
        </button>
      </div>
      <div className="sb-strip">
        {air.map((x, i) => <SlideTile key={x.id} slide={x} index={i + 1} editing={x.id === slideId} onAir={x.id === onAir} />)}
        <div className="menu-wrap sb-add" ref={addRef}>
          <button className="sb-addbtn" onClick={e => { const st = anchorStyle(e.currentTarget); setAddOpen(o => (o ? null : st)) }} aria-haspopup="menu" aria-expanded={!!addOpen} title="Add a slide"><Icon.plus /><span>Slide</span></button>
          {addOpen && (
            <div className="menu" role="menu" style={addOpen}>
              <button role="menuitem" onClick={() => { setAddOpen(null); void addBlankSlide() }}><Icon.file />Blank slide<span className="hint">{doc.width}×{doc.height}</span></button>
              <button role="menuitem" onClick={() => { setAddOpen(null); void duplicateSlide(slideId) }}><Icon.copy />Duplicate this slide</button>
              <div className="menu-sep" />
              <button role="menuitem" onClick={() => { setAddOpen(null); void addDesignedTransition() }}><Icon.transition />Design a transition…</button>
            </div>
          )}
        </div>
        {designed.length > 0 && <>
          <div className="sb-sep" title="Transitions designed in Lyro (used by &quot;Designed in Lyro&quot; transitions, never on air by themselves)"><span>Designed transitions</span></div>
          {designed.map(x => <SlideTile key={x.id} slide={x} editing={x.id === slideId} onAir={false} />)}
        </>}
      </div>
    </div>
  )
}

/** Menus open above their button with fixed positioning: the strip scrolls sideways and would clip them. */
function anchorStyle(el: Element | null): React.CSSProperties {
  const r = el?.getBoundingClientRect()
  if (!r) return {}
  return { position: 'fixed', left: Math.max(8, Math.min(r.left, innerWidth - 240)), bottom: innerHeight - r.top + 6, top: 'auto', right: 'auto' }
}

function useClickAway(ref: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return
    const h = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }
    document.addEventListener('pointerdown', h)
    return () => document.removeEventListener('pointerdown', h)
  }, [open, ref, close])
}

const SlideTile = memo(function SlideTile({ slide, index, editing, onAir }: { slide: ParkedSlide; index?: number; editing: boolean; onAir: boolean }) {
  const transitions = useStore(s => s.transitions)
  const [menu, setMenu] = useState<React.CSSProperties | null>(null)
  const [renaming, setRenaming] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const close = () => setMenu(null)
  useClickAway(ref, !!menu, close)
  const s = useStore.getState()
  const isAir = slide.role === 'slide'
  const tIn = slide.transIn ? transitions.find(t => t.id === slide.transIn) : null
  const run = (fn: () => unknown) => () => { close(); fn() }

  return (
    <div ref={ref} className={'sb-tile' + (editing ? ' editing' : '') + (onAir ? ' onair' : '') + (isAir ? '' : ' designed')}
      onClick={() => s.switchSlide(slide.id)} onContextMenu={e => { e.preventDefault(); setMenu(anchorStyle(e.currentTarget)) }}>
      <div className="sb-thumb">
        <Thumb slide={slide} live={editing} />
        {onAir && <span className="sb-badge air">ON AIR</span>}
        {index != null && index <= 9 && <span className="sb-num" title={`Alt+${index} takes this slide`}>{index}</span>}
        {isAir && !onAir && (
          <button className="sb-take" onClick={e => { e.stopPropagation(); take(slide.id) }} title="Take: put this slide on air"><Icon.play /></button>
        )}
      </div>
      <div className="sb-meta">
        {renaming ? (
          <input className="sb-name-in" autoFocus defaultValue={slide.doc.name} onClick={e => e.stopPropagation()}
            onBlur={e => { s.renameSlide(slide.id, e.target.value.trim() || slide.doc.name); setRenaming(false) }}
            onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(false) }} />
        ) : <span className="sb-name" onDoubleClick={e => { e.stopPropagation(); setRenaming(true) }} title={slide.doc.name}>{slide.doc.name}</span>}
        <button className="lbtn" onClick={e => { e.stopPropagation(); const st = anchorStyle(e.currentTarget); setMenu(m => (m ? null : st)) }} aria-label="Slide menu" title="More"><Icon.dots /></button>
      </div>
      {isAir && <div className="sb-tin" title="Transition used when this slide goes on air (Auto = the project default)">{tIn ? tIn.name : 'Auto'}</div>}
      {menu && (
        <div className="menu sb-menu" role="menu" style={menu} onClick={e => e.stopPropagation()}>
          <button role="menuitem" onClick={run(() => setRenaming(true))}><Icon.text />Rename</button>
          <button role="menuitem" onClick={run(() => duplicateSlide(slide.id))}><Icon.copy />Duplicate</button>
          {isAir && <>
            <div className="menu-sep" />
            <div className="menu-label">Transition into this slide</div>
            <select className="sel-in" value={slide.transIn ?? ''} onChange={e => { s.setSlideMeta(slide.id, { transIn: e.target.value || null }); close() }}>
              <option value="">Auto (project default)</option>
              {transitions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </>}
          <div className="menu-sep" />
          <button role="menuitem" onClick={run(() => s.moveSlide(slide.id, -1))}><Icon.back />Move left</button>
          <button role="menuitem" onClick={run(() => s.moveSlide(slide.id, 1))}><Icon.forward />Move right</button>
          <div className="menu-sep" />
          <button role="menuitem" className="danger" onClick={run(() => deleteSlide(slide.id))}><Icon.trash />Delete slide</button>
        </div>
      )}
    </div>
  )
})

/** Small live preview; the edited slide redraws (throttled) as it changes. */
function Thumb({ slide, live }: { slide: ParkedSlide; live: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const assets = useStore(s => s.assets)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const t = setTimeout(() => { void drawThumb(c, slide).catch(() => {}) }, live ? 250 : 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redraw on content changes, not on every new wrapper object
  }, [slide.doc, slide.bg, assets, live])
  return <canvas ref={ref} width={160} height={90} />
}
