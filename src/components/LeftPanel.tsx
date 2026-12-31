import { FormThumb } from './ShapeInspector'
import { AddPalette } from './AddMenu'
import { SlideBar } from './SlideBar'
import { setTab, subscribeTabs, tabOf, tabsVersion } from '../lib/inspectorTab'
import { FORM_LABELS } from '../lib/shapeDraw'
import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { selectedGroup, useStore } from '../store'
import type { FrameLayer, ImageLayer, ItemsLayer, Layer, TextLayer } from '../types'
import { ItemsRow, ShowButtons } from './ItemsInspector'
import { Icon } from './icons'
import { markTargets, toggleMarked, pickAndFillFrame, replaceLayerImage, replayGroup, toggleVisibility } from '../lib/actions'
import { groupHasAnimation } from '../lib/anim'
import { assetLabel } from '../lib/media'
import { BG_ASSET, isBaseLayer, isBgLayer } from '../lib/layers'
import { memberIds, unitsIn } from '../lib/groups'
import { ElimFxSection } from './ElimFxPanel'
import { previewElimFx } from '../lib/elimFx'
import { adBreakOf } from '../lib/ads'
import { weatherOn } from '../lib/weather'
import { finaleAt } from '../lib/fireworks'
import { fireworksDone, runElapsed, runLive } from '../lib/weatherRun'
import { effectsPicked, startEffects, stopEffects, useRunTick } from '../lib/weatherRunActions'
import { removeAdBreak, setAdBreak } from '../lib/gameSet'
import { adsOf, switchAd } from '../lib/adContent'
import { DEFAULT_COUNT, HOOK_MAX, addPlayerName, countOf, counterIcon, counterName, counterText, eliminateNow, generators, isHook, resetCounter, setPlayerName, stepCounter, toRoman } from '../lib/generator'
import { deleteTemplate, insertTemplate, loadTemplates, renameTemplate, saveTemplate, useTemplates, type TemplateItem } from '../lib/templates'

/** Eye toggle; hidden layers are left out of the canvas, renders and OBS. */
export function EyeButton({ ids, visible, label = 'layer' }: { ids: string[]; visible: boolean; label?: string }) {
  return (
    <button className={'lbtn eye' + (visible ? '' : ' active')} onClick={e => { e.stopPropagation(); toggleVisibility(ids) }}
      title={visible ? `Hide ${label}` : `Show ${label}`} aria-label={visible ? `Hide ${label}` : `Show ${label}`} aria-pressed={!visible}>
      {visible ? <Icon.eye /> : <Icon.eyeOff />}
    </button>
  )
}

/** Enter in a field jumps to the next one (in on-screen order). */
function focusNextField(id: string) {
  const fields = [...document.querySelectorAll<HTMLTextAreaElement>('.rinput')]
  const next = fields[fields.findIndex(f => f.id === 'rf-' + id) + 1]
  if (next) next.focus()
  else (document.activeElement as HTMLElement | null)?.blur()
}

// Rows are memoised: dragging or typing in one layer re-renders only that layer's row.
const ReplaceField = memo(function ReplaceField({ l, selected }: { l: TextLayer; selected: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const { setLayer, commit, select } = useStore.getState()
  useLayoutEffect(() => {
    const t = ref.current
    if (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }
  }, [l.text])
  return (
    <div className={'rfield' + (selected ? ' sel' : '') + (l.visible ? '' : ' off')}>
      <div className="rfield-top" onClick={() => select(l.id)}>
        <span className="dot" style={{ background: l.dot }} />
        <span className="rname">{l.name}</span>
        <span className="rmeta">{l.dead ? 'Eliminated' : l.visible ? `${l.font} · ${l.size}px` : 'Hidden'}</span>
        <MarkButton ids={markTargets(l.id)} dead={!!l.dead} label={l.group ? 'player' : undefined} />
        <EyeButton ids={[l.id]} visible={l.visible} />
      </div>
      <textarea
        ref={ref} id={'rf-' + l.id} className="rinput" rows={1} spellCheck={false} value={l.text}
        aria-label={l.name}
        onFocus={() => select(l.id)}
        onChange={e => setLayer(l.id, { text: e.target.value })}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); focusNextField(l.id) } }}
      />
    </div>
  )
})

/** Skull toggle: mark as eliminated (greyed out, skull on top) or clear the mark. */
function MarkButton({ ids, dead, label }: { ids: string[]; dead: boolean; label?: string }) {
  const what = label ? ` ${label}` : ''
  return (
    <button className={'lbtn mark' + (dead ? ' active' : '')} onClick={e => { e.stopPropagation(); toggleMarked(ids) }}
      title={dead ? `Clear the eliminated mark (K)` : `Mark${what} as eliminated (K)`} aria-label={dead ? `Unmark${what}` : `Mark${what} as eliminated`} aria-pressed={dead}>
      <Icon.skull />
    </button>
  )
}

/** An image slot in the Replace list: one per frame and per image element. */
const ImageField = memo(function ImageField({ l, selected }: { l: FrameLayer | ImageLayer; selected: boolean }) {
  const asset = useStore(s => s.assets[l.assetId])
  const url = asset?.url
  const { select } = useStore.getState()
  const isFrame = l.kind === 'frame'
  return (
    <div className={'rfield ffield' + (selected ? ' sel' : '') + (l.visible ? '' : ' off')} onClick={() => select(l.id)}>
      <div className="rfield-top">
        <span className="dot" style={{ background: l.dot }} />
        <span className="rname">{l.name}</span>
        <span className="rmeta">{l.dead ? 'Eliminated' : l.visible ? (isFrame ? 'Frame' : assetLabel(asset)) : 'Hidden'}</span>
        <MarkButton ids={markTargets(l.id)} dead={!!l.dead} label={l.group ? 'player' : undefined} />
        <EyeButton ids={[l.id]} visible={l.visible} />
      </div>
      <div className="ffield-body">
        <span className={'fthumb ' + (isFrame ? l.shape : 'contain')}>{url ? <img src={url} alt="" /> : <Icon.image />}</span>
        <button className="btn" onClick={e => { e.stopPropagation(); if (isFrame) pickAndFillFrame(l.id); else replaceLayerImage(l.id) }}>
          {url ? `Change ${asset?.media ? assetLabel(asset).toLowerCase() : 'image'}…` : 'Choose file…'}
        </button>
      </div>
    </div>
  )
})

/**
 * A linked counter in the Replace tab: its icon, the current count and big buttons.
 * Generator: −1 / +1 / reset. Hook counter: +1 (I → III), eliminate now, reset.
 */
function GeneratorCard({ link }: { link: string }) {
  const icon = useStore(s => counterIcon(s.doc, link))
  const text = useStore(s => counterText(s.doc, link))
  const player = useStore(s => counterName(s.doc, link))
  const url = useStore(s => (icon?.kind === 'frame' ? s.assets[icon.assetId]?.url : undefined))
  const sel = useStore(s => s.sel)
  const { select, commit } = useStore.getState()
  const ids = [icon?.id, text?.id].filter(Boolean) as string[]
  const all = [...ids, ...(player ? [player.id] : [])]
  const count = text ? countOf(text) : null
  const hook = isHook(text)
  const out = hook && count === HOOK_MAX
  const name = (hook && player?.text.trim()) || icon?.name || text?.name || (hook ? 'Hook counter' : 'Generator')
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn() }
  return (
    <div className={'rfield gfield' + (all.some(id => sel.includes(id)) ? ' sel' : '')} onClick={() => select(icon?.id ?? text?.id ?? null)}>
      <div className="rfield-top">
        <span className="dot" style={{ background: (icon ?? text)?.dot }} />
        <span className="rname">{name}</span>
        <span className="rmeta">{hook ? (out ? 'Eliminated' : count ? `Hook ${count}/${HOOK_MAX}` : 'No hooks') : count === 0 ? 'Done' : 'Generator'}</span>
        <MarkButton ids={ids} dead={ids.length > 0 && [icon, text].every(l => !l || l.dead)} />
        <EyeButton ids={all} visible={[icon, text, player].some(l => l?.visible)} label={hook ? 'hook counter' : 'generator'} />
      </div>
      {hook && (player
        ? <input className="in gname" value={player.text} placeholder="Player name" aria-label="Player name" spellCheck={false}
            onClick={e => e.stopPropagation()} onChange={e => setPlayerName(link, e.target.value)} onBlur={() => commit()} />
        : <button className="btn gname" onClick={stop(() => addPlayerName(link))}><Icon.plus />Player name</button>)}
      <div className="gfield-body">
        <span className={'fthumb circle' + (out ? ' out' : '')}>{url ? <img src={url} alt="" /> : <Icon.image />}</span>
        {hook ? <>
          <b className={'gcount roman' + (out ? ' clawed' : '')} aria-live="polite">{count ? toRoman(count) : '–'}</b>
          <button className="btn gminus" disabled={!text || out} onClick={stop(() => stepCounter(link, 1))} title="Count up: next hook (=)" aria-label="Count up">+1</button>
          <button className="btn icon danger-btn" disabled={!text || out} onClick={stop(() => eliminateNow(link))} title="Eliminate now: straight to III" aria-label="Eliminate now"><Icon.skull /></button>
          <button className="btn icon" disabled={!text} onClick={stop(() => resetCounter(link))} title="Reset: empty again (clears the claw marks and the eliminated look)" aria-label="Reset count"><Icon.reset /></button>
        </> : <>
          <b className={'gcount' + (count === 0 ? ' zero' : '')} aria-live="polite">{count ?? '–'}</b>
          <button className="btn gminus" disabled={!text || count === 0} onClick={stop(() => stepCounter(link, -1))} title="Count down (−)" aria-label="Count down">−1</button>
          <button className="btn" disabled={!text} onClick={stop(() => stepCounter(link, 1))} title="Count up (=)" aria-label="Count up">+1</button>
          <button className="btn icon" disabled={!text} onClick={stop(() => resetCounter(link))} title={`Reset to ${text?.countFrom ?? DEFAULT_COUNT}`} aria-label="Reset count"><Icon.reset /></button>
        </>}
      </div>
    </div>
  )
}

function ReplaceList() {
  const all = useStore(s => s.doc.layers)
  // a string, so the list does not re-render for every move while dragging
  const gens = useStore(s => generators(s.doc).join()).split(',').filter(Boolean)
  // a generator's icon and number show up once, as its generator card
  const layers = all.filter((l): l is TextLayer => l.kind === 'text' && !l.link)
  // the overlay's own layer is changed with the overlay (Replace overlay), not here
  const pictures = all.filter((l): l is FrameLayer | ImageLayer => (l.kind === 'image' || l.kind === 'frame') && !l.link && l.assetId !== BG_ASSET)
  const genList = gens.map(g => <GeneratorCard key={g} link={g} />)
  const sel = useStore(s => s.sel)
  const hasBg = useStore(s => !!s.bg)
  const cards = all.filter((l): l is ItemsLayer => l.kind === 'items')
  const frameList = pictures.map(l => <ImageField key={l.id} l={l} selected={sel.includes(l.id)} />)
  const ads = <><EffectsCard key="fx" /><AdBreakCard key="ads" />{cards.map(l => <ItemsCard key={l.id} l={l} selected={sel.includes(l.id)} />)}</>
  if (!layers.length) {
    if (pictures.length || gens.length) return <>{ads}{genList}{frameList}</>
    return <>
      <EffectsCard />
      <div className="empty-note"><b>No text yet</b>
        {all.length ? 'Only image layers so far. Add text to get live fields here.' : hasBg ? <>Press <kbd>T</kbd> and drag a box on the image, or use <b className="inline">+ Add</b> above the canvas.</> : 'Import an overlay image to begin.'}
      </div>
    </>
  }
  return <>{ads}{genList}{layers.map(l => <ReplaceField key={l.id} l={l} selected={sel.includes(l.id)} />)}{frameList}</>
}

/** A Player's Item card in the Replace tab: each player's picture, item and name. */
function ItemsCard({ l, selected }: { l: ItemsLayer; selected: boolean }) {
  return (
    <div className={'rfield' + (selected ? ' sel' : '') + (l.visible ? '' : ' off')} onClick={() => useStore.getState().select(l.id)}>
      <div className="rfield-top">
        <span className="dot" style={{ background: l.dot }} />
        <span className="rname">{l.name}</span>
        <span className="rmeta">{l.visible ? `${l.slots} players` : 'Hidden'}</span>
        <EyeButton ids={[l.id]} visible={l.visible} />
      </div>
      <div onClick={e => e.stopPropagation()}>
        <ShowButtons l={l} />
        {Array.from({ length: l.slots }, (_, i) => <ItemsRow key={i} l={l} i={i} />)}
      </div>
    </div>
  )
}

/** What is eliminated now: one row per card (a whole group / template counts once), with its mark to clear. */
function EliminatedList() {
  const doc = useStore(s => s.doc)
  const dead = doc.layers.filter(l => l.dead && l.visible)
  if (!dead.length) return <p className="help sub">Nothing is eliminated right now. Mark a card with K or its skull button to see the effect.</p>
  // a group whose members are all marked shows as the group
  const seen = new Set<string>()
  const rows: { key: string; name: string; ids: string[] }[] = []
  for (const l of dead) {
    const g = l.group && memberIds(doc, l.group).every(id => doc.layers.find(x => x.id === id)?.dead) ? l.group : null
    const key = g ?? l.id
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({ key, name: g ? doc.groups[g] : l.name, ids: g ? memberIds(doc, g) : [l.id] })
  }
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Eliminated now</span><span className="rmeta">{rows.length}</span></div>
      {rows.map(r => (
        <div key={r.key} className="lrow" onClick={() => useStore.getState().select(r.ids)}>
          <span className="lname">{r.name}</span>
          <MarkButton ids={r.ids} dead />
        </div>
      ))}
      <div className="mini-btns">
        <button className="btn" onClick={() => previewElimFx()} disabled={!doc.elimFx}>Play effect again</button>
        <button className="btn" onClick={() => toggleMarked(dead.map(l => l.id))}>Clear all marks</button>
      </div>
    </div>
  )
}

/**
 * Season & effects, for the operator: Start plays the season and effects picked (the first time it opens the
 * popup to pick them and set the fireworks show's length), Stop hides them; Settings… opens the popup again.
 */
function EffectsCard() {
  const w = useStore(s => s.doc.weather ?? null)
  const hasBg = useStore(s => !!s.bg)
  useRunTick(w)
  if (!hasBg) return null
  const picked = effectsPicked(w)
  const ready = !!w && w.run.onStart && weatherOn(w)
  const live = !!w && ready && runLive(w)
  const open = () => useStore.setState({ fxOpen: true })
  // the fireworks show's countdown
  let fw = ''
  if (live && w.fireworks.on && w.run.fwDur > 0) {
    const t = runElapsed(w.run), left = w.run.fwDur - t
    fw = fireworksDone(w) ? 'Fireworks done' : w.fireworks.big && t >= finaleAt(w.run.fwDur) ? 'Finale!' : left > 0 ? `Fireworks ${clock(left)} left` : 'Fireworks ending'
  }
  const meta = !w || !weatherOn(w) ? 'Not set up' : !w.run.onStart ? 'Always on' : live ? (fw || 'Running') : 'Ready'
  return (
    <div className={'rfield fxfield' + (live ? ' on' : '')}>
      <div className="rfield-top">
        <span className="rname">Season & effects</span>
        <span className={'rmeta' + (live ? ' fx-live' : '')}>{live && <i className="fx-dot" aria-hidden="true" />}{meta}</span>
      </div>
      {picked.length > 0 && <div className="fx-picked">{picked.map(p => <span key={p.name} className="fx-chip"><i aria-hidden="true">{p.icon}</i>{p.name}</span>)}</div>}
      {live ? (
        <div className="fx-btns">
          <button className="btn wide" onClick={stopEffects} title="Hide the season and effects">■ Stop</button>
          <button className="btn" onClick={startEffects} title="Start again from the beginning">↻</button>
        </div>
      ) : (
        <button className="btn wide primary" onClick={() => (ready ? startEffects() : open())}
          title={ready ? 'Play the season and effects as set' : 'Pick the season and effects first (once)'}>
          ▶ Start season / effect
        </button>
      )}
      <div className="mini-btns">
        <button className="btn" onClick={open}><Icon.file />Settings…</button>
        {ready && w.fireworks.on && <span className="fx-len">Fireworks: {w.run.fwDur ? clock(w.run.fwDur) : 'until stopped'}{w.fireworks.big ? ' · big finale' : ''}</span>}
      </div>
    </div>
  )
}

/** m:ss */
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** The ad break's switch, for the operator: Show / Hide, which ad is in the blocks, and the Ads popup. */
function AdBreakCard() {
  const ads = useStore(s => adBreakOf(s.doc))
  const doc = useStore(s => s.doc)
  if (!ads) return null
  const { list, current } = adsOf(doc, ads)
  return (
    <div className={'rfield adfield' + (ads.on ? ' on' : '')}>
      <div className="rfield-top">
        <span className="rname">Ad break</span>
        <span className="rmeta">{ads.on ? `Showing ${list[current].name}` : 'Hidden'}</span>
      </div>
      <button className={'btn wide' + (ads.on ? '' : ' primary')} onClick={() => setAdBreak(!ads.on)}
        title={ads.on ? 'The slide grows back to fill the canvas' : 'The slide shrinks to the top-right and the ad blocks show around it'}>
        {ads.on ? 'Hide ads' : 'Show ads'}
      </button>
      {list.length > 1 && (
        <div className="wx-chips ad-chips" role="radiogroup" aria-label="Ad in the blocks">
          {list.map((v, i) => <button key={v.id} role="radio" aria-checked={i === current} className={'chip-btn' + (i === current ? ' on' : '')} onClick={() => switchAd(i)}>{v.name}</button>)}
        </div>
      )}
      <div className="mini-btns">
        <button className="btn" onClick={() => useStore.setState({ adsOpen: true })}><Icon.file />Edit ads…</button>
        <button className="linkbtn danger-link" onClick={removeAdBreak} title="Remove the ad blocks and every ad; the slide stays full size">Remove ads</button>
      </div>
    </div>
  )
}

function LayerKind({ l }: { l: Layer }) {
  const asset = useStore(s => (l.kind === 'image' || l.kind === 'frame' ? s.assets[l.assetId] : undefined))
  const bg = useStore(s => (isBgLayer(l) ? s.bg : null))
  const url = asset?.url
  if (isBgLayer(l)) return <span className="kind" title="Background">{bg?.kind === 'image' ? <img src={bg.url} alt="" /> : <Icon.image />}</span>
  if (l.kind === 'text') return <span className="kind" title="Text"><Icon.text /></span>
  if (l.kind === 'bracket') return <span className="kind" title="Bracket"><Icon.bracket /></span>
  if (l.kind === 'chat') return <span className="kind" title="Live comments"><Icon.chat /></span>
  if (l.kind === 'table') return <span className="kind" title="Table"><Icon.table /></span>
  if (l.kind === 'items') return <span className="kind" title="Player's Item"><Icon.frame /></span>
  if (l.kind === 'shape') return <span className="kind" title={FORM_LABELS[l.form]}><FormThumb form={l.form} look={l} size={16} /></span>
  if (l.kind === 'frame' && !l.assetId) return <span className="kind" title="Frame"><Icon.frame /></span>
  return <span className={'kind' + (l.kind === 'frame' ? ' round' : '')} title={l.kind === 'frame' ? 'Frame' : assetLabel(asset)}>{url ? <img src={url} alt="" /> : <Icon.warn />}</span>
}

/** Ctrl/Cmd/Shift-click adds to the selection, a plain click picks just this. */
const pick = (e: React.MouseEvent, ids: string[]) => {
  const { select, toggleSelect } = useStore.getState()
  if (e.shiftKey || e.metaKey || e.ctrlKey) toggleSelect(ids)
  else select(ids)
}

/** rows are indented by how many groups they sit in */
const indent = (depth: number) => (depth ? { paddingLeft: 10 + 20 * depth } : undefined)

const LayerRow = memo(function LayerRow({ l, canUp, canDown, selected, depth }: { l: Layer; canUp: boolean; canDown: boolean; selected: boolean; depth: number }) {
  const { setLayer, commit, moveLayer } = useStore.getState()
  const [renaming, setRenaming] = useState(false)
  const toggle = (k: 'locked') => (e: React.MouseEvent) => { e.stopPropagation(); setLayer(l.id, { [k]: !l[k] }); commit() }
  const move = (d: -1 | 1) => (e: React.MouseEvent) => { e.stopPropagation(); moveLayer(l.id, d) }
  return (
    <div className={'lrow' + (selected ? ' sel' : '') + (l.visible ? '' : ' hidden') + (l.group ? ' child' : '')} style={indent(depth)} onClick={e => pick(e, [l.id])}>
      <span className="dot" style={{ background: l.dot }} />
      <LayerKind l={l} />
      <span className="lname" onDoubleClick={() => setRenaming(true)}>
        {renaming ? (
          <input autoFocus defaultValue={l.name} onFocus={e => e.target.select()}
            onBlur={e => { setLayer(l.id, { name: e.target.value.trim() || l.name }); commit(); setRenaming(false) }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(false) }} />
        ) : l.name}
      </span>
      <button className="lbtn" disabled={!canUp} onClick={move(-1)} title="Move up" aria-label="Move up"><Icon.up /></button>
      <button className="lbtn" disabled={!canDown} onClick={move(1)} title="Move down" aria-label="Move down"><Icon.down /></button>
      <MarkButton ids={[l.id]} dead={!!l.dead} />
      <EyeButton ids={[l.id]} visible={l.visible} />
      <button className={'lbtn' + (l.locked ? ' active' : '')} onClick={toggle('locked')} title={l.locked ? 'Unlock' : 'Lock position'} aria-label={l.locked ? 'Unlock' : 'Lock'}>{l.locked ? <Icon.lock /> : <Icon.unlock />}</button>
    </div>
  )
})

function GroupRow({ group, members, first, last, open, onToggle, depth }: { group: string; members: Layer[]; first: boolean; last: boolean; open: boolean; onToggle: () => void; depth: number }) {
  const name = useStore(s => s.doc.groups[group] ?? 'Group')
  const animated = useStore(s => groupHasAnimation(s.doc, group))
  const sel = useStore(s => s.sel)
  const { putLayers, commit, moveGroup, renameGroup } = useStore.getState()
  const [renaming, setRenaming] = useState(false)
  const ids = members.map(l => l.id)
  // picked as this group, or inside a bigger selection (a group holding only one sub-group has the same
  // layers as it: then only the one picked shows as picked)
  const selGroup = useStore(selectedGroup)
  const selected = ids.every(id => sel.includes(id)) && (sel.length > ids.length || selGroup === group)
  const visible = members.some(l => l.visible)
  const locked = members.every(l => l.locked)
  const setAll = (patch: Partial<Layer>) => (e: React.MouseEvent) => { e.stopPropagation(); putLayers(members.map(l => ({ ...l, ...patch } as Layer))); commit() }
  const move = (d: -1 | 1) => (e: React.MouseEvent) => { e.stopPropagation(); moveGroup(group, d) }
  return (
    <div className={'lrow grow' + (selected ? ' sel' : '') + (visible ? '' : ' hidden')} style={indent(depth)} onClick={e => { pick(e, ids); if (!(e.shiftKey || e.metaKey || e.ctrlKey)) useStore.setState({ inspectGroup: group }) }}>
      <button className={'lbtn caret' + (open ? ' open' : '')} onClick={e => { e.stopPropagation(); onToggle() }} aria-label={open ? 'Collapse group' : 'Expand group'} aria-expanded={open}><Icon.chevron /></button>
      <span className="kind" title="Group"><Icon.group /></span>
      <span className="lname" onDoubleClick={() => setRenaming(true)}>
        {renaming ? (
          <input autoFocus defaultValue={name} onFocus={e => e.target.select()}
            onBlur={e => { renameGroup(group, e.target.value.trim() || name); commit(); setRenaming(false) }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(false) }} />
        ) : <>{name} <span className="lcount">{members.length}</span></>}
      </span>
      {animated && <button className="lbtn eye" onClick={e => { e.stopPropagation(); replayGroup(group) }} title="Replay this template's animation" aria-label="Replay template animation"><Icon.reset /></button>}
      <button className="lbtn" disabled={first} onClick={move(-1)} title="Move group up" aria-label="Move group up"><Icon.up /></button>
      <button className="lbtn" disabled={last} onClick={move(1)} title="Move group down" aria-label="Move group down"><Icon.down /></button>
      <MarkButton ids={ids} dead={members.every(l => l.dead)} label="group" />
      <EyeButton ids={ids} visible={visible} label="group" />
      <button className={'lbtn' + (locked ? ' active' : '')} onClick={setAll({ locked: !locked })} title={locked ? 'Unlock group' : 'Lock group'} aria-label={locked ? 'Unlock group' : 'Lock group'}>{locked ? <Icon.lock /> : <Icon.unlock />}</button>
    </div>
  )
}

function LayerList() {
  const layers = useStore(s => s.doc.layers)
  const groupParent = useStore(s => s.doc.groupParent)
  const sel = useStore(s => s.sel)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  // the overlay, at the very bottom like Photoshop's Background, until it is grouped or merged into a layer
  const bgRow = useStore(s => !!s.bg && !s.doc.layers.some(isBaseLayer))
  if (!layers.length && !bgRow) return <div className="empty-note"><b>No layers</b>Text, images and frames you add show up here.</div>
  const tree = { groupParent }
  const rows: React.ReactNode[] = []
  // walk a group's block (or the whole list) part by part: a sub-group (header, then its own parts) or a layer
  const walk = (block: Layer[], scope: string | null, depth: number) => {
    const parts = unitsIn(tree, block, scope)
    parts.forEach(([a, b, key], i) => {
      const first = i === 0, last = i === parts.length - 1
      if (key.startsWith('l:')) { const l = block[a]; rows.push(<LayerRow key={l.id} l={l} canUp={!first} canDown={!last} selected={sel.includes(l.id)} depth={depth} />); return }
      const g = key.slice(2), members = block.slice(a, b)
      const open = !closed.has(g)
      rows.push(<GroupRow key={g} group={g} members={members} first={first} last={last} open={open} depth={depth}
        onToggle={() => setClosed(c => { const n = new Set(c); if (n.has(g)) n.delete(g); else n.add(g); return n })} />)
      if (open) walk(members, g, depth + 1)
    })
  }
  walk(layers, null, 0)
  if (bgRow) rows.push(<BackgroundRow key="@bg" />)
  return <>{rows}</>
}

/** The overlay's row: Shift / Ctrl-click it with layers, then group (Ctrl G) or merge (Ctrl E) them together. */
function BackgroundRow() {
  const bg = useStore(s => s.bg)
  const picked = useStore(s => s.bgPicked)
  if (!bg) return null
  return (
    <div className={'lrow bgrow' + (picked ? ' sel' : '')} onClick={e => useStore.getState().pickBackground(e.shiftKey || e.metaKey || e.ctrlKey)}
      title="The overlay. Shift-click it with other layers, then Ctrl G to group or Ctrl E to merge them: it becomes a layer, looking just the same.">
      <span className="dot" />
      <span className="kind">{bg.kind === 'image' ? <img src={bg.url} alt="" /> : <Icon.image />}</span>
      <span className="lname">Background <span className="lcount">{bg.kind === 'image' ? 'Image' : bg.kind === 'video' ? 'Video' : 'Animation'}</span></span>
      <span className="lbtn active" aria-hidden="true"><Icon.lock /></span>
    </div>
  )
}

function TemplateCard({ t }: { t: TemplateItem }) {
  const [renaming, setRenaming] = useState(false)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (!confirm) return
    const id = setTimeout(() => setConfirm(false), 3000)
    return () => clearTimeout(id)
  }, [confirm])
  return (
    <div className="tcard">
      <button className="tthumb" onClick={() => insertTemplate(t.id)} title="Add to the canvas">
        <img src={t.thumbUrl} alt="" />
      </button>
      <div className="tmeta">
        {renaming ? (
          <input className="in" autoFocus defaultValue={t.name} onFocus={e => e.target.select()} aria-label="Template name"
            onBlur={e => { void renameTemplate(t.id, e.target.value); setRenaming(false) }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(false) }} />
        ) : <b onDoubleClick={() => setRenaming(true)} title="Double-click to rename">{t.name}</b>}
        <span>{t.count} layer{t.count > 1 ? 's' : ''} · {Math.round(t.w)}×{Math.round(t.h)}{t.x != null && t.y != null && <> · at {Math.round(t.x)}, {Math.round(t.y)}</>}</span>
      </div>
      <button className={'lbtn tdel' + (confirm ? ' armed' : '')} onClick={() => (confirm ? void deleteTemplate(t.id) : setConfirm(true))}
        title={confirm ? 'Click again to delete' : 'Delete template'} aria-label={confirm ? 'Confirm delete' : 'Delete template'}>
        {confirm ? 'Delete?' : <Icon.trash />}
      </button>
    </div>
  )
}

function TemplateList() {
  const { items, loaded } = useTemplates()
  const sel = useStore(s => s.sel)
  useEffect(() => { void loadTemplates() }, [])
  return (
    <>
      <button className="btn wide" disabled={!sel.length} onClick={() => saveTemplate(sel)} title="Saves the selected layers with their images and fonts">
        <Icon.template />Save selection as template
      </button>
      {!loaded ? <p className="help">Loading…</p> : !items.length ? (
        <div className="empty-note"><b>No templates yet</b>Select some layers (or a group) and save them. Templates keep their frames, images and fonts, and are stored on this device.</div>
      ) : <div className="tgrid">{items.map(t => <TemplateCard key={t.id} t={t} />)}</div>}
    </>
  )
}

type Tab = 'slides' | 'replace' | 'layers' | 'elim' | 'templates'
const TABS: [Tab, string][] = [['slides', 'Slides'], ['replace', 'Replace'], ['layers', 'Layers'], ['elim', 'Elim'], ['templates', 'Templates']]

export function LeftPanel() {
  // the tab is remembered across visits (Replace the first time)
  useSyncExternalStore(subscribeTabs, tabsVersion)
  const tab = (TABS.find(([t]) => t === tabOf('left'))?.[0] ?? 'replace') as Tab
  const count = useStore(s => s.doc.layers.length)
  const onAir = useStore(s => s.onAir.length > 0)
  return (
    <aside className="side left">
      <div className="tabs" role="tablist">
        {TABS.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={'tab' + (tab === t ? ' on' : '')} onClick={() => setTab('left', t)}>
            {label}{t === 'slides' && onAir && <i className="tab-air" title="A slide is on air" />}
          </button>
        ))}
      </div>
      <div className="scroll">
        {tab === 'slides' ? <SlideBar /> : tab === 'replace' ? (
          <div className="pane">
            <div className="pane-head"><span className="eyebrow">Live fields</span>{count > 0 && <span className="rmeta">{count} fields</span>}</div>
            <p className="help">Type new text, swap images, or hide what you don't need. The layout stays where you placed it.</p>
            <ReplaceList />
          </div>
        ) : tab === 'elim' ? (
          <div className="pane">
            <div className="pane-head"><span className="eyebrow">Eliminated</span><span className="rmeta">For every card</span></div>
            <p className="help">The effect that plays when anything is marked eliminated (K, the skull, or a hook counter at III), on every card and template.</p>
            <ElimFxSection />
            <EliminatedList />
          </div>
        ) : tab === 'layers' ? (
          <div className="pane">
            <div className="pane-head"><span className="eyebrow">Layers</span><span className="rmeta">Top layer first</span></div>
            <p className="help">Double-click a name to rename it. <kbd>Shift</kbd> click to pick several (the background too), then <kbd>Ctrl G</kbd> to group or <kbd>Ctrl E</kbd> to merge.</p>
            <LayerList />
          </div>
        ) : (
          <div className="pane">
            <div className="pane-head"><span className="eyebrow">Templates</span><span className="rmeta">On this device</span></div>
            <p className="help">Click a template to add it to the canvas.</p>
            <TemplateList />
          </div>
        )}
      </div>
      <AddPalette />
    </aside>
  )
}
