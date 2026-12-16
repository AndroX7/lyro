import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '../store'
import type { ShapeForm } from '../types'
import { Icon } from './icons'
import { FormThumb } from './ShapeInspector'
import { CHAT_SOURCES, SHAPE_DEFAULTS, SHAPE_FORMS } from '../lib/layers'
import { FORM_BOX, FORM_LABELS } from '../lib/shapeDraw'
import { sourceLabel } from '../lib/chatDraw'
import { addFrame, openWeatherSettings, pickAndAddImage } from '../lib/actions'
import { addGenerator, addHookCounter } from '../lib/generator'
import { openBracketDialog } from '../lib/bracketActions'
import { openTableDialog } from '../lib/tableActions'
import { addChatBox } from '../lib/chatActions'
import generatorUrl from '../assets/generator.png'

/** a shape of this form in the middle of the canvas, selected */
function addShape(form: ShapeForm) {
  const s = useStore.getState()
  const [w, h] = FORM_BOX[form] ?? [420, 240]
  const k = Math.min(1, (s.doc.width * 0.4) / w, (s.doc.height * 0.4) / Math.max(h, 1))
  const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(form === 'line' ? h : h * k))
  s.addShapeLayer({ form, name: FORM_LABELS[form], w: W, h: H, x: Math.round((s.doc.width - W) / 2), y: Math.round((s.doc.height - H) / 2), lockAspect: form === 'ellipse' || form === 'star' || form === 'polygon' })
}

function addText() {
  const { addTextLayer, showToast } = useStore.getState()
  addTextLayer({ text: 'New text' })
  showToast('Added in the centre. Drag it where you want it.')
}

/** one tile: an icon, a name and a line saying what it is */
function Tile({ icon, title, note, onClick }: { icon: ReactNode; title: string; note: string; onClick: () => void }) {
  return (
    <button role="menuitem" className="add-tile" onClick={onClick} title={note}>
      <span className="add-ico">{icon}</span>
      <span className="add-txt"><b>{title}</b><small>{note}</small></span>
    </button>
  )
}

/**
 * Everything that can be put on the overlay, in one place and by kind: basics, shapes, widgets, live
 * chat and the scene. It opens from the canvas toolbar, so adding never needs a trip to a side panel.
 */
export function AddMenu() {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    // Escape closes just the menu: caught before the editor's own Escape (which would also drop the selection)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    addEventListener('pointerdown', close, true)
    addEventListener('keydown', esc, true)
    return () => { removeEventListener('pointerdown', close, true); removeEventListener('keydown', esc, true) }
  }, [open])
  // picking something closes the menu first, so a file picker or a dialog opens over a clean canvas
  const run = (fn: () => unknown) => () => { setOpen(false); fn() }
  return (
    <div className="add-wrap" ref={wrap}>
      <button className={'tool add-btn' + (open ? ' open' : '')} onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open}
        title="Add text, media, frames, shapes, a generator, a bracket, a table, live chat…">
        <Icon.plus /><span>Add</span><Icon.chevron />
      </button>
      {open && (
        <div className="add-pop" role="menu" aria-label="Add to the overlay">
          <div className="add-sec">
            <div className="add-h">Basics</div>
            <div className="add-grid">
              <Tile icon={<Icon.text />} title="Text" note="A text box in the centre" onClick={run(addText)} />
              <Tile icon={<Icon.image />} title="Image or video" note="Logo, sticker, GIF or MP4" onClick={run(pickAndAddImage)} />
              <Tile icon={<Icon.frame />} title="Frame" note="A slot a photo fits into" onClick={run(addFrame)} />
              <Tile icon={<span className="add-wx" aria-hidden="true">🌦</span>} title="Weather" note="Snow, leaves, mist, storm" onClick={run(openWeatherSettings)} />
            </div>
          </div>
          <div className="add-sec">
            <div className="add-h">Shapes</div>
            <div className="add-forms">
              {SHAPE_FORMS.map(f => (
                <button key={f} role="menuitem" className="form-btn" title={FORM_LABELS[f]} onClick={run(() => addShape(f))}>
                  <FormThumb form={f} look={{ ...SHAPE_DEFAULTS, form: f }} /><span>{FORM_LABELS[f]}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="add-sec">
            <div className="add-h">Widgets</div>
            <div className="add-grid">
              <Tile icon={<img className="add-img" src={generatorUrl} alt="" />} title="Generator" note="Icon with a count, 5 → 0" onClick={run(() => void addGenerator())} />
              <Tile icon={<Icon.hook />} title="Hook counter" note="Claw marks I → III" onClick={run(() => void addHookCounter())} />
              <Tile icon={<Icon.bracket />} title="Bracket" note="Single or double elimination" onClick={run(openBracketDialog)} />
              <Tile icon={<Icon.table />} title="Table" note="Donors, leaderboard…" onClick={run(openTableDialog)} />
            </div>
          </div>
          <div className="add-sec">
            <div className="add-h">Live chat <span>comments on the overlay</span></div>
            <div className="add-chat">
              {CHAT_SOURCES.map(p => (
                <button key={p} role="menuitem" className="btn" onClick={run(() => addChatBox(p))}
                  title={`Show your ${sourceLabel(p)} live comments on the overlay (via Social Stream Ninja). With a chat box already on the slide, ${sourceLabel(p)} is added to it.`}>
                  <Icon.chat />{sourceLabel(p)}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
