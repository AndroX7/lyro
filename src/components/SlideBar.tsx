import { memo, useEffect, useRef, useState } from 'react'
import { outputName, outputOf, useAllSlides, useStore } from '../store'
import type { ParkedSlide } from '../types'
import { Icon } from './icons'
import { NEW_LINK, addBlankSlide, addDesignedTransition, deleteSlide, drawThumb, duplicateSlide, linkFor, nextTransition, take } from '../lib/slides'
import { useLive } from '../lib/liveScene'
import { importSlide, pickAndImportSlide } from '../lib/actions'
import { BACKGROUND_TYPES, sniffType } from '../lib/background'
import { BlankStart } from './BlankStart'

/**
 * The slides, top to bottom like PowerPoint (the Slides tab of the left panel): click a slide to edit it,
 * ▶ (or Ctrl+Enter for the edited one) puts it on air in OBS with the transition picked above it
 * (the slide's own, else the default).
 */
export function SlideBar() {
  const all = useAllSlides()
  const slideId = useStore(s => s.slideId)
  const doc = useStore(s => s.doc)
  const onAir = useStore(s => s.onAir)
  const transitions = useStore(s => s.transitions)
  const takeTransition = useStore(s => s.takeTransition)
  const defaultTransition = useStore(s => s.defaultTransition)
  const outputs = useStore(s => s.outputs)
  const liveOn = useLive(s => s.on)
  const editingOutput = useStore(s => { const x = s.slides.find(y => y.id === s.slideId); return x ? outputOf(s.outputs, x) : '' })
  const by = useLive(s => s.takes[editingOutput]?.by)
  const [addOpen, setAddOpen] = useState<React.CSSProperties | null>(null)
  /** the live link a new slide goes to (the edited slide's, unless picked in the New slide panel) */
  const [link, setLink] = useState('')
  const addRef = useRef<HTMLDivElement>(null)
  useClickAway(addRef, !!addOpen, () => setAddOpen(null))
  const [dropping, setDropping] = useState(false)
  const close = () => setAddOpen(null)
  /** a file dropped on the strip (or on the New slide panel) becomes a new slide */
  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (![...e.dataTransfer.items].some(i => i.kind === 'file')) return
      e.preventDefault()
      e.stopPropagation() // not the canvas' "add as element / replace background"
      setDropping(true)
    },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false) },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setDropping(false)
      const f = [...e.dataTransfer.files].find(x => BACKGROUND_TYPES.includes(sniffType(x)))
      if (f) { close(); void importSlide(f, f.name, addOpen ? link : editingOutput) }
      else useStore.getState().showToast('Drop a PNG, JPG, WebP, GIF or MP4 to make a slide of it.')
    },
  }

  const air = all.filter(x => x.role === 'slide')
  const designed = all.filter(x => x.role === 'transition')
  // what is on air on each link (several links: named, one after the other)
  const airs = ['', ...outputs.map(o => o.id)]
    .map(o => ({ o, slide: air.find(x => onAir.includes(x.id) && outputOf(outputs, x) === o) }))
    .filter(a => a.slide || (!a.o && !outputs.length))
  const editing = all.find(x => x.id === slideId)
  const { setTakeTransition, setTransitionsOpen } = useStore.getState()
  // what a take of the edited slide would use, from what is on air: its own "on start", the left
  // slide's "on end", or the default
  const next = editing?.role === 'slide' ? nextTransition(slideId, null) : null
  void defaultTransition // subscribed above so the label follows a new default
  const nextLabel = next ? `${next.preset.name}${next.source === 'start' ? ' (on start)' : next.source === 'end' ? ` (${next.from?.doc.name} on end)` : ' (default)'}` : '—'

  return (
    <div className="slidebar" aria-label="Slides">
      <div className="sb-head">
        <span className={'sb-onair' + (onAir.length ? ' on' : '')} title={by ? `Last switched by ${by}` : undefined}>
          <i />{!airs.some(a => a.slide) ? 'Nothing on air' : <>On air: {airs.map((a, i) => (
            <span key={a.o}>{i > 0 && ' · '}{outputs.length > 0 && <span className="dim">{outputName(outputs, a.o)} </span>}<b>{a.slide?.doc.name ?? '—'}</b></span>
          ))}</>}{!liveOn && onAir.length > 0 && <span className="dim"> (OBS: go live)</span>}
        </span>
        <label className="sb-trans" title="Overrides the slides' own transitions for the next take only, then goes back to the slide's own">
          <span>Next take</span>
          <select className={'sel-in' + (takeTransition ? ' override' : '')} value={takeTransition ?? ''} onChange={e => setTakeTransition(e.target.value || null)}>
            <option value="">Slide's own · {nextLabel}</option>
            <optgroup label="This take only">
              {transitions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </optgroup>
          </select>
        </label>
        <div className="sb-btns">
        <button className="btn" onClick={() => setTransitionsOpen(true)} title="Edit transitions, stingers and the default"><Icon.transition />Transitions…</button>
        <button className="btn primary take-btn" disabled={editing?.role !== 'slide' || onAir.includes(slideId)}
          onClick={() => take(slideId)} title="Put the slide you are editing on air (Ctrl+Enter)">
          <Icon.play />Take
        </button>
        </div>
      </div>
      <div className={'sb-strip' + (dropping ? ' dropping' : '')} {...dropProps}>
        {air.map((x, i) => (
          <div key={x.id} className="sb-row">
            <span className="sb-idx" title={i < 9 ? `Alt+${i + 1} takes this slide` : undefined}>{i + 1}</span>
            <SlideTile slide={x} editing={x.id === slideId} onAir={onAir.includes(x.id)} />
          </div>
        ))}
        <div className="menu-wrap sb-add" ref={addRef}>
          <button className="sb-addbtn" onClick={e => { const st = anchorStyle(e.currentTarget, 380); setLink(editingOutput); setAddOpen(o => (o ? null : st)) }} aria-haspopup="dialog" aria-expanded={!!addOpen} title="Add a slide: import a file or start blank (or drop a file on the list)"><Icon.plus /><span>New slide</span></button>
          {addOpen && (
            <div className="menu sb-new" role="dialog" aria-label="New slide" style={addOpen}>
              <div className="eyebrow">New slide</div>
              <label className="sb-link">
                <span>Live link</span>
                <LinkSelect value={link} onChange={setLink} />
              </label>
              <p className="help sub">{link === NEW_LINK ? 'The slide gets an OBS link of its own, with its own slide on air.' : 'Shown on this link: one of its slides is on air at a time.'}</p>
              <button className={'sb-import' + (dropping ? ' on' : '')} onClick={() => { close(); void pickAndImportSlide(link) }}>
                <Icon.upload />
                <b>Import image, GIF or video</b>
                <span>PNG, JPG, WebP, GIF or MP4 · or drop it here. The slide takes the file's size; big files can be resized or compressed first.</span>
              </button>
              <div className="sb-blank">
                <button className="btn" onClick={() => { close(); void addBlankSlide('slide', undefined, link) }} title="A transparent canvas the size of the slide you are editing">
                  <Icon.file />Blank, same size<span className="mono dim">{doc.width}×{doc.height}</span>
                </button>
                <BlankStart label="Or another size (transparent):" init={[doc.width, doc.height]} onCreate={(w, h) => { close(); void addBlankSlide('slide', { w, h }, link) }} />
              </div>
              <div className="menu-sep" />
              <button role="menuitem" onClick={() => { close(); void duplicateSlide(slideId, link) }}><Icon.copy />Duplicate this slide</button>
              <button role="menuitem" onClick={() => { close(); void addDesignedTransition() }}><Icon.transition />Design a transition…</button>
            </div>
          )}
        </div>
        {designed.length > 0 && <>
          <div className="sb-sep" title="Transitions designed in Lyro (used by &quot;Designed in Lyro&quot; transitions, never on air by themselves)"><span>Designed transitions</span></div>
          {designed.map(x => <div key={x.id} className="sb-row"><span className="sb-idx" /><SlideTile slide={x} editing={x.id === slideId} onAir={false} /></div>)}
        </>}
      </div>
    </div>
  )
}

/** Pick a live link: the main one, the project's other links, or a new one. */
function LinkSelect({ value, onChange }: { value: string; onChange: (link: string) => void }) {
  const outputs = useStore(s => s.outputs)
  return (
    <select className="sel-in" value={value} onChange={e => onChange(e.target.value)} aria-label="Live link">
      <option value="">{outputName(outputs, '')}</option>
      {outputs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
      <option value={NEW_LINK}>New link…</option>
    </select>
  )
}

/**
 * Menus open beside the panel, level with their slide, with fixed positioning: the list scrolls and would
 * clip them. Low on the screen they grow upwards from the slide's bottom instead.
 */
function anchorStyle(el: Element | null, width = 240): React.CSSProperties {
  const r = el?.getBoundingClientRect()
  if (!r) return {}
  const side = el?.closest('aside')?.getBoundingClientRect().right ?? r.right
  const left = Math.max(8, Math.min(side + 6, innerWidth - width - 8))
  return r.top > innerHeight * 0.5
    ? { position: 'fixed', left, bottom: Math.max(8, innerHeight - r.bottom), top: 'auto', right: 'auto' }
    : { position: 'fixed', left, top: Math.max(8, r.top), bottom: 'auto', right: 'auto' }
}

function useClickAway(ref: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return
    const h = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }
    document.addEventListener('pointerdown', h)
    return () => document.removeEventListener('pointerdown', h)
  }, [open, ref, close])
}

const SlideTile = memo(function SlideTile({ slide, editing, onAir }: { slide: ParkedSlide; editing: boolean; onAir: boolean }) {
  const transitions = useStore(s => s.transitions)
  const outputs = useStore(s => s.outputs)
  const link = outputOf(outputs, slide)
  const [menu, setMenu] = useState<React.CSSProperties | null>(null)
  const [renaming, setRenaming] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const close = () => setMenu(null)
  useClickAway(ref, !!menu, close)
  const s = useStore.getState()
  const isAir = slide.role === 'slide'
  const tIn = slide.transIn ? transitions.find(t => t.id === slide.transIn) : null
  const tOut = slide.transOut ? transitions.find(t => t.id === slide.transOut) : null
  const defName = useStore(st => st.transitions.find(t => t.id === st.defaultTransition)?.name ?? 'Cut')
  const run = (fn: () => unknown) => () => { close(); fn() }

  return (
    <div ref={ref} className={'sb-tile' + (editing ? ' editing' : '') + (onAir ? ' onair' : '') + (isAir ? '' : ' designed')}
      onClick={() => s.switchSlide(slide.id)} onContextMenu={e => { e.preventDefault(); setMenu(anchorStyle(e.currentTarget)) }}>
      <div className="sb-thumb">
        <Thumb slide={slide} live={editing} />
        {onAir && <span className="sb-badge air">ON AIR</span>}
        {isAir && outputs.length > 0 && <span className="sb-badge link" title="The live link this slide is shown on">{outputName(outputs, link)}</span>}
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
      {isAir && (
        <button className="sb-tin" title="This slide's transitions: when it starts (goes on air) and when it ends (is replaced). Click to change."
          onClick={e => { e.stopPropagation(); setMenu(anchorStyle(e.currentTarget.closest('.sb-tile'))) }}>
          <span className={tIn ? 'on' : ''} title={`On start: ${tIn ? tIn.name : `default (${defName})`}`}><b>▶</b>{tIn ? tIn.name : 'default'}</span>
          <span className={tOut ? 'on' : ''} title={`On end: ${tOut ? tOut.name : 'none'}`}><b>■</b>{tOut ? tOut.name : '—'}</span>
        </button>
      )}
      {menu && (
        <div className="menu sb-menu" role="menu" style={menu} onClick={e => e.stopPropagation()}>
          <button role="menuitem" onClick={run(() => setRenaming(true))}><Icon.text />Rename</button>
          <button role="menuitem" onClick={run(() => duplicateSlide(slide.id))}><Icon.copy />Duplicate</button>
          {isAir && <>
            <div className="menu-sep" />
            <div className="menu-label">Live link <span className="dim">the OBS link it is shown on</span></div>
            <LinkSelect value={link} onChange={v => { s.setSlideOutput(slide.id, linkFor(v)); close() }} />
            <div className="menu-label">▶ On start <span className="dim">when this slide goes on air</span></div>
            <select className="sel-in" value={slide.transIn ?? ''} onChange={e => s.setSlideMeta(slide.id, { transIn: e.target.value || null })} aria-label="Transition on start">
              <option value="">Default ({defName})</option>
              {transitions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <div className="menu-label">■ On end <span className="dim">when another slide replaces it</span></div>
            <select className="sel-in" value={slide.transOut ?? ''} onChange={e => s.setSlideMeta(slide.id, { transOut: e.target.value || null })} aria-label="Transition on end">
              <option value="">None</option>
              {transitions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <p className="menu-note">Only takes into or out of this slide use these. The next slide's “on start” wins over this “on end”.</p>
          </>}
          <div className="menu-sep" />
          <button role="menuitem" onClick={run(() => s.moveSlide(slide.id, -1))}><Icon.up />Move up</button>
          <button role="menuitem" onClick={run(() => s.moveSlide(slide.id, 1))}><Icon.down />Move down</button>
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
