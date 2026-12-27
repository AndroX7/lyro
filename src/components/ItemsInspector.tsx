import { useState } from 'react'
import { useStore } from '../store'
import type { ItemsLayer, SlotAdj } from '../types'
import { adjAt, defaultItemsNameLook, slotLookOf } from '../lib/itemsDraw'
import { ImageLookEditor, LayerTabs, NumIn, PositionSection, Swatch, Toggle } from './Inspector'
import { TextLookEditor } from './TableDesign'
import { SLOT_LOOK } from '../lib/layers'
import { AURA_DEFAULTS, AURA_KINDS } from '../lib/cardAura'
import { Slider } from './ShapeInspector'
import { Icon } from './icons'
import { BUILTIN_FONTS } from '../lib/fonts'
import { ITEMS_PRESETS, clearItemsSlot, hideItems, itemSlotsMax, itemsHeightFor, pickItemsSlot, resetSlotAdj, setItemsName, setItemsPop, setSlotAdj, setSlotLook, showItems } from '../lib/items'

/** A slot's picture: click to pick (or change) it, × to empty it. */
export function SlotPick({ l, part, i }: { l: ItemsLayer; part: 'pic' | 'gear'; i: number }) {
  const id = (part === 'pic' ? l.pics : l.gear)[i]
  const url = useStore(s => (id ? s.assets[id]?.url : undefined))
  const what = part === 'pic' ? `Player ${i + 1}'s picture` : `Player ${i + 1}'s item`
  const editing = useStore(s => s.itemsEdit?.id === l.id && s.itemsEdit.part === part && s.itemsEdit.i === i)
  return (
    <span className={'slot-pick ' + part}>
      <button onClick={() => void pickItemsSlot(l.id, part, i)} title={url ? `Change ${what}` : `Pick ${what}`} aria-label={what}>
        {url ? <img src={url} alt="" /> : <Icon.plus />}
      </button>
      {url && <button className="slot-x" onClick={() => clearItemsSlot(l.id, part, i)} title={`Remove ${what}`} aria-label={`Remove ${what}`}>×</button>}
      {url && <button className={'slot-adj' + (editing ? ' on' : '')} onClick={() => { useStore.getState().select(l.id); useStore.setState({ itemsEdit: editing ? null : { id: l.id, part, i } }) }}
        title={`Size, position and effects of ${what}`} aria-label={`Size, position and effects of ${what}`} aria-pressed={editing}>⤢</button>}
      {url && slotLookOf(l, part, i) && <i className="slot-fx" title="Has a glow / outline / effect" />}
    </span>
  )
}

/** One player's row: picture, item and name. */
export function ItemsRow({ l, i }: { l: ItemsLayer; i: number }) {
  const commit = useStore.getState().commit
  return (
    <div className="items-row">
      <SlotPick l={l} part="pic" i={i} />
      <SlotPick l={l} part="gear" i={i} />
      <input className="in" value={l.tags[i] ?? ''} placeholder={`Player ${i + 1}`} aria-label={`Player ${i + 1}'s name`}
        onChange={e => setItemsName(l.id, i, e.target.value)} onBlur={() => commit()} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
    </div>
  )
}

const FROM: [ItemsLayer['pop']['from'], string][] = [['bottom', '↑ Bottom'], ['top', '↓ Top'], ['left', '→ Left'], ['right', '← Right']]

/** Show / Hide buttons: it is off screen until shown, then flies in, stays, and sinks back the way it came. */
export function ShowButtons({ l }: { l: ItemsLayer }) {
  return (
    <div className="mini-btns">
      <button className="btn primary" onClick={() => showItems(l.id)} title="Fly it in now (live in OBS too)"><Icon.play />Show</button>
      <button className="btn" onClick={() => hideItems(l.id)} title="Send it back out now">Hide</button>
    </div>
  )
}

function ShowSection({ l }: { l: ItemsLayer }) {
  const p = l.pop
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Show on screen</span><span className="rmeta">off screen until shown</span></div>
      <ShowButtons l={l} />
      <div className="field">
        <div className="lbl">Flies in from <span className="dim">and leaves the same way</span></div>
        <div className="seg">{FROM.map(([v, label]) => <button key={v} className={p.from === v ? 'on' : ''} onClick={() => setItemsPop(l.id, { from: v }, true)}>{label}</button>)}</div>
      </div>
      <div className="field">
        <div className="lbl fx"><span title="How long flying in (and out) takes">Speed</span><span className="mono dim">{p.speed.toFixed(1)} s</span></div>
        <div className="range-row"><input type="range" min={0.2} max={2} step={0.1} value={p.speed} aria-label="Fly speed"
          onChange={e => setItemsPop(l.id, { speed: Number(e.target.value) })} onPointerUp={() => useStore.getState().commit()} onKeyUp={() => useStore.getState().commit()} /></div>
      </div>
      <div className="field">
        <div className="lbl fx"><span title="How long it stays before sinking back; 0 keeps it until Hide">Stays for</span><span className="mono dim">{p.hold > 0 ? `${p.hold} s` : 'until Hide'}</span></div>
        <div className="range-row"><input type="range" min={0} max={60} step={1} value={p.hold} aria-label="Stays for"
          onChange={e => setItemsPop(l.id, { hold: Number(e.target.value) })} onPointerUp={() => useStore.getState().commit()} onKeyUp={() => useStore.getState().commit()} /></div>
      </div>
      <p className="help sub">In the editor it shows faintly while off screen, so you can still place and fill it. In OBS it is off until you press Show.</p>
    </div>
  )
}

/**
 * The picture being sized: width and height (apart, or keeping its proportions), position, and whether
 * it stays cut to its slot or stands out over the card (an avatar popping out of it).
 */
function SlotAdjust({ l }: { l: ItemsLayer }) {
  const ed = useStore(s => (s.itemsEdit?.id === l.id ? s.itemsEdit : null))
  const [keep, setKeep] = useState(true)
  if (!ed) return null
  const a = adjAt(l, ed.part, ed.i)
  const w = a.w ?? a.z, h = a.h ?? a.z
  const set = (p: Partial<SlotAdj>) => setSlotAdj(l.id, ed.part, ed.i, p)
  const commit = () => useStore.getState().commit()
  const lim = a.out ? 200 : 100
  const row = (label: string, v: number, min: number, max: number, on: (v: number) => void, hint?: string) => (
    <div className="field">
      <div className="lbl fx"><span title={hint}>{label}</span><span className="mono dim">{Math.round(v)}%</span></div>
      <div className="range-row"><input type="range" min={min} max={max} value={Math.round(v)} aria-label={label} title={hint} onChange={e => on(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
  )
  return (
    <div className="slot-adjust">
      <div className="lbl">{`Player ${ed.i + 1}'s ${ed.part === 'pic' ? 'picture' : 'item'}`} <span className="dim">size, position and effects</span></div>
      <div className="field">
        <div className="lbl fx"><span title="Drawn over the card, not cut to its slot: it can stand out of the card">Outside the card</span>
          <Toggle label="Outside the card" on={!!a.out} onClick={() => setSlotAdj(l.id, ed.part, ed.i, !a.out && w === 1 && h === 1 && !a.x && !a.y
            // a picture not sized yet: a bit bigger and up, so it stands out of the card right away
            ? { out: true, w: 1.6, h: 1.6, y: -0.3 }
            : { out: !a.out }, true)} /></div>
      </div>
      {row('Width', w * 100, 10, 600, v => set(keep ? { w: v / 100, h: (h * v) / 100 / w } : { w: v / 100 }), 'Of the size it fits its slot at')}
      {row('Height', h * 100, 10, 600, v => set(keep ? { h: v / 100, w: (w * v) / 100 / h } : { h: v / 100 }), 'Of the size it fits its slot at')}
      <div className="aspect-row"><span>Keep proportions</span><Toggle label="Keep proportions" on={keep} onClick={() => setKeep(!keep)} /></div>
      {row('Left / right', a.x * 100, -lim, lim, v => set({ x: v / 100 }))}
      {row('Up / down', a.y * 100, -lim, lim, v => set({ y: v / 100 }), 'Negative moves it up (out of the card: above it)')}
      <div className="mini-btns">
        <button className="btn" onClick={() => resetSlotAdj(l.id, ed.part, ed.i)}>Fit again</button>
      </div>
      <div className="lbl slot-look-h">Glow, outline &amp; effect <span className="dim">like any picture</span></div>
      <ImageLookEditor look={(ed.part === 'pic' ? l.picLook : l.gearLook)?.[ed.i] ?? SLOT_LOOK} onChange={(p, now) => setSlotLook(l.id, ed.part, ed.i, p, now)} />
      <div className="mini-btns">
        <button className="btn primary" onClick={() => useStore.setState({ itemsEdit: null })}>Done</button>
      </div>
    </div>
  )
}

/**
 * An effect round the whole card (aura, fire, water, wind), drawn in 3D with WebGL in the card's own
 * colours: its edges' and its flames' (change those and the effect follows).
 */
function CardEffect({ l }: { l: ItemsLayer }) {
  const { setLayer, commit } = useStore.getState()
  const a = l.aura
  const set = (p: Partial<NonNullable<ItemsLayer['aura']>>, now = false) => { setLayer(l.id, { aura: { ...(a ?? AURA_DEFAULTS), ...p } }); if (now) commit() }
  return <>
    <div className="sec-h"><span className="eyebrow">Card effect</span>{a && <span className="pill auto">Loops</span>}</div>
    <div className="seg card-fx">
      <button className={!a ? 'on' : ''} onClick={() => { setLayer(l.id, { aura: null }); commit() }}>None</button>
      {AURA_KINDS.map(k => <button key={k.kind} className={a?.kind === k.kind ? 'on' : ''} title={k.hint} onClick={() => set({ kind: k.kind }, true)}>{k.label}</button>)}
    </div>
    {a && <>
      <p className="help sub">{AURA_KINDS.find(k => k.kind === a.kind)?.hint}. In the card's colours: <i className="fx-dot" style={{ background: l.edgeC }} /> edges and <i className="fx-dot" style={{ background: l.accentC }} /> flames, lit in 3D.</p>
      <Slider label="Size" value={Math.round(a.size * 100)} min={30} max={200} unit="%" onChange={v => set({ size: v / 100 })} />
      <Slider label="Strength" value={Math.round(a.amount * 100)} min={20} max={150} unit="%" onChange={v => set({ amount: v / 100 })} />
      <Slider label="Speed" value={Math.round(a.speed * 100)} min={25} max={300} unit="%" onChange={v => set({ speed: v / 100 })} />
    </>}
  </>
}

export function ItemsInspector({ l }: { l: ItemsLayer }) {
  const { setLayer, commit } = useStore.getState()
  const fonts = useStore(s => s.fonts)
  const set = (p: Partial<ItemsLayer>, now = false) => { setLayer(l.id, p); if (now) commit() }
  const setW = (w: number) => set(l.lockAspect ? { w, h: Math.max(20, Math.round(w * l.h / l.w)) } : { w })
  const setH = (h: number) => set(l.lockAspect ? { h, w: Math.max(20, Math.round(h * l.w / l.h)) } : { h })
  const rows = Array.from({ length: l.slots }, (_, i) => i)
  return (
    <LayerTabs l={l} tabs={[
      { id: 'players', label: 'Players', render: () => <div className="sec">
        <div className="sec-h"><span className="eyebrow">Players</span><span className="rmeta">picture · item · name</span></div>
        <Slider label="Players" value={l.slots} min={1} max={itemSlotsMax} onChange={slots => set({ slots })} />
        {rows.map(i => <ItemsRow key={i} l={l} i={i} />)}
        <SlotAdjust l={l} />
        <p className="help sub">Double-click an empty slot on the canvas to pick its picture; double-click a filled one (or ⤢) to size and move it: drag to move, scroll to zoom.</p>
      </div> },
      { id: 'style', label: 'Style', render: () => <div className="sec">
        <div className="field">
          <div className="lbl">Layout</div>
          <div className="seg">
            {([['bar', 'Bar'], ['card', 'Card']] as const).map(([v, label]) => (
              <button key={v} className={l.layout === v ? 'on' : ''} onClick={() => set({ layout: v, h: itemsHeightFor(v, l.w) }, true)}
                title={v === 'bar' ? 'One long strip: each picture and name with the item beside it' : 'A taller card: pictures on top, names, items below'}>{label}</button>
            ))}
          </div>
        </div>
        <div className="sec-h"><span className="eyebrow">Colours</span></div>
        <div className="wx-presets">
          {ITEMS_PRESETS.map(p => {
            const on = p.patch.panelC === l.panelC && p.patch.edgeC === l.edgeC && p.patch.accentC === l.accentC
            return (
              <button key={p.name} className={'wx-preset' + (on ? ' on' : '')} onClick={() => set(p.patch, true)} title={p.name}>
                <i style={{ background: `linear-gradient(90deg, ${p.patch.panelC}, ${p.patch.edgeC}, ${p.patch.accentC})` }} />{p.name}
              </button>
            )
          })}
        </div>
        <div className="field items-colors">
          {([['panelC', 'Panel'], ['edgeC', 'Edges'], ['accentC', 'Flames'], ['barC', 'Name bars'], ['inkC', 'Names']] as const).map(([k, label]) => (
            <label key={k} className="items-color"><Swatch label={label} value={l[k]} onChange={c => set({ [k]: c })} /><span>{label}</span></label>
          ))}
        </div>
        <CardEffect l={l} />
        <div className="sec-h"><span className="eyebrow">Names</span></div>
        <div className="field">
          <div className="lbl fx"><span title="Font, size, gradient, glow, outline and looping effects for the names, like any text box">Custom name style</span>
            <Toggle label="Custom name style" on={!!l.nameLook} onClick={() => set({ nameLook: l.nameLook ? null : defaultItemsNameLook(l) }, true)} /></div>
        </div>
        {l.nameLook
          ? <><TextLookEditor look={l.nameLook} onChange={(p, now) => l.nameLook && set({ nameLook: { ...l.nameLook, ...p } }, !!now)} />
            <p className="help sub">A long name shrinks to fit its bar.</p></>
          : <div className="field">
            <div className="lbl">Name font</div>
            <select className="sel-in" value={l.font} aria-label="Name font" onChange={e => set({ font: e.target.value }, true)}>
              {BUILTIN_FONTS.map(f => <option key={f.family}>{f.family}</option>)}
              {fonts.length > 0 && <optgroup label="Your fonts">{fonts.map(f => <option key={f.family}>{f.family}</option>)}</optgroup>}
            </select>
            <p className="help sub">Turn on Custom name style for the size, a gradient, glow, outline and text effects.</p>
          </div>}
        <div className="field"><div className="lbl fx"><span>Flames <span className="dim">and horns</span></span><Toggle label="Flames" on={l.flames} onClick={() => set({ flames: !l.flames }, true)} /></div></div>
        <Slider label="Opacity" value={Math.round(l.opacity * 100)} min={0} max={100} unit="%" onChange={v => set({ opacity: v / 100 })} />
      </div> },
      { id: 'show', label: 'Show', render: () => <ShowSection l={l} /> },
      { id: 'layout', label: 'Layout', render: () => <PositionSection l={l}>
        <div className="field grid2">
          <div><div className="lbl">Width</div><NumIn k="W" label="Width" min={20} value={l.w} onChange={v => v != null && v >= 20 && setW(Math.round(v))} /></div>
          <div><div className="lbl">Height</div><NumIn k="H" label="Height" min={20} value={l.h} onChange={v => v != null && v >= 20 && setH(Math.round(v))} /></div>
        </div>
        <div className="aspect-row"><span>Keep proportions</span><Toggle label="Keep proportions" on={l.lockAspect} onClick={() => set({ lockAspect: !l.lockAspect }, true)} /></div>
      </PositionSection> },
    ]} />
  )
}
