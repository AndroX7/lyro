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
import { addGameSet } from '../lib/gameSet'
import { addItemsCard } from '../lib/items'
import { openBracketDialog } from '../lib/bracketActions'
import { openTableDialog } from '../lib/tableActions'
import { addChatBox } from '../lib/chatActions'
import { addCarousel } from '../lib/carouselActions'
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
              <Tile icon={<Icon.image />} title="Carousel" note="Pictures taking turns, with transitions" onClick={run(() => void addCarousel())} />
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
              <Tile icon={<Icon.group />} title="Game set" note="Generator, killer, 4 survivors" onClick={run(() => void addGameSet())} />
              <Tile icon={<Icon.frame />} title="Ads" note="Show ads: the slide shrinks for ad blocks" onClick={run(() => useStore.setState({ adsOpen: true }))} />
              <Tile icon={<Icon.image />} title="Player's Item" note="4 players: picture, name, item" onClick={run(addItemsCard)} />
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

type Fly = { kind: 'shape' | 'chat'; left: number; top: number }

/** a palette tile: icon on top, short name under it */
function PTile({ icon, label, title, onClick, disabled, on }: { icon: ReactNode; label: string; title: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; disabled: boolean; on?: boolean }) {
  return (
    <button className={'pal-tile' + (on ? ' on' : '')} disabled={disabled} title={title} onClick={onClick} aria-pressed={on}>
      <span className="pal-ico">{icon}</span><span className="pal-lbl">{label}</span>
    </button>
  )
}

/**
 * The same choices as the + Add menu, always in view at the bottom of the left panel: one tap to add.
 * Shapes and live chat open a small flyout next to their tile.
 */
export function AddPalette() {
  const hasBg = useStore(s => !!s.bg)
  const tool = useStore(s => s.tool)
  const [fly, setFly] = useState<Fly | null>(null)
  useEffect(() => {
    if (!fly) return
    const close = (e: PointerEvent) => { if (!(e.target as Element).closest?.('.pal-fly, .pal-tile.on')) setFly(null) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setFly(null) } }
    addEventListener('pointerdown', close, true)
    addEventListener('keydown', esc, true)
    return () => { removeEventListener('pointerdown', close, true); removeEventListener('keydown', esc, true) }
  }, [fly])
  const open = (kind: Fly['kind'], h: number) => (e: React.MouseEvent<HTMLButtonElement>) => {
    if (fly?.kind === kind) return setFly(null)
    // beside the panel, level with the tile, so it never covers the other tiles
    const r = e.currentTarget.getBoundingClientRect()
    const side = e.currentTarget.closest('aside')?.getBoundingClientRect().right ?? r.right
    setFly({ kind, left: side + 8, top: Math.max(8, Math.min(r.top, innerHeight - h - 8)) })
  }
  const run = (fn: () => unknown) => () => { setFly(null); fn() }
  const off = !hasBg
  return (
    <div className="palette" role="group" aria-label="Add to the overlay">
      <div className="pal-h"><span className="eyebrow">Add</span>{off && <span className="rmeta">Import an overlay first</span>}</div>
      <div className="pal-grid">
        <PTile disabled={off} icon={<Icon.plus />} label="Text" title="A text layer in the centre of the canvas" onClick={run(addText)} />
        <PTile disabled={off} icon={<Icon.text />} label="Draw box" title="Drag a box on the image to place text (T)" on={tool === 'text'}
          onClick={() => useStore.getState().setTool(tool === 'text' ? 'select' : 'text')} />
        <PTile disabled={off} icon={<Icon.image />} label="Media" title="A logo, sticker, GIF or video (or drop / paste a file)" onClick={run(pickAndAddImage)} />
        <PTile disabled={off} icon={<Icon.image />} label="Carousel" title="Several pictures / videos taking turns in one box, with a transition of your choice (glitter fade, slides, wipes, shapes, 3D…)" onClick={run(() => void addCarousel())} />
        <PTile disabled={off} icon={<Icon.frame />} label="Frame" title="A shaped slot: drop a photo on it and it fits the shape" onClick={run(addFrame)} />
        <PTile disabled={off} icon={<Icon.shape />} label="Shape" title="Rectangle, circle, star, arrow, line…" on={fly?.kind === 'shape'} onClick={open('shape', 190)} />
        <PTile disabled={off} icon={<img className="pal-img" src={generatorUrl} alt="" />} label="Generator" title="A generator icon with a linked count (5 → 0)" onClick={run(() => void addGenerator())} />
        <PTile disabled={off} icon={<Icon.hook />} label="Hook" title="Your picture with a hook count shown as claw marks (I → III)" onClick={run(() => void addHookCounter())} />
        <PTile disabled={off} icon={<Icon.group />} label="Game set" title="A whole match at once: a generator, the killer's name tag and four survivors' hook counters" onClick={run(() => void addGameSet())} />
        <PTile disabled={off} icon={<Icon.image />} label="Items" title="Player's Item: a framed card with each player's picture, name and carried item; it moves and animates as one" onClick={run(addItemsCard)} />
        <PTile disabled={off} icon={<Icon.frame />} label="Ads" title="Ad break: Show ads shrinks the whole slide (background included) into the top-right corner and uncovers ad blocks around it; Hide ads grows it back" onClick={run(() => useStore.setState({ adsOpen: true }))} />
        <PTile disabled={off} icon={<Icon.bracket />} label="Bracket" title="A tournament bracket: single or double elimination" onClick={run(openBracketDialog)} />
        <PTile disabled={off} icon={<Icon.table />} label="Table" title="Donors, top supporters, a leaderboard… with templates" onClick={run(openTableDialog)} />
        <PTile disabled={off} icon={<Icon.chat />} label="Chat" title="Your live comments on the overlay: TikTok, YouTube, Twitch, Kick" on={fly?.kind === 'chat'} onClick={open('chat', 200)} />
        <PTile disabled={off} icon={<span className="add-wx" aria-hidden="true">🌦</span>} label="Weather" title="Snow, leaves, mist, aurora, storm, fireworks over the overlay" onClick={run(openWeatherSettings)} />
      </div>
      {fly && (
        <div className="pal-fly" role="menu" style={{ left: fly.left, top: fly.top }}>
          {fly.kind === 'shape' ? <>
            <div className="add-h">Add a shape</div>
            <div className="add-forms">
              {SHAPE_FORMS.map(f => (
                <button key={f} role="menuitem" className="form-btn" title={FORM_LABELS[f]} onClick={run(() => addShape(f))}>
                  <FormThumb form={f} look={{ ...SHAPE_DEFAULTS, form: f }} /><span>{FORM_LABELS[f]}</span>
                </button>
              ))}
            </div>
          </> : <>
            <div className="add-h">Live chat from</div>
            <div className="pal-chat">
              {CHAT_SOURCES.map(p => (
                <button key={p} role="menuitem" className="btn" onClick={run(() => addChatBox(p))}
                  title={`Show your ${sourceLabel(p)} live comments on the overlay (via Social Stream Ninja). With a chat box already on the slide, ${sourceLabel(p)} is added to it.`}>
                  <Icon.chat />{sourceLabel(p)}
                </button>
              ))}
            </div>
          </>}
        </div>
      )}
    </div>
  )
}
