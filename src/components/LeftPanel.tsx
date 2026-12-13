import { openBracketDialog } from '../lib/bracketActions'
import { addChatBox } from '../lib/chatActions'
import { openTableDialog } from '../lib/tableActions'
import { sourceLabel } from '../lib/chatDraw'
import { CHAT_SOURCES, SHAPE_DEFAULTS, SHAPE_FORMS } from '../lib/layers'
import { FormThumb } from './ShapeInspector'
import { FORM_BOX, FORM_LABELS } from '../lib/shapeDraw'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { FrameLayer, ImageLayer, Layer, ShapeForm, TextLayer } from '../types'
import { Icon } from './icons'
import { addFrame, markTargets, toggleMarked, pickAndAddImage, pickAndFillFrame, replaceLayerImage, replayGroup, toggleVisibility } from '../lib/actions'
import { groupHasAnimation } from '../lib/anim'
import { assetLabel } from '../lib/media'
import { DEFAULT_COUNT, HOOK_MAX, addGenerator, addHookCounter, addPlayerName, countOf, counterIcon, counterName, counterText, eliminateNow, generators, isHook, resetCounter, setPlayerName, stepCounter, toRoman } from '../lib/generator'
import generatorUrl from '../assets/generator.png'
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
  const pictures = all.filter((l): l is FrameLayer | ImageLayer => (l.kind === 'image' || l.kind === 'frame') && !l.link)
  const genList = gens.map(g => <GeneratorCard key={g} link={g} />)
  const sel = useStore(s => s.sel)
  const hasBg = useStore(s => !!s.bg)
  const frameList = pictures.map(l => <ImageField key={l.id} l={l} selected={sel.includes(l.id)} />)
  if (!layers.length) {
    if (pictures.length || gens.length) return <>{genList}{frameList}</>
    return (
      <div className="empty-note"><b>No text yet</b>
        {all.length ? 'Only image layers so far. Add text to get live fields here.' : hasBg ? <>Press <kbd>T</kbd> and drag a box on the image, or use <b className="inline">Add text</b>.</> : 'Import an overlay image to begin.'}
      </div>
    )
  }
  return <>{genList}{layers.map(l => <ReplaceField key={l.id} l={l} selected={sel.includes(l.id)} />)}{frameList}</>
}

/** "Add shape": a little picker of forms; the shape lands in the middle of the canvas, selected. */
function ShapeButton({ disabled }: { disabled: boolean }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  useEffect(() => {
    if (!at) return
    const close = (e: Event) => { if (!(e.target as Element).closest?.('.shape-pop, .shape-add')) setAt(null) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null) }
    addEventListener('pointerdown', close, true)
    addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', close, true); removeEventListener('keydown', esc) }
  }, [at])
  const add = (form: ShapeForm) => {
    const s = useStore.getState()
    const [w, h] = FORM_BOX[form] ?? [420, 240]
    const k = Math.min(1, (s.doc.width * 0.4) / w, (s.doc.height * 0.4) / Math.max(h, 1))
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(form === 'line' ? h : h * k))
    s.addShapeLayer({ form, name: FORM_LABELS[form], w: W, h: H, x: Math.round((s.doc.width - W) / 2), y: Math.round((s.doc.height - H) / 2), lockAspect: form === 'ellipse' || form === 'star' || form === 'polygon' })
    setAt(null)
  }
  return <>
    <button className={'btn shape-add' + (at ? ' on' : '')} disabled={disabled} aria-expanded={!!at} title="A rectangle, circle, star, arrow, line… with gradients, outline, glow and shadow"
      onClick={e => { if (at) return setAt(null); const r = e.currentTarget.getBoundingClientRect(); setAt({ left: r.right + 8, top: Math.min(r.top, innerHeight - 260) }) }}>
      <Icon.shape />Add shape
    </button>
    {at && (
      <div className="shape-pop" role="menu" style={{ left: at.left, top: at.top }}>
        <div className="shape-pop-h">Add a shape</div>
        <div className="form-grid">
          {SHAPE_FORMS.map(f => (
            <button key={f} role="menuitem" className="form-btn" title={FORM_LABELS[f]} onClick={() => add(f)}>
              <FormThumb form={f} look={{ ...SHAPE_DEFAULTS, form: f }} /><span>{FORM_LABELS[f]}</span>
            </button>
          ))}
        </div>
      </div>
    )}
  </>
}

function LayerKind({ l }: { l: Layer }) {
  const asset = useStore(s => (l.kind === 'image' || l.kind === 'frame' ? s.assets[l.assetId] : undefined))
  const url = asset?.url
  if (l.kind === 'text') return <span className="kind" title="Text"><Icon.text /></span>
  if (l.kind === 'bracket') return <span className="kind" title="Bracket"><Icon.bracket /></span>
  if (l.kind === 'chat') return <span className="kind" title="Live comments"><Icon.chat /></span>
  if (l.kind === 'table') return <span className="kind" title="Table"><Icon.table /></span>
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

const LayerRow = memo(function LayerRow({ l, canUp, canDown, selected }: { l: Layer; canUp: boolean; canDown: boolean; selected: boolean }) {
  const { setLayer, commit, moveLayer } = useStore.getState()
  const [renaming, setRenaming] = useState(false)
  const toggle = (k: 'locked') => (e: React.MouseEvent) => { e.stopPropagation(); setLayer(l.id, { [k]: !l[k] }); commit() }
  const move = (d: -1 | 1) => (e: React.MouseEvent) => { e.stopPropagation(); moveLayer(l.id, d) }
  return (
    <div className={'lrow' + (selected ? ' sel' : '') + (l.visible ? '' : ' hidden') + (l.group ? ' child' : '')} onClick={e => pick(e, [l.id])}>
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

function GroupRow({ group, members, first, last, open, onToggle }: { group: string; members: Layer[]; first: boolean; last: boolean; open: boolean; onToggle: () => void }) {
  const name = useStore(s => s.doc.groups[group] ?? 'Group')
  const animated = useStore(s => groupHasAnimation(s.doc, group))
  const sel = useStore(s => s.sel)
  const { putLayers, commit, moveGroup, renameGroup } = useStore.getState()
  const [renaming, setRenaming] = useState(false)
  const ids = members.map(l => l.id)
  const selected = ids.every(id => sel.includes(id))
  const visible = members.some(l => l.visible)
  const locked = members.every(l => l.locked)
  const setAll = (patch: Partial<Layer>) => (e: React.MouseEvent) => { e.stopPropagation(); putLayers(members.map(l => ({ ...l, ...patch } as Layer))); commit() }
  const move = (d: -1 | 1) => (e: React.MouseEvent) => { e.stopPropagation(); moveGroup(group, d) }
  return (
    <div className={'lrow grow' + (selected ? ' sel' : '') + (visible ? '' : ' hidden')} onClick={e => { pick(e, ids); if (!(e.shiftKey || e.metaKey || e.ctrlKey)) useStore.setState({ inspectGroup: group }) }}>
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
  const sel = useStore(s => s.sel)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  if (!layers.length) return <div className="empty-note"><b>No layers</b>Text, images and frames you add show up here.</div>
  const rows: React.ReactNode[] = []
  // walk the list unit by unit: a group (header + members) or a single layer
  const units: Layer[][] = []
  for (const l of layers) {
    const prev = units.at(-1)
    if (l.group && prev?.[0].group === l.group) prev.push(l)
    else units.push([l])
  }
  units.forEach((u, ui) => {
    const g = u[0].group
    const first = ui === 0, last = ui === units.length - 1
    if (!g) { rows.push(<LayerRow key={u[0].id} l={u[0]} canUp={!first} canDown={!last} selected={sel.includes(u[0].id)} />); return }
    const open = !closed.has(g)
    rows.push(<GroupRow key={g} group={g} members={u} first={first} last={last} open={open}
      onToggle={() => setClosed(c => { const n = new Set(c); if (n.has(g)) n.delete(g); else n.add(g); return n })} />)
    if (open) u.forEach((l, i) => rows.push(<LayerRow key={l.id} l={l} canUp={i > 0} canDown={i < u.length - 1} selected={sel.includes(l.id)} />))
  })
  return <>{rows}</>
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

type Tab = 'replace' | 'layers' | 'templates'
const TABS: [Tab, string][] = [['replace', 'Replace'], ['layers', 'Layers'], ['templates', 'Templates']]

export function LeftPanel() {
  const [tab, setTab] = useState<Tab>('replace')
  const count = useStore(s => s.doc.layers.length)
  const hasBg = useStore(s => !!s.bg)
  const tool = useStore(s => s.tool)
  const { addTextLayer, setTool, showToast } = useStore.getState()
  return (
    <aside className="side left">
      <div className="tabs" role="tablist">
        {TABS.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={'tab' + (tab === t ? ' on' : '')} onClick={() => setTab(t)}>{label}</button>
        ))}
      </div>
      <div className="scroll">
        {tab === 'replace' ? (
          <div className="pane">
            <div className="pane-head"><span className="eyebrow">Live fields</span>{count > 0 && <span className="rmeta">{count} fields</span>}</div>
            <p className="help">Type new text, swap images, or hide what you don't need. The layout stays where you placed it.</p>
            <ReplaceList />
          </div>
        ) : tab === 'layers' ? (
          <div className="pane">
            <div className="pane-head"><span className="eyebrow">Layers</span><span className="rmeta">Top layer first</span></div>
            <p className="help">Double-click a name to rename it. <kbd>Shift</kbd> click to pick several, then <kbd>Ctrl G</kbd> to group.</p>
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
      <div className="side-foot">
        <button className="btn" disabled={!hasBg} title="Adds a text layer centred on the canvas"
          onClick={() => { addTextLayer({ text: 'New text' }); showToast('Added in the centre. Drag it where you want it.') }}>
          <Icon.plus />Add text
        </button>
        <button className={'btn' + (tool === 'text' ? ' primary' : '')} disabled={!hasBg} title="Drag a box on the image (T)"
          onClick={() => setTool(tool === 'text' ? 'select' : 'text')}>
          <Icon.text />Draw box <kbd>T</kbd>
        </button>
        <button className="btn" disabled={!hasBg} title="Add a logo, sticker, GIF animation or video on top of the overlay (or drop / paste a file)" onClick={pickAndAddImage}>
          <Icon.image />Add media
        </button>
        <button className="btn" disabled={!hasBg} title="A shaped slot: drop a photo on it and it fits the shape" onClick={addFrame}>
          <Icon.frame />Add frame
        </button>
        <button className="btn" disabled={!hasBg} title="A round generator icon with a linked count (5 → 0): place each anywhere, double-click the icon to count down" onClick={() => void addGenerator()}>
          <img className="btn-img" src={generatorUrl} alt="" />Generator
        </button>
        <button className="btn" disabled={!hasBg} title="Your own picture with a linked hook count shown as claw marks (white at I and II, bloody at III, when the picture is eliminated)" onClick={() => void addHookCounter()}>
          <Icon.hook />Hook counter
        </button>
        <button className="btn" disabled={!hasBg} title="A tournament bracket: single or double elimination, any number of players. Results update live." onClick={openBracketDialog}>
          <Icon.bracket />Create bracket
        </button>
        <ShapeButton disabled={!hasBg} />
        <button className="btn" disabled={!hasBg} title="A table on the overlay: donors, top supporters, a leaderboard… with templates" onClick={openTableDialog}>
          <Icon.table />Generate table
        </button>
        <div className="chat-row" role="group" aria-label="Live chat">
          <span className="chat-row-lbl"><Icon.chat />Chat</span>
          {CHAT_SOURCES.map(p => (
            <button key={p} className="btn" disabled={!hasBg} onClick={() => addChatBox(p)}
              title={`Show your ${sourceLabel(p)} live comments on the overlay (via Social Stream Ninja). With a chat box already on the slide, ${sourceLabel(p)} is added to it.`}>
              {sourceLabel(p)}
            </button>
          ))}
        </div>
      </div>
    </aside>
  )
}
