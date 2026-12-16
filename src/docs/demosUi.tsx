import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Demo, Kbd, Seg, Toggle } from './ui'
import { MOD, useOnScreen } from './kit'

/* ---------------- Interface tour ---------------- */

const SPOTS: { id: string; n: number; title: string; body: ReactNode }[] = [
  { id: 'top', n: 1, title: 'Top bar', body: <>Project name, undo/redo, <b>Reset</b>, the <b>File</b> menu (open, save, new / reset project, import or replace the overlay, start a blank canvas, log out), <b>Docs</b>, <b>Go live</b> and <b>View result</b>.</> },
  { id: 'left', n: 2, title: 'Left panel', body: <>What is in your project, in four tabs: <b>Slides</b> (every slide top to bottom like PowerPoint, with <b>Take</b> to put one on air), <b>Replace</b> (quickly edit every text value and swap pictures), <b>Layers</b> (order, hide, group, rename) and <b>Templates</b> (save &amp; reuse). The <b>Add</b> buttons below put text, media, frames, shapes, widgets, live chat and weather on the overlay.</> },
  { id: 'tools', n: 3, title: 'Toolbar', body: <>Select <Kbd>V</Kbd> and Text <Kbd>T</Kbd> tools, the <b>+ Add</b> menu (text, image or video, frame, weather, shapes, generator, hook counter, bracket, table, live chat), zoom and fit, the transparency grid and <b>▶ Animations</b> to preview every animation.</> },
  { id: 'stage', n: 4, title: 'Canvas', body: <>Your overlay. Drag to move, pull a corner to resize, drop images to add them. Dropping on the right edge replaces the background instead.</> },
  { id: 'insp', n: 5, title: 'Inspector', body: <>Settings of whatever is selected, in tabs: the content first (text, media, players…), then <b>Style</b>, <b>Motion</b> and <b>Layout</b> (position, size, rotation). A dot on a tab means something is set there. Nothing selected: the canvas's <b>Scene</b> (background, weather) and <b>Tips &amp; keys</b>.</> },
  { id: 'live', n: 6, title: 'Go live', body: <>Turns on live mode and gives you the <b>Browser Source</b> URL for OBS. Every edit shows up in OBS within half a second.</> },
]

export function UiTour() {
  const [on, setOn] = useState(0)
  const [auto, setAuto] = useState(true)
  const ref = useRef<HTMLDivElement>(null)
  const visible = useOnScreen(ref)
  useEffect(() => {
    if (!auto || !visible) return
    const id = setInterval(() => setOn(i => (i + 1) % SPOTS.length), 3200)
    return () => clearInterval(id)
  }, [auto, visible])
  const pick = (i: number) => { setOn(i); setAuto(false) }
  const spot = SPOTS[on]
  return (
    <div className="tour reveal" ref={ref}>
      <div className="tour-app" data-on={spot.id}>
        <div className="tz top" onClick={() => pick(0)}>
          <span className="tb-brand"><i />Lyro</span><span className="tb-name">Ranked night overlay</span><span className="tb-chip">1920 × 1080</span>
          <span className="tb-sp" /><span className="tb-btn" /><span className="tb-btn" /><span className="tb-btn w">File</span>
          <span className="tz-live tb-btn w live" onClick={e => { e.stopPropagation(); pick(5) }}>● Go live</span><span className="tb-btn w primary">View result</span>
        </div>
        <div className="tz left" onClick={() => pick(1)}>
          <div className="tl-tabs"><span>Slides</span><b>Replace</b><span>Layers</span><span>Templates</span></div>
          {[70, 50, 62].map((w, i) => <div key={i} className="tl-card"><i /><span style={{ width: w + '%' }} /></div>)}
          <div className="tl-foot"><span /><span /><span /><span /></div>
        </div>
        <div className="tz stage" onClick={() => pick(3)}>
          <div className="tz tools" onClick={e => { e.stopPropagation(); pick(2) }}><i /><i /><b /><i className="play" /><b /><i /><i /></div>
          <div className="ts-board">
            <div className="ts-frame" /><div className="ts-text">LYRO LIVE</div><div className="ts-bar" />
          </div>
        </div>
        <div className="tz insp" onClick={() => pick(4)}>
          <div className="tl-tabs"><b>Text</b><span>Style</span><span>Motion</span><span>Layout</span></div>
          {['Text', 'Typography'].map(s => <div key={s} className="ti-sec"><b>{s}</b><span /><span /></div>)}
        </div>
        {SPOTS.map((s, i) => <button key={s.id} className={'tour-pin p-' + s.id + (i === on ? ' on' : '')} onClick={() => pick(i)} aria-label={s.title}>{s.n}</button>)}
      </div>
      <div className="tour-info" key={spot.id}>
        <span className="tour-n">{spot.n}</span>
        <div><b>{spot.title}</b><p>{spot.body}</p></div>
        <div className="tour-nav">
          <button onClick={() => pick((on + SPOTS.length - 1) % SPOTS.length)} aria-label="Previous">‹</button>
          <button onClick={() => pick((on + 1) % SPOTS.length)} aria-label="Next">›</button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Grouping ---------------- */

interface El { id: string; label: string; kind: string; x: number; y: number; w: number; h: number; group: string | null }
const START: El[] = [
  { id: 'cam', label: 'Webcam', kind: 'frame', x: 6, y: 18, w: 22, h: 52, group: null },
  { id: 'name', label: 'NOVA', kind: 'text', x: 32, y: 30, w: 30, h: 18, group: null },
  { id: 'role', label: 'Caster', kind: 'text', x: 32, y: 52, w: 22, h: 12, group: null },
  { id: 'live', label: '● LIVE', kind: 'image', x: 76, y: 10, w: 18, h: 14, group: null },
]

export function GroupDemo() {
  const [els, setEls] = useState(START)
  const [groups, setGroups] = useState<Record<string, string>>({})
  const [sel, setSel] = useState<string[]>([])
  const [inside, setInside] = useState(false)
  const [msg, setMsg] = useState('Shift-click Webcam, NOVA and Caster, then press Group.')
  const boardRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; start: El[] } | null>(null)

  const selGroup = (() => {
    if (!sel.length || inside) return null
    const g = els.find(e => e.id === sel[0])?.group
    return g && els.filter(e => e.group === g).every(e => sel.includes(e.id)) ? g : null
  })()

  const click = (e: React.PointerEvent, el: El) => {
    e.stopPropagation()
    if (e.shiftKey) {
      setInside(false)
      setSel(s => (s.includes(el.id) ? s.filter(x => x !== el.id) : [...s, el.id]))
      setMsg('Added to the selection. Shift-click again to remove.')
    } else if (!sel.includes(el.id) || inside) {
      if (el.group && !(inside && sel.includes(el.id))) {
        const members = els.filter(x => x.group === el.group).map(x => x.id)
        setSel(members); setInside(false)
        setMsg(`Picked the whole group "${groups[el.group]}". Double-click a member to pick it alone.`)
      } else if (!el.group) {
        setSel([el.id]); setInside(false)
        setMsg(`Picked ${el.label}. Drag to move it.`)
      }
    }
    drag.current = { x: e.clientX, y: e.clientY, start: els }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || !boardRef.current) return
    const r = boardRef.current.getBoundingClientRect()
    const dx = ((e.clientX - d.x) / r.width) * 100, dy = ((e.clientY - d.y) / r.height) * 100
    setEls(d.start.map(el => (sel.includes(el.id) ? { ...el, x: el.x + dx, y: el.y + dy } : el)))
  }
  const dbl = (el: El) => {
    if (!el.group) return
    setSel([el.id]); setInside(true)
    setMsg(`Inside the group: only ${el.label} is picked. Press Esc or click empty space to leave.`)
  }
  const group = () => {
    if (!sel.length) return
    const id = 'g' + Date.now()
    const name = 'Lower third'
    setGroups(g => ({ ...g, [id]: name }))
    setEls(es => es.map(e => (sel.includes(e.id) ? { ...e, group: id } : e)))
    setInside(false)
    setMsg(`Grouped as "${name}". Now one click picks all of them, and they move and scale together.`)
  }
  const ungroup = () => {
    if (!selGroup) return
    setEls(es => es.map(e => (e.group === selGroup ? { ...e, group: null } : e)))
    setMsg('Ungrouped: the elements are separate again.')
  }
  const key = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); if (e.shiftKey) ungroup(); else group() }
    if (e.key === 'Escape') { setSel([]); setInside(false) }
  }
  const box = (() => {
    const s = els.filter(e => sel.includes(e.id))
    if (!s.length) return null
    const x0 = Math.min(...s.map(e => e.x)), y0 = Math.min(...s.map(e => e.y))
    return { x: x0, y: y0, w: Math.max(...s.map(e => e.x + e.w)) - x0, h: Math.max(...s.map(e => e.y + e.h)) - y0 }
  })()
  const loose = els.filter(e => !e.group)
  const groupIds = [...new Set(els.map(e => e.group).filter(Boolean))] as string[]

  return (
    <Demo title="Groups: work like Photoshop / Canva"
      stage={
        <div className="g-board" ref={boardRef} tabIndex={0} onKeyDown={key} onPointerDown={() => { setSel([]); setInside(false) }} aria-label="Grouping playground">
          {els.map(el => (
            <div key={el.id} className={'g-el ' + el.kind + (sel.includes(el.id) ? ' sel' : '') + (el.group ? ' grouped' : '')}
              style={{ left: el.x + '%', top: el.y + '%', width: el.w + '%', height: el.h + '%' }}
              onPointerDown={e => click(e, el)} onPointerMove={move} onPointerUp={() => { drag.current = null }} onDoubleClick={() => dbl(el)}>
              {el.label}
            </div>
          ))}
          {box && sel.length > 0 && (
            <div className={'g-box' + (selGroup ? ' group' : '')} style={{ left: box.x + '%', top: box.y + '%', width: box.w + '%', height: box.h + '%' }}>
              {selGroup && <span>{groups[selGroup]}</span>}<i />
            </div>
          )}
        </div>}
      hint={<>Click the playground, then try <Kbd>{MOD} G</Kbd>, <Kbd>{MOD} Shift G</Kbd> and <Kbd>Esc</Kbd> on your keyboard too.</>}>
      <div className="d-row">
        <button className="d-btn primary" disabled={!sel.length || !!selGroup || inside} onClick={group}>Group <Kbd>{MOD} G</Kbd></button>
        <button className="d-btn" disabled={!selGroup} onClick={ungroup}>Ungroup</button>
        <button className="d-btn ghost" onClick={() => { setEls(START); setGroups({}); setSel([]); setInside(false); setMsg('Reset. Shift-click a few elements to begin.') }}>Reset</button>
      </div>
      <div className="g-msg" key={msg}>{msg}</div>
      <div className="g-tree">
        <div className="g-tree-h">Layers</div>
        {groupIds.map(g => (
          <div key={g}>
            <div className={'g-node parent' + (selGroup === g ? ' sel' : '')}>▾ <b>{groups[g]}</b></div>
            {els.filter(e => e.group === g).map(e => <div key={e.id} className={'g-node child' + (sel.includes(e.id) && inside ? ' sel' : '')}>{e.label}</div>)}
          </div>
        ))}
        {loose.map(e => <div key={e.id} className={'g-node' + (sel.includes(e.id) ? ' sel' : '')}>{e.label}</div>)}
      </div>
    </Demo>
  )
}

/* ---------------- Templates ---------------- */

type TplStep = 'design' | 'saved' | 'blank' | 'inserted'

export function TemplatesDemo() {
  const [step, setStep] = useState<TplStep>('design')
  const [size, setSize] = useState<'1080' | '720'>('1080')
  const showEls = step === 'design' || step === 'saved' || step === 'inserted'
  return (
    <Demo title="Templates remember where they were"
      stage={
        <div className="t-wrap">
          <div className={'t-canvas' + (size === '720' && step === 'inserted' ? ' small' : '')}>
            <span className="t-size">{step === 'inserted' ? (size === '1080' ? '1920 × 1080' : '1280 × 720') : '1920 × 1080'}</span>
            {showEls && (
              <div className={'t-group' + (step === 'inserted' ? ' pop' : '') + (step === 'saved' ? ' flash' : '')} key={step + size}>
                <div className="t-cam" /><div className="t-name">NOVA</div><div className="t-role">Caster</div>
                <span className="t-coord mono">x 120 · y 640</span>
              </div>
            )}
            {step === 'blank' && <div className="t-empty">Empty canvas: pick the template on the right</div>}
          </div>
          <div className="t-panel">
            <div className="t-panel-h">Templates</div>
            {step !== 'design' ? (
              <button className={'t-card' + (step === 'saved' ? ' new' : '') + (step === 'blank' ? ' pulse' : '')} onClick={() => setStep('inserted')}>
                <span className="t-thumb"><i /><b /><em /></span><span>Lower third<small>3 layers · animations</small></span>
              </button>
            ) : <div className="t-none">No templates yet</div>}
          </div>
        </div>}
      hint={<>Templates are stored in this browser and keep their images, custom fonts, animations and position.</>}>
      <ol className="t-steps">
        <li className={step === 'design' ? 'on' : 'done'}><button className="d-btn" onClick={() => setStep('saved')} disabled={step !== 'design'}>1 · Save as template</button></li>
        <li className={step === 'saved' ? 'on' : step === 'design' ? '' : 'done'}><button className="d-btn" onClick={() => setStep('blank')} disabled={step !== 'saved'}>2 · New project</button></li>
        <li className={step === 'blank' ? 'on' : step === 'inserted' ? 'done' : ''}><button className="d-btn" onClick={() => setStep('inserted')} disabled={step !== 'blank'}>3 · Click the template</button></li>
      </ol>
      <div className="d-field"><span className="d-lbl">New canvas size</span>
        <Seg label="Canvas size" value={size} onChange={setSize} options={[{ value: '1080', label: '1920 × 1080' }, { value: '720', label: '1280 × 720' }]} />
      </div>
      <p className="d-note">{step === 'inserted'
        ? size === '1080' ? 'Back at the exact spot it was saved from, as one parent group with its elements inside.' : 'Different canvas size: position and size are scaled to fit, so it lands in the same place relative to the canvas.'
        : 'Follow the steps: save, start over, insert.'}</p>
      {step === 'inserted' && <button className="d-btn ghost" onClick={() => setStep('design')}>Start again</button>}
    </Demo>
  )
}

/* ---------------- Export ---------------- */

const SOURCES = {
  still: { label: 'Still image', sub: 'PNG · JPG · WebP', out: [{ f: 'PNG', d: 'Full size, transparent areas kept.' }] },
  anim: { label: 'Animated', sub: 'GIF · animated WebP', out: [{ f: 'GIF', d: '256 colours, soft edges flattened on a matte colour. Choose fps & size.' }, { f: 'MP4', d: 'H.264, best quality, no transparency (fill colour).' }] },
  video: { label: 'Video', sub: 'MP4 · WebM · MOV', out: [{ f: 'MP4', d: 'H.264 via WebCodecs (Chrome / Edge).' }, { f: 'GIF', d: 'For places that only take GIFs.' }] },
  blank: { label: 'Blank canvas', sub: 'no overlay, custom size', out: [{ f: 'PNG', d: 'When nothing moves.' }, { f: 'GIF / MP4', d: 'Offered as soon as a layer has an animation, exactly one loop long.' }] },
} as const

export function ExportDemo() {
  const [src, setSrc] = useState<keyof typeof SOURCES>('still')
  const [anims, setAnims] = useState(false)
  const s = SOURCES[src]
  const out = src === 'still' && anims ? [...s.out, { f: 'GIF / MP4', d: 'Animations on a still overlay export as GIF or MP4 too.' }] : s.out
  return (
    <Demo title="What can I export?"
      stage={
        <div className="x-flow">
          <div className="x-src">{(Object.keys(SOURCES) as (keyof typeof SOURCES)[]).map(k => (
            <button key={k} className={k === src ? 'on' : ''} onClick={() => setSrc(k)}><b>{SOURCES[k].label}</b><span>{SOURCES[k].sub}</span></button>
          ))}</div>
          <div className="x-arrow"><svg viewBox="0 0 60 20"><path d="M0 10H52M44 3l8 7-8 7" /></svg></div>
          <div className="x-out" key={src + anims}>{out.map((o, i) => (
            <div key={o.f} className="x-card" style={{ ['--i' as string]: i }}><b>{o.f}</b><span>{o.d}</span></div>
          ))}</div>
        </div>}
      hint={<>Open the result with <b>View result</b> (<Kbd>{MOD} E</Kbd>). Every finished render is also published to your OBS live link.</>}>
      {src === 'still' && <Toggle label="Layers have animations" on={anims} onChange={setAnims} />}
    </Demo>
  )
}

/* ---------------- Live to OBS ---------------- */

export function LiveFlow() {
  const [text, setText] = useState('LYRO LIVE')
  const [shown, setShown] = useState('LYRO LIVE')
  const [packets, setPackets] = useState<number[]>([])
  const last = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // like the editor: changes are sent at most every ~400 ms
  const send = (v: string) => {
    const id = Date.now() + Math.random()
    setPackets(p => [...p.slice(-6), id])
    setTimeout(() => setShown(v), 900)
    setTimeout(() => setPackets(p => p.filter(x => x !== id)), 1500)
    last.current = Date.now()
  }
  const change = (v: string) => {
    setText(v)
    if (timer.current) clearTimeout(timer.current)
    const wait = Math.max(0, 400 - (Date.now() - last.current))
    timer.current = setTimeout(() => send(v), wait)
  }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  return (
    <Demo title="How live mode reaches OBS" wide
      stage={
        <div className="lf">
          <div className="lf-node ed">
            <span className="lf-h">Lyro editor</span>
            <input className="lf-in" value={text} maxLength={22} onChange={e => change(e.target.value)} aria-label="Type to send live" />
            <span className="lf-s">Type here ↑</span>
          </div>
          <div className="lf-pipe">
            <svg viewBox="0 0 200 40" preserveAspectRatio="none"><path d="M0 20H200" /></svg>
            {packets.map(id => <i key={id} className="lf-packet" />)}
            <span className="lf-cap">scene JSON · a few KB</span>
          </div>
          <div className="lf-node sb">
            <span className="lf-h">Supabase</span>
            <span className="lf-chip">Realtime</span><span className="lf-chip">Storage</span>
            <span className="lf-s">images & fonts uploaded once</span>
          </div>
          <div className="lf-pipe">
            <svg viewBox="0 0 200 40" preserveAspectRatio="none"><path d="M0 20H200" /></svg>
            {packets.map(id => <i key={id} className="lf-packet late" />)}
            <span className="lf-cap">/obs/&lt;id&gt;</span>
          </div>
          <div className="lf-node obs">
            <span className="lf-h">OBS Browser Source</span>
            <div className="lf-screen"><span key={shown}>{shown || ' '}</span></div>
            <span className="lf-s">draws it with the same renderer</span>
          </div>
        </div>}
      hint={<>Your OBS link never changes: the same URL works on every device you log in from, and animations keep playing on top of a moving background.</>} />
  )
}

/* ---------------- Shortcuts ---------------- */

const SHORTCUTS: { keys: string[]; what: string; area: string }[] = [
  { keys: [MOD, 'Z'], what: 'Undo', area: 'Edit' },
  { keys: [MOD, 'Shift', 'Z'], what: 'Redo (also Ctrl Y)', area: 'Edit' },
  { keys: [MOD, 'D'], what: 'Duplicate selection', area: 'Edit' },
  { keys: [MOD, 'A'], what: 'Select all visible layers', area: 'Edit' },
  { keys: ['Delete'], what: 'Delete selection (also Backspace)', area: 'Edit' },
  { keys: ['Arrows'], what: 'Nudge 1 px (one undo step per press)', area: 'Edit' },
  { keys: ['Shift', 'Arrows'], what: 'Nudge 10 px', area: 'Edit' },
  { keys: ['Enter'], what: 'Edit the selected text on the canvas', area: 'Edit' },
  { keys: ['Esc'], what: 'Stop editing / leave a group / deselect', area: 'Edit' },
  { keys: [MOD, 'G'], what: 'Group selection', area: 'Layers' },
  { keys: [MOD, 'Shift', 'G'], what: 'Ungroup', area: 'Layers' },
  { keys: [MOD, 'Shift', 'H'], what: 'Hide / show selection', area: 'Layers' },
  { keys: ['V'], what: 'Select & move tool', area: 'Tools' },
  { keys: ['T'], what: 'Text tool: drag a box on the canvas', area: 'Tools' },
  { keys: ['Space'], what: 'Play / pause a video or GIF overlay', area: 'Tools' },
  { keys: [MOD, 'V'], what: 'Paste an image as a layer (or into the selected frame)', area: 'Files' },
  { keys: [MOD, 'S'], what: 'Save project (.lyro)', area: 'Files' },
  { keys: [MOD, 'O'], what: 'Open project', area: 'Files' },
  { keys: [MOD, 'E'], what: 'View result / export', area: 'Files' },
]

const keyName = (e: KeyboardEvent | React.KeyboardEvent) => {
  const k = e.key
  if (k.startsWith('Arrow')) return 'Arrows'
  if (k === ' ') return 'Space'
  if (k === 'Escape') return 'Esc'
  if (k === 'Backspace') return 'Delete'
  return k.length === 1 ? k.toUpperCase() : k
}

export function ShortcutsDemo() {
  const [pressed, setPressed] = useState<string[] | null>(null)
  const [filter, setFilter] = useState('')
  const matches = (keys: string[]) => !!pressed && keys.length === pressed.length && keys.every(k => pressed.includes(k))
  const onKey = (e: React.KeyboardEvent) => {
    if (['Control', 'Meta', 'Shift', 'Alt', 'Tab'].includes(e.key)) return
    e.preventDefault()
    const combo = [...(e.ctrlKey || e.metaKey ? [MOD] : []), ...(e.shiftKey ? ['Shift'] : []), keyName(e)]
    setPressed(combo)
  }
  const list = SHORTCUTS.filter(s => (s.what + s.area + s.keys.join(' ')).toLowerCase().includes(filter.toLowerCase()))
  const hit = pressed && SHORTCUTS.find(s => matches(s.keys))
  return (
    <div className="sc reveal">
      <div className="sc-tester" tabIndex={0} onKeyDown={onKey} aria-label="Shortcut tester: focus and press keys">
        {pressed ? <div className="sc-combo" key={pressed.join('+')}>{pressed.map(k => <Kbd key={k}>{k}</Kbd>)}</div> : <span className="sc-ph">Click here, then press a shortcut</span>}
        <div className="sc-result">{pressed ? hit ? <><b>{hit.what}</b> · {hit.area}</> : 'Not a Lyro shortcut' : 'Browser shortcuts are paused while this box has focus'}</div>
      </div>
      <input className="d-in sc-filter" placeholder="Filter shortcuts…" value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter shortcuts" />
      <div className="sc-list">
        {list.map(s => (
          <div key={s.what} className={'sc-row' + (matches(s.keys) ? ' hit' : '')}>
            <span className="sc-keys">{s.keys.map(k => <Kbd key={k}>{k}</Kbd>)}</span>
            <span className="sc-what">{s.what}</span>
            <span className="sc-area">{s.area}</span>
          </div>
        ))}
        {!list.length && <div className="sc-none">No shortcut matches “{filter}”.</div>}
      </div>
    </div>
  )
}

/* ---------------- Blank canvas sizes ---------------- */

const PRESETS: [string, number, number][] = [['Full HD', 1920, 1080], ['HD', 1280, 720], ['Vertical', 1080, 1920], ['Square', 1080, 1080]]

export function CanvasSizeDemo() {
  const [w, setW] = useState(1920)
  const [h, setH] = useState(1080)
  const clampSize = (v: number) => Math.min(8192, Math.max(16, Math.round(v) || 16))
  const k = 220 / Math.max(w, h)
  return (
    <Demo title="Start a blank canvas"
      stage={
        <div className="cs-stage">
          <div className="cs-box" style={{ width: w * k, height: h * k }}><span className="mono">{w} × {h}</span></div>
        </div>}
      hint={<>File → <b>Start blank canvas</b>, or the size buttons on the empty start screen (with a custom width × height form). Any size from 16 to 8192 px per side.</>}>
      <div className="cs-presets">
        {PRESETS.map(([n, pw, ph]) => (
          <button key={n} className={'d-btn' + (pw === w && ph === h ? ' primary' : '')} onClick={() => { setW(pw); setH(ph) }}>{n}<small>{pw}×{ph}</small></button>
        ))}
      </div>
      <div className="d-grid2">
        <label className="d-field"><span className="d-lbl">Width</span><input className="d-in mono" type="number" min={16} max={8192} value={w} onChange={e => setW(clampSize(Number(e.target.value)))} /></label>
        <label className="d-field"><span className="d-lbl">Height</span><input className="d-in mono" type="number" min={16} max={8192} value={h} onChange={e => setH(clampSize(Number(e.target.value)))} /></label>
      </div>
    </Demo>
  )
}
