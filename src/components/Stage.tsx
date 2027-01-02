import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AddMenu } from './AddMenu'
import { BlankStart } from './BlankStart'
import { selectedGroup, useStore } from '../store'
import { clickUnit, stepIn } from '../lib/groups'
import { adjAt, itemsLayout, itemsSlotAt } from '../lib/itemsDraw'
import { pickItemsSlot, setSlotAdj } from '../lib/items'
import { adBreakOf, adsAnimating, hiddenByAds } from '../lib/ads'
import { onPopWake, popAnimating } from '../lib/itemsPop'
import { setAdBreak } from '../lib/gameSet'
import { adsOf, switchAd } from '../lib/adContent'
import type { BracketLayer, FrameLayer, ImageLayer, ItemsLayer, Layer, ScreenQuad, TableColumn, TableLayer, TextLayer } from '../types'
import { quadOk } from '../lib/screens'
import { Icon } from './icons'
import { drawScene, frameImageRect } from '../lib/render'
import { ensureFonts } from '../lib/fonts'
import { boundsOf, isAuto, layerHeight, layerRect, layerX, layerY, rotationOf, snapMove, type Rect } from '../lib/geometry'
import { BG_ASSET, scaleLayer } from '../lib/layers'
import { animatingAt, groupAnimatingAt, groupPassLength, hasAnimations, timelineLength } from '../lib/anim'
import { loadSample, openAnyFile, pickAndFillFrame, pickAndImportBackground } from '../lib/actions'
import { createFrameReader, formatTime, isAnimated, type Background } from '../lib/background'
import { movingAssets } from '../lib/media'
import { advanceCounter } from '../lib/generator'
import { hasEndlessLoops, hasSmoothMotion } from '../lib/loops'
import { carRiders, carTextOff, carouselsMoving, hasCarousel, isCarousel, itemBoxes, nextRoll, rollingNow } from '../lib/carousel'
import { followBox, selectCarouselItem } from '../lib/carouselActions'
import { marksAnimating } from '../lib/marks'
import { onElimPreview } from '../lib/elimFx'
import { onFxReady } from '../lib/gl3d'
import { bracketHit, bracketStretch } from '../lib/bracketDraw'
import { pickWinner } from '../lib/bracketActions'
import { onChat } from '../lib/chatFeed'
import { chatAnimating } from '../lib/chatDraw'
import { bracketsAnimating } from '../lib/bracketAnim'
import { MAX_ROW_H, MIN_ROW_H, rowHForHeight, tableHeightFor, tableLines, tablesAnimating } from '../lib/tableDraw'

type Handle = 'w' | 'e' | 's' | 'se'
type Resize = { kind: `resize-${Handle}`; id: string; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number; osize: number; moved: boolean; ounit?: number; obracket?: BracketLayer; riders?: TextLayer[] }
type Drag =
  | { kind: 'draw'; sx: number; sy: number }
  | Resize
  /** move the selected layers; `orig` holds them with resolved positions */
  /** `raw`: the layers as they were (auto-centred ones keep null x / y), `t0` / `far`: when it started and
   *  how far (screen px) the pointer got, to tell a wobbly click from a drag */
  | { kind: 'move'; orig: Layer[]; raw: Layer[]; box: Rect; sx: number; sy: number; moved: boolean; t0: number; far: number }
  /** scale the selected layers together from the selection box corner */
  | { kind: 'scale'; orig: Layer[]; box: Rect; sx: number; sy: number; moved: boolean }
  /** turn a picture / frame around its centre: `a0` the pointer's angle and `r0` the layer's turn at the start */
  | { kind: 'rotate'; id: string; sx: number; sy: number; cx: number; cy: number; a0: number; r0: number; moved: boolean }
  /** move a Player's Item picture inside its slot (offsets are shares of the slot: `rw`, `rh` its size) */
  | { kind: 'ipan'; id: string; part: 'pic' | 'gear'; i: number; sx: number; sy: number; ox: number; oy: number; rw: number; rh: number; moved: boolean }
  /** move the image inside a frame */
  | { kind: 'pan'; id: string; sx: number; sy: number; px: number; py: number; ovx: number; ovy: number; moved: boolean }
  /** a table's column line (between column i and i + 1) or row line (under row i) */
  | { kind: 'tcol' | 'trow'; id: string; i: number; sx: number; sy: number; cols: TableColumn[]; rowH: number; perPx: number; k: number; moved: boolean }

type DropTarget = 'element' | 'background'

/**
 * Resizing a turned picture / frame: the pointer's move is measured along the layer's own axes, and the
 * corner (or side) opposite the handle stays where it is on screen.
 */
function resizeTurned(l: Layer, d: Resize, h: Handle, dx: number, dy: number, free: boolean, deg: number) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  const p = resizePatch(l, d, h, dx * c + dy * s, -dx * s + dy * c, free)
  const w = p.w ?? d.ow, hh = 'h' in p && typeof p.h === 'number' ? p.h : d.oh
  // the fixed point in the layer's own frame (from its centre): the left edge for the west handle, else the top-left
  const fx0 = h === 'w' ? d.ow / 2 : -d.ow / 2, fy0 = -d.oh / 2
  const fx1 = h === 'w' ? w / 2 : -w / 2, fy1 = -hh / 2
  const turn = (x: number, y: number) => [x * c - y * s, x * s + y * c]
  const [ax, ay] = turn(fx0, fy0), [bx, by] = turn(fx1, fy1)
  const cx = d.ox + d.ow / 2 + ax - bx, cy = d.oy + d.oh / 2 + ay - by
  return { ...p, x: Math.round(cx - w / 2), y: Math.round(cy - hh / 2) }
}

/** Compute the patch for resizing a layer by handle `h` with pointer delta (dx, dy). */
function resizePatch(l: Layer, d: Resize, h: Handle, dx: number, dy: number, free: boolean): Partial<Layer> & { w?: number; h?: number } {
  const { ox, oy, ow, oh } = d
  if (l.kind === 'table') {
    // sides: wider / narrower only; bottom: taller / shorter rows only (text keeps its size);
    // corner: the whole table scales like a picture
    const unit = d.ounit ?? ow / 900
    if (h === 'e' || h === 'w') {
      const w = Math.max(160, Math.round(h === 'e' ? ow + dx : ow - dx))
      const next = { ...l, w, unit }
      return { w, unit, h: tableHeightFor(next, w), x: h === 'w' ? Math.round(ox + ow - w) : ox, y: oy }
    }
    if (h === 's') {
      const base = { ...l, unit }
      const rowH = rowHForHeight(base, Math.max(40, oh + dy))
      const next = { ...base, rowH }
      return { unit, rowH, h: tableHeightFor(next, l.w), x: ox, y: oy }
    }
    const k = Math.max(0.1, Math.max((ow + dx) / ow, (oh + dy) / oh))
    const w = Math.max(160, Math.round(ow * k))
    const patch = d.ounit != null ? { unit: d.ounit * (w / ow) } : {}
    return { w, ...patch, h: tableHeightFor({ ...l, w, ...patch }, w), x: ox, y: oy }
  }
  if (l.kind === 'text') {
    if (h === 'e') return { w: Math.max(20, Math.round(ow + dx)), x: ox, y: oy }
    if (h === 'w') { const w = Math.max(20, Math.round(ow - dx)); return { w, x: Math.round(ox + ow - w), y: oy } }
    // corner scales the text: width and font size together
    const k = Math.max(0.1, (ow + dx) / ow)
    return { w: Math.round(ow * k), size: Math.max(6, Math.round(d.osize * k)), x: ox, y: oy }
  }
  // a bracket: a side stretches it along that axis only (its rounds / matches spread out), a corner scales it all
  if (l.kind === 'bracket' && d.obracket && h !== 'se') {
    const p = bracketStretch(d.obracket, h === 's' ? 'y' : 'x', h === 'e' ? ow + dx : h === 'w' ? ow - dx : oh + dy)
    return { ...p, x: h === 'w' ? Math.round(ox + ow - (p.w ?? ow)) : ox, y: oy }
  }
  // Shift temporarily flips the aspect lock; a bracket's corner keeps its proportions (its layout decides them)
  const keep = l.kind === 'bracket' || l.lockAspect !== free
  const ratio = ow / oh
  let w = ow, hgt = oh, x = ox
  if (h === 'e') w = ow + dx
  else if (h === 'w') { w = ow - dx }
  else if (h === 's') hgt = oh + dy
  else { w = ow + dx; hgt = oh + dy }
  if (keep) {
    if (h === 's') w = hgt * ratio
    else if (h === 'se') { const k = Math.max((ow + dx) / ow, (oh + dy) / oh); w = ow * k; hgt = oh * k }
    else hgt = w / ratio
  }
  w = Math.max(4, Math.round(w)); hgt = Math.max(4, Math.round(hgt))
  if (h === 'w') x = Math.round(ox + ow - w)
  return { w, h: hgt, x, y: oy }
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const resolved = (l: Layer, W: number, H: number): Layer => ({ ...l, x: layerX(l, W), y: layerY(l, H) })

/** CSS clip-path matching a frame shape, for the editor's placeholder label and hit area. */
function frameClip(l: FrameLayer) {
  if (l.shape === 'circle') return 'ellipse(50% 50% at 50% 50%)'
  if (l.shape === 'hexagon') return 'polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)'
  if (l.shape === 'diamond') return 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)'
  return undefined
}

function useElementSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

function InlineEditor({ l, W, H }: { l: TextLayer; W: number; H: number }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const { setLayer, commit, setEditing } = useStore.getState()
  useEffect(() => { ref.current?.focus(); ref.current?.select() }, [])
  const finish = () => { commit(); setEditing(null) }
  return (
    <textarea
      ref={ref}
      className="inline-edit"
      spellCheck={false}
      value={l.text}
      onChange={e => setLayer(l.id, { text: e.target.value })}
      onBlur={finish}
      onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.currentTarget.blur() }
      }}
      style={{
        left: layerX(l, W), top: layerY(l, H), width: l.w, height: layerHeight(l),
        font: `${l.weight} ${l.size}px "${l.font}"`, lineHeight: l.lh, letterSpacing: l.track + 'px',
        // justify: CSS spreads lines that end in a line break only through text-align-last
        textAlign: l.align, textAlignLast: l.align === 'justify' ? 'justify' : undefined, color: l.c1,
      }}
    />
  )
}

const seekVideo = (v: HTMLVideoElement, t: number) => { v.currentTime = t }

/** Drives the background frame: static image, or play/scrub for video and animated GIF. */
function usePlayback(bg: Background | null, frameRef: React.RefObject<CanvasImageSource | null>, redraw: () => void) {
  useEffect(() => {
    if (!bg) { frameRef.current = null; return }
    if (bg.kind === 'image') { frameRef.current = bg.img; redraw(); return }

    const reader = createFrameReader(bg, { shareVideo: true })
    const video = bg.kind === 'video' ? bg.video : null // the overlay's own <video>, driven directly while previewing
    const duration = bg.duration
    let alive = true, raf = 0, busy = false, lastPush = 0
    const store = useStore.getState
    const show = async (t: number) => {
      if (busy) return
      busy = true
      try { const src = await reader.get(t); if (alive) { frameRef.current = src; redraw() } } finally { busy = false }
    }
    const pushPlayhead = (t: number, now: number) => {
      if (now - lastPush > 66) { lastPush = now; store().setPlayhead(t) } // ~15 Hz is plenty for the UI
    }

    const play = () => {
      cancelAnimationFrame(raf)
      if (video) {
        seekVideo(video, store().playhead)
        video.play().catch(() => store().setPlaying(false))
        const loop = (now: number) => {
          if (!alive) return
          frameRef.current = video
          redraw()
          pushPlayhead(video.currentTime, now)
          raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
      } else {
        const start = performance.now() - store().playhead * 1000
        const loop = (now: number) => {
          if (!alive) return
          const t = ((now - start) / 1000) % duration
          show(t)
          pushPlayhead(t, now)
          raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
      }
    }
    const pause = () => {
      cancelAnimationFrame(raf)
      video?.pause()
      show(store().playhead)
    }

    if (store().playing) play(); else pause()
    const unsub = useStore.subscribe((s, p) => {
      if (s.playing !== p.playing) { if (s.playing) play(); else pause() }
      else if (!s.playing && s.playhead !== p.playhead) show(s.playhead)
    })
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      unsub()
      video?.pause()
      reader.dispose()
    }
  }, [bg, frameRef, redraw])
}

/**
 * Video / animated GIF elements, looping text effects and snow run on their own, so keep redrawing while
 * any is on the canvas: every frame for video, 30 fps when only text effects / snow move (they are designed
 * for it, and it halves the cost).
 */
function useMediaPlayback(redraw: () => void) {
  // video / GIF elements and running text need every frame (smooth motion); effects and snow get 30 fps
  const media = useStore(s => movingAssets(s.doc, s.assets).length > 0 || hasSmoothMotion(s.doc))
  const fx = useStore(s => hasEndlessLoops(s.doc))
  // a carousel rests at 30 fps and hands over at every frame
  const car = useStore(s => hasCarousel(s.doc))
  useEffect(() => {
    if (!media && !fx) return
    let raf = 0, last = 0
    const loop = (now: number) => {
      if (media || (car && carouselsMoving(useStore.getState().doc, performance.now() / 1000)) || now - last >= 1000 / 30 - 2) { last = now; redraw() }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [media, fx, car, redraw])
}

/**
 * Moving / zooming a Player's Item picture: the wheel zooms it (one undo step once the wheel rests);
 * Esc, picking something else or the card going away ends it.
 */
function useItemsEdit(boardRef: React.RefObject<HTMLDivElement | null>) {
  const ed = useStore(s => s.itemsEdit)
  const sel = useStore(s => s.sel)
  const exists = useStore(s => !!s.itemsEdit && s.doc.layers.some(l => l.id === s.itemsEdit!.id && l.kind === 'items' && l.visible))
  useEffect(() => {
    if (ed && (!exists || !sel.includes(ed.id))) useStore.setState({ itemsEdit: null })
  }, [ed, exists, sel])
  useEffect(() => {
    const board = boardRef.current
    if (!ed || !board) return
    let t = 0
    const wheel = (e: WheelEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]')
      if (el?.dataset.layer !== ed.id) return
      e.preventDefault()
      const l = useStore.getState().doc.layers.find(x => x.id === ed.id)
      if (l?.kind !== 'items') return
      // both width and height, keeping its proportions
      const a = adjAt(l, ed.part, ed.i), f = Math.exp(-e.deltaY * 0.0015)
      setSlotAdj(ed.id, ed.part, ed.i, { w: (a.w ?? a.z) * f, h: (a.h ?? a.z) * f })
      clearTimeout(t)
      t = window.setTimeout(() => useStore.getState().commit(), 300)
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') useStore.setState({ itemsEdit: null }) }
    board.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key)
    return () => { board.removeEventListener('wheel', wheel); window.removeEventListener('keydown', key); clearTimeout(t); useStore.getState().commit() }
  }, [ed, boardRef])
}

/** The slot whose picture is being moved / zoomed, outlined on the card. */
function SlotOutline({ l }: { l: ItemsLayer }) {
  const ed = useStore(s => s.itemsEdit)
  if (!ed || ed.id !== l.id) return null
  const r = (ed.part === 'pic' ? itemsLayout(l).pics : itemsLayout(l).gear)[ed.i]
  if (!r) return null
  return <span className="slot-edit" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />
}

/** Show / hide the ad break, right on the canvas toolbar (the Replace tab has it too, with its settings). */
function AdsToggle() {
  const ads = useStore(s => adBreakOf(s.doc))
  const doc = useStore(s => s.doc)
  if (!ads) return null
  const { list, current } = adsOf(doc, ads)
  return <>
    <div className="tsep" />
    <button className={'tool anim-play' + (ads.on ? ' on' : '')} onClick={() => setAdBreak(!ads.on)}
      title={ads.on ? 'Hide ads: the scoreboard grows back to fill the canvas' : 'Show ads: the scoreboard shrinks to make room for the ad blocks'}>
      <Icon.group /><span>{ads.on ? 'Hide ads' : 'Show ads'}</span>
    </button>
    {list.length > 1 && (
      <select className="tool ad-pick" value={current} aria-label="Ad in the blocks" title="Which ad is in the blocks (switches live)" onChange={e => switchAd(Number(e.target.value))}>
        {list.map((v, i) => <option key={v.id} value={i}>{v.name}</option>)}
      </select>
    )}
    <button className="tool" onClick={() => useStore.setState({ adsOpen: true })} title="Edit the ads: each one's texts and pictures, the blocks' colours" aria-label="Edit ads"><Icon.file /></button>
  </>
}

/**
 * An ad break switching on / off, or a Player's Item flying in / out: redraw every frame until it
 * settles (and again when an item's stay is up and it starts leaving).
 */
function useAdsAnim(redraw: () => void) {
  const ads = useStore(s => s.doc.ads)
  const cues = useStore(s => s.doc.layers.map(l => (l.kind === 'items' ? `${l.id}:${l.pop.cue}:${l.pop.hideCue}` : '')).join())
  useEffect(() => {
    let raf = 0, frames = 0
    const loop = () => {
      redraw()
      // the first frames register the change; then run while anything still moves
      raf = frames++ < 2 || adsAnimating() || popAnimating() ? requestAnimationFrame(loop) : 0
    }
    raf = requestAnimationFrame(loop)
    const off = onPopWake(() => { if (!raf) { frames = 0; raf = requestAnimationFrame(loop) } })
    return () => { cancelAnimationFrame(raf); off() }
  }, [ads, cues, redraw])
}

/** A bracket result changing animates (the winner travels to the next match): redraw until it settles. */
function useBracketAnim(redraw: () => void) {
  // bracket results (and the view switching) and table rows: both animate when they change
  const results = useStore(s => s.doc.layers.map(l => (l.kind === 'bracket' ? l.id + l.view + JSON.stringify(l.results) + l.players.length : l.kind === 'table' ? l.id + JSON.stringify(l.rows) : '')).join('|'))
  useEffect(() => {
    let raf = 0, frames = 0
    const loop = () => {
      redraw()
      // the first frames register the change; then run while anything is still moving
      if (frames++ < 2 || bracketsAnimating() || tablesAnimating()) raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [results, redraw])
}

/** A new comment (or an avatar that finished loading) redraws; keep going while comments slide in or fade out. */
function useChatPlayback(redraw: () => void) {
  useEffect(() => {
    let raf = 0
    const loop = () => {
      redraw()
      raf = chatAnimating(useStore.getState().doc) ? requestAnimationFrame(loop) : 0
    }
    const unsub = onChat(() => { if (!raf) raf = requestAnimationFrame(loop) })
    return () => { unsub(); cancelAnimationFrame(raf) }
  }, [redraw])
}

/** An eliminated mark switching on / off animates (darken + skull pop): keep redrawing until it settles. */
function useMarkAnim(redraw: () => void) {
  // only marks switching matter (not every move while dragging, which re-ran this before)
  const marks = useStore(s => s.doc.layers.filter(l => l.dead || (l.kind === 'text' && (l.countMode === 'roman' || l.claw))).map(l => l.id + (l.dead ? '!' : '') + (l.kind === 'text' ? l.text : '')).join())
  // the eliminated effect's settings (a looping one keeps the loop running)
  const fx = useStore(s => s.doc.elimFx)
  useEffect(() => {
    let raf = 0, frames = 0
    const loop = () => {
      redraw()
      // the first frames register the change; then run while anything is still moving
      if (frames++ < 2 || marksAnimating()) raf = requestAnimationFrame(loop)
      else raf = 0
    }
    raf = requestAnimationFrame(loop)
    // previewing the effect starts the loop again
    const unsub = onElimPreview(() => { frames = 0; if (!raf) raf = requestAnimationFrame(loop) })
    return () => { unsub(); cancelAnimationFrame(raf) }
  }, [marks, fx, redraw])
}

/** While previewing animations (all, or single replaying groups), redraw every frame; stop once nothing moves. */
function useAnimPreview(redraw: () => void) {
  const animStart = useStore(s => s.animStart)
  const replaying = useStore(s => Object.keys(s.groupReplay).length > 0)
  useEffect(() => {
    if (animStart == null && !replaying) { redraw(); return }
    let raf = 0
    const loop = (now: number) => {
      redraw()
      const s = useStore.getState()
      // a one-off preview stops after one full run (loops included); the toolbar's Play repeats until stopped
      if (s.animStart != null) {
        const t = (now - s.animStart) / 1000
        if (!animatingAt(s.doc, t) || (!s.animLoop && t >= timelineLength(s.doc))) s.setAnimPreview(false)
      }
      for (const [g, at] of Object.entries(s.groupReplay)) {
        const t = (now - at) / 1000
        if (!groupAnimatingAt(s.doc, g, t) || t >= groupPassLength(s.doc, g)) s.setGroupReplay(g, false)
      }
      const after = useStore.getState()
      if (after.animStart == null && !Object.keys(after.groupReplay).length) { redraw(); return }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [animStart, replaying, redraw])
}

function Timeline({ bg }: { bg: Extract<Background, { duration: number }> }) {
  const playhead = useStore(s => s.playhead)
  const playing = useStore(s => s.playing)
  const { setPlaying, setPlayhead } = useStore.getState()
  return (
    <div className="timeline">
      <button className="btn icon" onClick={() => setPlaying(!playing)} title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-label={playing ? 'Pause' : 'Play'}>
        {playing ? <Icon.pause /> : <Icon.play />}
      </button>
      <input type="range" min={0} max={bg.duration} step={0.01} value={Math.min(playhead, bg.duration)} aria-label="Playhead"
        onPointerDown={() => setPlaying(false)} onChange={e => { setPlaying(false); setPlayhead(Number(e.target.value)) }} />
      <span className="mono tl-time">{formatTime(Math.min(playhead, bg.duration))} / {formatTime(bg.duration)}</span>
      <span className="chip">{bg.kind === 'video' ? 'Video' : 'Animated'} · {bg.name.split('.').pop()?.toUpperCase()}</span>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="dropzone">
      <div className="big-ico"><Icon.upload /></div>
      <h2>Drop your overlay image</h2>
      <p>PNG, JPG, WebP, or an animated GIF / MP4. The canvas takes the size of your file, and transparency is kept. You can also drop a <span className="mono">.lyro</span> project.</p>
      <div className="row">
        <button className="btn primary" onClick={pickAndImportBackground}>Browse files</button>
        <button className="btn" onClick={loadSample}>Use a sample scoreboard</button>
      </div>
      <BlankStart />
      <div className="steps">
        <div className="step"><i>01</i><b>Import</b><small>Your overlay design</small></div>
        <div className="step"><i>02</i><b>Drag to place</b><small>No coordinates needed</small></div>
        <div className="step"><i>03</i><b>Replace & export</b><small>Get the edited PNG</small></div>
      </div>
    </div>
  )
}

/** Box around a multi-selection or group, with a corner handle that scales everything in it. */
function SelectionBox() {
  const doc = useStore(s => s.doc)
  const sel = useStore(s => s.sel)
  const inspectGroup = useStore(s => s.inspectGroup)
  const picked = doc.layers.filter(l => sel.includes(l.id) && l.visible && !hiddenByAds(doc, l))
  if (!picked.length) return null
  const b = boundsOf(picked, doc.width, doc.height)
  const g = selectedGroup({ doc, sel: picked.map(l => l.id), inspectGroup })
  const whole = !!g
  return (
    <div className="selbox" style={{ left: b.x, top: b.y, width: b.w, height: b.h, zIndex: doc.layers.length + 1 }}>
      <span className="badge">{whole ? doc.groups[g!] : `${picked.length} layers`}<span className="dim"> · {Math.round(b.w)}×{Math.round(b.h)}</span></span>
      {!picked.some(l => l.locked) && <i className="handle h-se" data-handle="box" />}
    </div>
  )
}

/**
 * Outlines and numbers of the green screens being set up (Inspector › Green screen › Replace screens),
 * with the active screen's four corners to drag, or its inside to move it whole.
 */
function ScreenOverlay({ W, H, inv }: { W: number; H: number; inv: number }) {
  const edit = useStore(s => s.screenEdit)
  const bgKey = useStore(s => s.doc.bgKey)
  const layer = useStore(s => (s.screenEdit && s.screenEdit.owner !== 'bg' ? s.doc.layers.find(l => l.id === s.screenEdit!.owner) : undefined))
  const drag = useRef<{ i: number; corner: number; start: [number, number]; orig: ScreenQuad } | null>(null)
  if (!edit) return null
  const img = layer?.kind === 'image' ? layer : null
  const key = edit.owner === 'bg' ? bgKey : img?.key
  const screens = key?.screens
  if (!screens?.length || (edit.owner !== 'bg' && !img)) return null
  const box = img ? { x: layerX(img, W), y: layerY(img, H), w: img.w, h: img.h } : { x: 0, y: 0, w: W, h: H }
  const write = (i: number, quad: ScreenQuad) => {
    const s = useStore.getState()
    const k = edit.owner === 'bg' ? s.doc.bgKey : (s.doc.layers.find(l => l.id === edit.owner) as ImageLayer | undefined)?.key
    if (!k?.screens) return
    const next = { ...k, screens: k.screens.map((x, j) => (j === i ? { ...x, quad } : x)) }
    if (edit.owner === 'bg') useStore.setState(st => ({ doc: { ...st.doc, bgKey: next } }))
    else s.setLayer(edit.owner, { key: next })
  }
  const at = (e: React.PointerEvent, el: Element): [number, number] => {
    const r = (el.closest('svg') as SVGSVGElement).getBoundingClientRect()
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
  }
  const down = (e: React.PointerEvent, i: number, corner: number) => {
    e.stopPropagation(); e.preventDefault()
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { i, corner, start: at(e, e.target as Element), orig: screens[i].quad }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const [u, v] = at(e, e.target as Element)
    const r4 = (n: number) => Math.round(n * 10000) / 10000
    const quad = d.orig.map(([x, y], c) => (d.corner < 0 ? [r4(x + u - d.start[0]), r4(y + v - d.start[1])] : c === d.corner ? [r4(u), r4(v)] : [x, y])) as ScreenQuad
    if (quadOk(quad)) write(d.i, quad)
  }
  const up = () => { if (drag.current) { drag.current = null; useStore.getState().commit() } }
  return (
    <svg className="ks-overlay" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} viewBox={`0 0 ${box.w} ${box.h}`} preserveAspectRatio="none">
      {screens.map((s, i) => {
        const pts = s.quad.map(([u, v]) => [u * box.w, v * box.h])
        const cx = pts.reduce((a, p) => a + p[0], 0) / 4, cy = pts.reduce((a, p) => a + p[1], 0) / 4
        const on = edit.active === i
        return (
          <g key={s.id} className={'ks-q' + (on ? ' on' : '')}>
            <polygon points={pts.map(p => p.join(',')).join(' ')} strokeWidth={(on ? 2.5 : 1.5) * inv} strokeDasharray={on ? undefined : `${6 * inv} ${4 * inv}`}
              onPointerDown={on ? e => down(e, i, -1) : undefined} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            <g className="ks-label" transform={`translate(${cx} ${cy}) scale(${inv})`}
              onPointerDown={e => { e.stopPropagation(); useStore.getState().setScreenEdit({ owner: edit.owner, active: on ? null : i }) }}>
              <circle r={15} /><text dy={5}>{i + 1}</text>
            </g>
            {on && pts.map(([x, y], c) => (
              <circle key={c} className="ks-handle" cx={x} cy={y} r={7 * inv} strokeWidth={2 * inv}
                onPointerDown={e => down(e, i, c)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            ))}
          </g>
        )
      })}
    </svg>
  )
}

/**
 * A selected table's column and row lines, to drag: a column line moves the border between two
 * columns, a row line sets every row's height. The one being dragged stays lit, with its sizes.
 */
/**
 * The selected layer's frame: its size / rotate handles and its position label, drawn above all the layers.
 * Only the handles take the pointer; it carries the layer's id, so a handle grabbed here resizes that layer
 * even where another layer lies on top of it.
 */
function SelectionFrame({ l, W, H, top, panning }: { l: Layer; W: number; H: number; top: number; panning: boolean }) {
  const turn = rotationOf(l)
  return (
    <div data-layer={l.id} className={'layer sel sel-frame' + (l.locked ? ' locked' : '')}
      style={{ left: layerX(l, W), top: layerY(l, H), width: l.w, height: layerHeight(l), zIndex: top, transform: turn ? `rotate(${turn}deg)` : undefined }}>
      {/* a turned layer: its label stays upright */}
      <span className={'badge' + (isAuto(l) ? ' auto' : '')} style={turn ? { transform: `rotate(${-turn}deg) scale(var(--inv))` } : undefined}>
        {l.locked && <Icon.lock />}{layerX(l, W)}, {layerY(l, H)}{isAuto(l) ? ' · auto' : ''}
        {l.kind !== 'text' && <span className="dim"> · {l.w}×{l.h}</span>}
        {turn !== 0 && <span className="dim"> · {turn}°</span>}
        {panning && <span className="dim"> · drag to move the image</span>}
      </span>
      {!l.locked && !panning && <>
        <i className="handle h-w" data-handle="w" />
        <i className="handle h-e" data-handle="e" />
        {l.kind !== 'text' && <i className="handle h-s" data-handle="s" />}
        <i className="handle h-se" data-handle="se" />
        {(l.kind === 'image' || l.kind === 'frame') && <i className="handle h-rot" data-handle="rot" title="Drag to rotate (Shift: 15° steps)" />}
      </>}
    </div>
  )
}

function TableGrips({ l, drag }: { l: TableLayer; drag: { kind: 'tcol' | 'trow'; i: number } | null }) {
  const g = tableLines(l)
  const total = l.columns.reduce((a, c) => a + c.width, 0) || 1
  return <>
    {g.cols.map((x, i) => {
      const on = drag?.kind === 'tcol' && drag.i === i
      return (
        <i key={'c' + i} className={'tgrip col' + (on ? ' on' : '')} data-tgrip={`col:${i}`} style={{ left: x, top: g.top, height: g.bottom - g.top }}
          title="Drag to change these two columns' widths">
          {on && <span className="tgrip-tip">{Math.round((l.columns[i].width / total) * 100)}% · {Math.round((l.columns[i + 1].width / total) * 100)}%</span>}
        </i>
      )
    })}
    {g.rows.slice(0, -1).map((y, j) => {
      const on = drag?.kind === 'trow' && drag.i === j
      return (
        <i key={'r' + j} className={'tgrip row' + (on ? ' on' : '')} data-tgrip={`row:${j}`} style={{ top: y, left: g.left, width: g.right - g.left }}
          title="Drag to change the row height">
          {on && <span className="tgrip-tip">row {Math.round(g.rowH * g.k)}px</span>}
        </i>
      )
    })}
  </>
}

export function Stage() {
  const doc = useStore(s => s.doc)
  const bg = useStore(s => s.bg)
  const assets = useStore(s => s.assets)
  const sel = useStore(s => s.sel)
  const multi = sel.length > 1
  // running carousels: which picture each one shows now (its box and its texts are what a click finds)
  // (the clock they run on is read when a picture changes, and when the project or selection does)
  const [rollClock, setRollClock] = useState(0)
  const rolling = rollingNow(doc, sel, rollClock)
  useEffect(() => {
    const now = performance.now() / 1000
    const wait = nextRoll(doc, sel, now)
    if (!Number.isFinite(wait)) return
    // (out of date after a change: read it again now, then at the next picture)
    const id = setTimeout(() => setRollClock(performance.now() / 1000), Math.abs(now - rollClock) > 0.1 ? 0 : Math.max(16, wait * 1000 + 20))
    return () => clearTimeout(id)
  }, [doc, sel, rollClock])
  // the selected layer's handles and label, over every other layer (a neighbour on top must not cover them)
  const selFrame = !multi && sel.length === 1 ? doc.layers.find(l => l.id === sel[0] && l.visible && !hiddenByAds(doc, l)) : undefined
  const tool = useStore(s => s.tool)
  const zoom = useStore(s => s.zoom)
  const checker = useStore(s => s.checker)
  const editing = useStore(s => s.editing)
  const animated = useStore(s => hasAnimations(s.doc))
  const previewing = useStore(s => s.animStart != null || Object.keys(s.groupReplay).length > 0)
  const { setAnimPreview } = useStore.getState()
  const { select, toggleSelect, setTool, setZoom, toggleChecker, setLayer, putLayers, commit, addTextLayer, setEditing, showToast } = useStore.getState()

  const viewportRef = useRef<HTMLDivElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const [guides, setGuides] = useState<{ gx: number | null; gy: number | null }>({ gx: null, gy: null })
  /** the table line being dragged, lit with its sizes */
  const [tableDrag, setTableDrag] = useState<{ kind: 'tcol' | 'trow'; i: number } | null>(null)
  const [draft, setDraft] = useState<Rect | null>(null)
  const [dragOver, setDragOver] = useState<DropTarget | null>(null)
  /** frame under the pointer while dragging a file in */
  const [dropFrame, setDropFrame] = useState<string | null>(null)
  const [fontTick, setFontTick] = useState(0)
  const vp = useElementSize(viewportRef)

  const W = doc.width, H = doc.height
  const fit = vp.w && vp.h ? Math.max(0.02, Math.min((vp.w - 64) / W, (vp.h - 96) / H)) : 0.5
  const scale = zoom ?? fit
  const inv = 1 / scale

  // Redraw whenever fonts finish loading (they load lazily).
  useEffect(() => {
    const bump = () => setFontTick(t => t + 1)
    document.fonts.addEventListener('loadingdone', bump)
    return () => document.fonts.removeEventListener('loadingdone', bump)
  }, [])
  useEffect(() => { ensureFonts(doc.layers).then(() => setFontTick(t => t + 1)) }, [doc.layers])

  // The shared renderer draws the editor view, so it matches the export exactly.
  // `frameRef` holds the current background frame (image, video element or decoded GIF frame).
  const frameRef = useRef<CanvasImageSource | null>(null)
  const draw = useCallback(() => {
    const c = canvasRef.current
    const s = useStore.getState()
    if (!c || !s.bg || !frameRef.current) return
    if (c.width !== s.doc.width) c.width = s.doc.width
    if (c.height !== s.doc.height) c.height = s.doc.height
    const ctx = c.getContext('2d')
    // only text is hidden while edited (the textarea shows it); a frame being repositioned stays visible
    const skipId = s.doc.layers.some(l => l.id === s.editing && l.kind === 'text') ? s.editing : null
    const now = performance.now()
    const t = s.animStart == null ? undefined : (now - s.animStart) / 1000
    const groupT: Record<string, number> = {}
    for (const [g, at] of Object.entries(s.groupReplay)) groupT[g] = (now - at) / 1000
    if (ctx) drawScene(ctx, s.doc, frameRef.current, s.assets, { skipId, placeholders: true, t, groupT, carouselPin: s.sel })
  }, [])
  // Video playback, animation preview and edits all ask for redraws; they share one draw per frame.
  const drawQueued = useRef(false)
  const redraw = useCallback(() => {
    if (drawQueued.current) return
    drawQueued.current = true
    requestAnimationFrame(() => { drawQueued.current = false; draw() })
  }, [draw])
  useEffect(redraw, [redraw, doc, assets, editing, fontTick])
  usePlayback(bg, frameRef, redraw)
  useAnimPreview(redraw)
  useMediaPlayback(redraw)
  useMarkAnim(redraw)
  useChatPlayback(redraw)
  useBracketAnim(redraw)
  useAdsAnim(redraw)
  useItemsEdit(boardRef)
  // the 3D effect art loads in the background: draw again once it is there
  useEffect(() => onFxReady(redraw), [redraw])

  const toBoard = (e: { clientX: number; clientY: number }) => {
    const r = boardRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }
  }

  const editingText = editing ? doc.layers.some(l => l.id === editing && l.kind === 'text') : false

  const startDrag = (e: React.PointerEvent, d: Drag) => {
    dragRef.current = d
    boardRef.current!.setPointerCapture(e.pointerId)
    e.preventDefault()
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || editingText) return
    const p = toBoard(e)
    const target = e.target as HTMLElement
    const layerEl = target.closest<HTMLElement>('[data-layer]')
    let s = useStore.getState()

    if (target.dataset.handle === 'box') {
      const picked = s.doc.layers.filter(l => s.sel.includes(l.id))
      if (picked.some(l => l.locked)) { showToast('Some of these layers are locked. Unlock them to resize.'); return }
      // (a carousel's texts on its picture scale with it)
      const riders = picked.flatMap(l => (isCarousel(l) ? carRiders(s.doc, l, s.sel).filter(t => !s.sel.includes(t.id)) : []))
      return startDrag(e, { kind: 'scale', orig: [...picked, ...riders].map(l => resolved(l, W, H)), box: boundsOf(picked, W, H), sx: p.x, sy: p.y, moved: false })
    }
    if (tool === 'text') {
      setDraft({ x: p.x, y: p.y, w: 0, h: 0 })
      return startDrag(e, { kind: 'draw', sx: p.x, sy: p.y })
    }
    // moving a Player's Item picture: drags in its card pan it; anywhere else ends it
    const ed = s.itemsEdit
    if (ed && layerEl?.dataset.layer !== ed.id) useStore.setState({ itemsEdit: null })
    else if (ed) {
      const il = s.doc.layers.find(x => x.id === ed.id)
      if (il?.kind === 'items') {
        const r = (ed.part === 'pic' ? itemsLayout(il).pics : itemsLayout(il).gear)[ed.i]
        const a = adjAt(il, ed.part, ed.i)
        if (r) return startDrag(e, { kind: 'ipan', id: il.id, part: ed.part, i: ed.i, sx: p.x, sy: p.y, ox: a.x, oy: a.y, rw: r.w, rh: r.h, moved: false })
      }
    }
    if (!layerEl) { select(null); return }
    // a running carousel clicked: the picture on now becomes the one placed (held still from now on)
    const roll0 = rollingNow(s.doc, s.sel, performance.now() / 1000).get(layerEl.dataset.layer!)
    if (roll0 != null) { selectCarouselItem(layerEl.dataset.layer!, roll0, false); s = useStore.getState() }

    const l = s.doc.layers.find(x => x.id === layerEl.dataset.layer)!
    // repositioning the image inside a frame (after a double-click)
    if (s.editing === l.id && l.kind === 'frame' && s.assets[l.assetId]) {
      const a = s.assets[l.assetId]
      const r = frameImageRect(l, 0, 0, a.img.naturalWidth, a.img.naturalHeight)
      return startDrag(e, { kind: 'pan', id: l.id, sx: p.x, sy: p.y, px: l.panX, py: l.panY, ovx: r.w - l.w, ovy: r.h - l.h, moved: false })
    }

    // A click picks the outer-most group, or a level further in when the selection is already inside it
    // (nested groups). A split bracket's half is always picked on its own: it is moved and sized apart
    // from its other half.
    const unit = l.kind === 'bracket' && l.split ? [l.id] : clickUnit(s.doc, s.sel, l)
    if (e.shiftKey) { toggleSelect(unit); return }
    const ids = unit.every(id => s.sel.includes(id)) ? s.sel : unit
    select(ids)

    // a table's column / row line
    const grip = target.dataset.tgrip
    if (grip && l.kind === 'table' && ids.length === 1) {
      if (l.locked) { showToast('This layer is locked. Unlock it to resize.'); return }
      const [what, n] = grip.split(':')
      const g = tableLines(l)
      setTableDrag({ kind: what === 'col' ? 'tcol' : 'trow', i: Number(n) })
      return startDrag(e, { kind: what === 'col' ? 'tcol' : 'trow', id: l.id, i: Number(n), sx: p.x, sy: p.y, cols: l.columns, rowH: g.rowH, perPx: g.perPx, k: g.k, moved: false })
    }
    if (target.dataset.handle === 'rot' && ids.length === 1) {
      if (l.locked) { showToast('This layer is locked. Unlock it to rotate.'); return }
      const cx = layerX(l, W) + l.w / 2, cy = layerY(l, H) + layerHeight(l) / 2
      return startDrag(e, { kind: 'rotate', id: l.id, sx: p.x, sy: p.y, cx, cy, a0: Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI, r0: rotationOf(l), moved: false })
    }
    const h = target.dataset.handle as Handle | undefined
    if (h && ids.length === 1) {
      if (l.locked) { showToast('This layer is locked. Unlock it to resize.'); return }
      return startDrag(e, { kind: `resize-${h}`, id: l.id, sx: p.x, sy: p.y, ox: layerX(l, W), oy: layerY(l, H), ow: l.w, oh: layerHeight(l), osize: l.kind === 'text' ? l.size : 0, moved: false, ounit: l.kind === 'table' ? l.unit : undefined, obracket: l.kind === 'bracket' ? l : undefined,
        // a carousel's texts on its picture keep their place on it and size with it
        riders: isCarousel(l) ? carRiders(s.doc, l, ids) : undefined })
    }
    const moving = s.doc.layers.filter(x => ids.includes(x.id) && !x.locked)
    if (!moving.length) { showToast(ids.length > 1 ? 'These layers are locked. Unlock them to move.' : 'This layer is locked. Unlock it to move.'); return }
    // a carousel's picture takes its texts along (the ones on the picture shown)
    const riders = moving.flatMap(x => (isCarousel(x) ? carRiders(s.doc, x, ids).filter(t => !ids.includes(t.id)) : []))
    const all = [...moving, ...riders]
    startDrag(e, { kind: 'move', orig: all.map(x => resolved(x, W, H)), raw: all, box: boundsOf(moving, W, H), sx: p.x, sy: p.y, moved: false, t0: performance.now(), far: 0 })
  }

  /**
   * Pointer moves are applied at most once per screen frame, with the latest position: Safari fires
   * several per frame (Chrome already coalesces them), and each one updated the store, re-rendered the
   * panels and redrew the canvas, which made dragging stutter.
   */
  const pendingMove = useRef<{ clientX: number; clientY: number; shiftKey: boolean } | null>(null)
  const moveFrame = useRef(0)
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return
    pendingMove.current = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey }
    if (!moveFrame.current) moveFrame.current = requestAnimationFrame(flushMove)
  }
  const flushMove = () => {
    moveFrame.current = 0
    const e = pendingMove.current
    pendingMove.current = null
    if (e) applyMove(e)
  }
  const applyMove = (e: { clientX: number; clientY: number; shiftKey: boolean }) => {
    const d = dragRef.current
    if (!d) return
    const p = toBoard(e)
    let dx = p.x - d.sx, dy = p.y - d.sy
    if (d.kind === 'draw') {
      setDraft({ x: Math.min(p.x, d.sx), y: Math.min(p.y, d.sy), w: Math.abs(dx), h: Math.abs(dy) })
      return
    }
    // a drag starts after 4 screen pixels: a slightly wobbly click must not move (or snap) the layer
    if (Math.abs(dx) + Math.abs(dy) > 4 * inv) d.moved = true
    if (d.kind === 'move') d.far = Math.max(d.far, Math.hypot(dx, dy) / inv)
    if (!d.moved) return
    if (d.kind === 'move') {
      const snapped = snapMove({ ...d.box, x: d.box.x + dx, y: d.box.y + dy }, new Set(d.orig.map(l => l.id)), useStore.getState().doc, 6 * inv)
      setGuides({ gx: snapped.gx, gy: snapped.gy })
      const mx = snapped.x - d.box.x, my = snapped.y - d.box.y
      putLayers(d.orig.map(l => ({ ...l, x: l.x! + mx, y: l.y! + my })))
    } else if (d.kind === 'scale') {
      const k = Math.max(0.05, Math.max((d.box.w + dx) / d.box.w, (d.box.h + dy) / d.box.h))
      putLayers(d.orig.map(l => scaleLayer(l, k, l.x!, l.y!, d.box.x, d.box.y)))
    } else if (d.kind === 'tcol') {
      // the two columns either side of the line share their width: the line follows the pointer
      const a = d.cols[d.i], b = d.cols[d.i + 1], sum = a.width + b.width
      const min = Math.min(0.3, sum / 2)
      const wa = clamp(a.width + dx * d.perPx, min, sum - min)
      const cols = d.cols.map((c, j) => (j === d.i ? { ...c, width: Math.round(wa * 1000) / 1000 } : j === d.i + 1 ? { ...c, width: Math.round((sum - wa) * 1000) / 1000 } : c))
      setLayer(d.id, { columns: cols })
    } else if (d.kind === 'trow') {
      // every row takes the same height; the dragged line (under row i) follows the pointer
      const l = useStore.getState().doc.layers.find(x => x.id === d.id)
      if (l?.kind === 'table') {
        const rowH = Math.round(clamp(d.rowH + dy / d.k / (d.i + 1), MIN_ROW_H, MAX_ROW_H) * 10) / 10
        const unit = l.unit ?? d.k
        setLayer(d.id, { rowH, unit, h: tableHeightFor({ ...l, rowH, unit }, l.w) })
      }
    } else if (d.kind === 'rotate') {
      let deg = d.r0 + (Math.atan2(p.y - d.cy, p.x - d.cx) * 180 / Math.PI - d.a0)
      deg = ((deg + 180) % 360 + 360) % 360 - 180
      // Shift: steps of 15°; otherwise it settles on the straight angles when close
      if (e.shiftKey) deg = Math.round(deg / 15) * 15
      else { const q = Math.round(deg / 90) * 90; if (Math.abs(deg - q) < 3) deg = q }
      setLayer(d.id, { rotation: Math.round(deg * 10) / 10 === -180 ? 180 : Math.round(deg * 10) / 10 })
    } else if (d.kind === 'ipan') {
      setSlotAdj(d.id, d.part, d.i, { x: d.ox + dx / d.rw, y: d.oy + dy / d.rh })
    } else if (d.kind === 'pan') {
      // a turned frame: the drag in its own axes
      const pl = useStore.getState().doc.layers.find(x => x.id === d.id)
      const ra = pl ? rotationOf(pl) * Math.PI / 180 : 0
      if (ra) { const ddx = dx, ddy = dy; dx = ddx * Math.cos(ra) + ddy * Math.sin(ra); dy = -ddx * Math.sin(ra) + ddy * Math.cos(ra) }
      setLayer(d.id, {
        panX: d.ovx > 0 ? clamp(d.px + (2 * dx) / d.ovx, -1, 1) : 0,
        panY: d.ovy > 0 ? clamp(d.py + (2 * dy) / d.ovy, -1, 1) : 0,
      })
    } else {
      const l = useStore.getState().doc.layers.find(x => x.id === d.id)
      const deg = l ? rotationOf(l) : 0
      if (l) setLayer(l.id, deg ? resizeTurned(l, d as Resize, d.kind.slice(7) as Handle, dx, dy, e.shiftKey, deg) : resizePatch(l, d as Resize, d.kind.slice(7) as Handle, dx, dy, e.shiftKey))
      const rd = d as Resize
      if (l && rd.riders?.length) followBox(l.id, { x: rd.ox, y: rd.oy, w: rd.ow, h: rd.oh }, rd.riders)
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    // apply the last move first, so the layer ends exactly where the pointer was released
    if (moveFrame.current) { cancelAnimationFrame(moveFrame.current); flushMove() }
    const d = dragRef.current
    if (!d) return
    dragRef.current = null
    setGuides({ gx: null, gy: null })
    if (d.kind === 'tcol' || d.kind === 'trow') setTableDrag(null)
    if (d.kind === 'draw') {
      setDraft(null)
      const p = toBoard(e)
      let w = Math.abs(p.x - d.sx), x = Math.min(p.x, d.sx), y = Math.min(p.y, d.sy)
      const h = Math.abs(p.y - d.sy)
      let size = Math.round(h / 1.1)
      if (w < 12 || h < 8) { w = 400; size = 72; x = d.sx - 200; y = d.sy - 40 } // a plain click = default box
      const l = addTextLayer({ x: Math.round(x), y: Math.round(y), w: Math.round(Math.max(40, w)), size: Math.min(600, Math.max(8, size)), text: 'Your text' })
      setTool('select')
      setEditing(l.id)
      return
    }
    // a click to select that wobbled a few pixels (a trackpad press usually slides down a little) is
    // still a click: put the layers back, with their auto-centring, instead of nudging them every time
    if (d.kind === 'move' && d.moved && d.far < 10 && performance.now() - d.t0 < 350) {
      putLayers(d.raw)
      return
    }
    if (d.moved) commit()
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    // pointer capture retargets the dblclick to the board, so look up what is under the pointer
    const el = document.elementsFromPoint(e.clientX, e.clientY).find((x): x is HTMLElement => x instanceof HTMLElement && !!x.dataset.layer)
    const l = el && doc.layers.find(x => x.id === el.dataset.layer)
    if (!l || tool !== 'select') return
    // a double-click steps one level into the group (a group inside it, then the one layer)
    if (l.group && !(sel.length === 1 && sel[0] === l.id)) { select(stepIn(doc, sel, l)); return }
    if (l.kind === 'frame' && l.link) { advanceCounter(l.link); return } // counter icon: generator counts down, hook counter up
    if (l.kind === 'frame') {
      if (!assets[l.assetId]) pickAndFillFrame(l.id)
      else setEditing(editing === l.id ? null : l.id)
      return
    }
    if (l.kind === 'text' && !l.locked) setEditing(l.id)
    // Player's Item: a picture slot asks for its picture; a name bar points to where names are typed
    if (l.kind === 'items') {
      const p = toBoard(e)
      const hit = itemsSlotAt(l, p.x - layerX(l, W), p.y - layerY(l, H))
      // an empty slot asks for its picture; a filled one goes into moving / zooming it (again: back out)
      const filled = hit && hit.part !== 'bar' && !!(hit.part === 'pic' ? l.pics : l.gear)[hit.i]
      const ed = useStore.getState().itemsEdit
      if (hit && hit.part !== 'bar' && filled) {
        const same = ed?.id === l.id && ed.part === hit.part && ed.i === hit.i
        useStore.setState({ itemsEdit: same ? null : { id: l.id, part: hit.part, i: hit.i } })
        if (!same) showToast('Drag to move the picture in its slot, scroll to zoom. Esc or a click outside when done.')
      } else if (hit && hit.part !== 'bar') void pickItemsSlot(l.id, hit.part, hit.i)
      else if (hit) showToast(`Type player ${hit.i + 1}'s name in the inspector (Players) or the Replace tab.`)
      return
    }
    // a bracket: double-click a player to make them the winner of that match (again to undo)
    if (l.kind === 'bracket') {
      const p = toBoard(e)
      const hit = bracketHit(l, W, H, p.x, p.y)
      if (hit) pickWinner(l.id, hit.id, hit.row)
    }
  }

  /** top-most visible frame under a client point */
  const frameAt = (e: { clientX: number; clientY: number }) => {
    const board = boardRef.current?.getBoundingClientRect()
    if (!board || e.clientX < board.left || e.clientX > board.right || e.clientY < board.top || e.clientY > board.bottom) return null
    const p = toBoard(e)
    const f = doc.layers.find(l => {
      if (l.kind !== 'frame' || !l.visible) return false
      const r = layerRect(l, W, H)
      return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
    })
    return f?.id ?? null
  }

  // With a background loaded, the drop area splits: drop on the left to add an
  // element, on the right strip to replace the background.
  const dropTargetAt = (e: React.DragEvent): DropTarget => {
    if (!bg) return 'background'
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientX > r.right - Math.min(320, r.width * 0.3) ? 'background' : 'element'
  }
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const target = dropTargetAt(e)
    setDragOver(null)
    const f = e.dataTransfer.files[0]
    if (!f) return
    const board = boardRef.current?.getBoundingClientRect()
    const at = board && e.clientX >= board.left && e.clientX <= board.right && e.clientY >= board.top && e.clientY <= board.bottom ? toBoard(e) : undefined
    setDropFrame(null)
    openAnyFile(f, { asBackground: target === 'background', at, frame: target === 'element' ? frameAt(e) ?? undefined : undefined })
  }

  const editingLayer = editing ? doc.layers.find((l): l is TextLayer => l.id === editing && l.kind === 'text') : null

  return (
    <main
      className={'stage' + (dragOver ? ' dragover' : '')}
      onDragOver={e => {
        e.preventDefault()
        const t = dropTargetAt(e)
        if (t !== dragOver) setDragOver(t)
        const f = t === 'element' ? frameAt(e) : null
        if (f !== dropFrame) setDropFrame(f)
      }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setDragOver(null); setDropFrame(null) } }}
      onDrop={onDrop}
    >
      {bg && (
        <div className="toolbar">
          <button className={'tool' + (tool === 'select' ? ' on' : '')} onClick={() => setTool('select')} title="Select & move (V)" aria-label="Select tool"><Icon.cursor /><kbd>V</kbd></button>
          <button className={'tool' + (tool === 'text' ? ' on' : '')} onClick={() => setTool('text')} title="Drag on the image to place text (T)" aria-label="Text tool"><Icon.text /><kbd>T</kbd></button>
          <div className="tsep" />
          <AddMenu />
          <div className="tsep" />
          <button className="tool" onClick={() => setZoom(Math.max(0.05, scale / 1.25))} title="Zoom out" aria-label="Zoom out"><Icon.minus /></button>
          <button className="tool zoomlbl" onClick={() => setZoom(null)} title="Fit to screen">{zoom == null ? 'Fit' : Math.round(scale * 100) + '%'}</button>
          <button className="tool" onClick={() => setZoom(Math.min(4, scale * 1.25))} title="Zoom in" aria-label="Zoom in"><Icon.plus /></button>
          <div className="tsep" />
          <button className={'tool tog' + (checker ? ' on' : '')} onClick={toggleChecker} title="Toggle transparency grid" aria-label="Transparency grid"><Icon.grid /></button>
          {animated && <>
            <div className="tsep" />
            <button className={'tool anim-play' + (previewing ? ' on' : '')} onClick={() => setAnimPreview(!previewing, true)}
              title={previewing ? 'Stop the animation preview' : 'Play the layer animations'} aria-label={previewing ? 'Stop animation preview' : 'Play animations'}>
              {previewing ? <Icon.pause /> : <Icon.play />}<span>{previewing ? 'Stop' : 'Animations'}</span>
            </button>
          </>}
          <AdsToggle />
        </div>
      )}

      <div className="viewport" ref={viewportRef} onPointerDown={e => { if (e.target === e.currentTarget) select(null) }}>
        {!bg ? <EmptyState /> : (
          <div className="board-holder" style={{ width: W * scale, height: H * scale }}>
            <div
              ref={boardRef}
              className={'board ' + (checker ? 'checker' : 'plain') + (tool === 'text' ? ' drawing' : '')}
              style={{ width: W, height: H, transform: `scale(${scale})`, ['--inv' as string]: inv }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onDoubleClick={onDoubleClick}
            >
              <canvas ref={canvasRef} className="scene" />
              {doc.layers.map((l, i) => {
                // off the stage during / outside an ad break: nothing to click there
                if (!l.visible || hiddenByAds(doc, l)) return null
                // a carousel's text while another of its pictures is on
                if (l.kind === 'text' && l.car && carTextOff(doc, l, sel, rolling)) return null
                const isSel = sel.includes(l.id)
                const single = isSel && !multi
                const asset = l.kind === 'image' || l.kind === 'frame' ? assets[l.assetId] : undefined
                const missing = (l.kind === 'image' || l.kind === 'frame') && !!l.assetId && !asset && l.assetId !== BG_ASSET
                const panning = l.kind === 'frame' && l.id === editing && !!asset
                const ghost = panning && asset ? frameImageRect(l as FrameLayer, 0, 0, asset.img.naturalWidth, asset.img.naturalHeight) : null
                // a running carousel: where the picture on now is
                const rb = isCarousel(l) && rolling.has(l.id) ? itemBoxes(l, W, H)[rolling.get(l.id)!] : null
                return (
                  <div
                    key={l.id}
                    data-layer={l.id}
                    className={'layer' + (single ? ' sel' : isSel ? ' insel' : '') + (l.locked ? ' locked' : '') + (l.id === editing ? ' editing' : '') + (missing ? ' missing' : '')
                      + (panning ? ' panning' : '') + (l.id === dropFrame ? ' drop-into' : '')}
                    style={{ left: rb ? rb.x : layerX(l, W), top: rb ? rb.y : layerY(l, H), width: rb ? rb.w : l.w, height: rb ? rb.h : layerHeight(l), zIndex: doc.layers.length - i, transform: rotationOf(l) ? `rotate(${rotationOf(l)}deg)` : undefined }}
                  >
                    {ghost && asset && <img className="frame-ghost" src={asset.url} alt="" style={{ left: ghost.x, top: ghost.y, width: ghost.w, height: ghost.h }} />}
                    {missing && <span className="missing-label">Missing image</span>}
                    {l.kind === 'items' && <SlotOutline l={l} />}
                    {l.kind === 'frame' && !l.assetId && (
                      <span className="frame-hint" style={{ clipPath: frameClip(l) }}><span>{l.id === dropFrame ? 'Drop to fill' : 'Drop image or video'}</span></span>
                    )}
                    {single && !l.locked && l.kind === 'table' && <TableGrips l={l} drag={tableDrag} />}
                  </div>
                )
              })}
              {selFrame && <SelectionFrame l={selFrame} W={W} H={H} top={doc.layers.length + 1} panning={selFrame.kind === 'frame' && selFrame.id === editing && !!assets[selFrame.assetId]} />}
              {multi && <SelectionBox />}
              <ScreenOverlay W={W} H={H} inv={inv} />
              {editingLayer && <InlineEditor key={editingLayer.id} l={editingLayer} W={W} H={H} />}
              {guides.gx != null && <div className="guide v" style={{ left: guides.gx }} />}
              {guides.gy != null && <div className="guide h" style={{ top: guides.gy }} />}
              {draft && (
                <div className="draft" style={{ left: draft.x, top: draft.y, width: draft.w, height: draft.h }}>
                  <span>{Math.round(draft.x)}, {Math.round(draft.y)} · {Math.round(draft.w)}×{Math.round(draft.h)} · {Math.max(8, Math.round(draft.h / 1.1))}px</span>
                </div>
              )}
            </div>
          </div>
        )}
        {bg ? (
          <div className="drop-split">
            <div className={'drop-zone el' + (dragOver === 'element' ? ' on' : '')}><div className="drop-card"><Icon.image /><b>Add as element</b><span>Image, GIF or video · lands where you drop it</span></div></div>
            <div className={'drop-zone bgz' + (dragOver === 'background' ? ' on' : '')}><div className="drop-card"><Icon.image /><b>Replace background</b><span>Text and elements are kept</span></div></div>
          </div>
        ) : <div className="drop-veil">Drop an image, GIF or MP4 to use as the overlay, or a .lyro project to open it.</div>}
      </div>

      {isAnimated(bg) && <Timeline bg={bg} />}
      <div className="hintbar" style={{ visibility: bg ? 'visible' : 'hidden' }}>
        <span><kbd>T</kbd> drag on the image to place text</span>
        <span className="hide-md">Double-click to edit text in place</span>
        <span className="hide-md"><kbd>Shift</kbd> click to pick several · <kbd>Ctrl G</kbd> group</span>
        <span className="hide-md"><kbd>←↑↓→</kbd> nudge · <kbd>Shift</kbd> ×10</span>
      </div>
    </main>
  )
}
