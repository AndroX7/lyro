import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { Layer, TextLayer } from '../types'
import { Icon } from './icons'
import { drawScene } from '../lib/render'
import { ensureFonts } from '../lib/fonts'
import { isAuto, layerHeight, layerX, layerY, snapMove } from '../lib/geometry'
import { loadSample, openAnyFile, pickAndImportBackground } from '../lib/actions'
import { createFrameReader, formatTime, isAnimated, type Background } from '../lib/background'

type Handle = 'w' | 'e' | 's' | 'se'
type Drag =
  | { kind: 'draw'; sx: number; sy: number }
  | { kind: 'move' | `resize-${Handle}`; id: string; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number; osize: number; moved: boolean }

type DropTarget = 'element' | 'background'

/** Compute the patch for resizing a layer by handle `h` with pointer delta (dx, dy). */
function resizePatch(l: Layer, d: Extract<Drag, { id: string }>, h: Handle, dx: number, dy: number, free: boolean) {
  const { ox, oy, ow, oh } = d
  if (l.kind === 'text') {
    if (h === 'e') return { w: Math.max(20, Math.round(ow + dx)), x: ox, y: oy }
    if (h === 'w') { const w = Math.max(20, Math.round(ow - dx)); return { w, x: Math.round(ox + ow - w), y: oy } }
    // corner scales the text: width and font size together
    const k = Math.max(0.1, (ow + dx) / ow)
    return { w: Math.round(ow * k), size: Math.max(6, Math.round(d.osize * k)), x: ox, y: oy }
  }
  const keep = l.lockAspect !== free // Shift temporarily flips the aspect lock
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

interface Rect { x: number; y: number; w: number; h: number }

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
        textAlign: l.align, color: l.c1,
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
      <div className="steps">
        <div className="step"><i>01</i><b>Import</b><small>Your overlay design</small></div>
        <div className="step"><i>02</i><b>Drag to place</b><small>No coordinates needed</small></div>
        <div className="step"><i>03</i><b>Replace & export</b><small>Get the edited PNG</small></div>
      </div>
    </div>
  )
}

export function Stage() {
  const doc = useStore(s => s.doc)
  const bg = useStore(s => s.bg)
  const assets = useStore(s => s.assets)
  const sel = useStore(s => s.sel)
  const tool = useStore(s => s.tool)
  const zoom = useStore(s => s.zoom)
  const checker = useStore(s => s.checker)
  const editing = useStore(s => s.editing)
  const { select, setTool, setZoom, toggleChecker, setLayer, commit, addTextLayer, setEditing, showToast } = useStore.getState()

  const viewportRef = useRef<HTMLDivElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const [guides, setGuides] = useState<{ gx: number | null; gy: number | null }>({ gx: null, gy: null })
  const [draft, setDraft] = useState<Rect | null>(null)
  const [dragOver, setDragOver] = useState<DropTarget | null>(null)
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
  const redraw = useCallback(() => {
    const c = canvasRef.current
    const s = useStore.getState()
    if (!c || !s.bg || !frameRef.current) return
    if (c.width !== s.doc.width) c.width = s.doc.width
    if (c.height !== s.doc.height) c.height = s.doc.height
    const ctx = c.getContext('2d')
    if (ctx) drawScene(ctx, s.doc, frameRef.current, s.assets, { skipId: s.editing })
  }, [])
  useEffect(redraw, [redraw, doc, assets, editing, fontTick])
  usePlayback(bg, frameRef, redraw)

  const toBoard = (e: { clientX: number; clientY: number }) => {
    const r = boardRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || editing) return
    const p = toBoard(e)
    const target = e.target as HTMLElement
    const layerEl = target.closest<HTMLElement>('[data-layer]')
    if (tool === 'text') {
      dragRef.current = { kind: 'draw', sx: p.x, sy: p.y }
      setDraft({ x: p.x, y: p.y, w: 0, h: 0 })
    } else if (layerEl) {
      const l = doc.layers.find(x => x.id === layerEl.dataset.layer)!
      select(l.id)
      if (l.locked) { showToast('This layer is locked. Unlock it to move.'); return }
      const h = target.dataset.handle as Handle | undefined
      dragRef.current = { kind: h ? `resize-${h}` : 'move', id: l.id, sx: p.x, sy: p.y, ox: layerX(l, W), oy: layerY(l, H), ow: l.w, oh: layerHeight(l), osize: l.kind === 'text' ? l.size : 0, moved: false }
    } else {
      select(null)
      return
    }
    boardRef.current!.setPointerCapture(e.pointerId)
    e.preventDefault()
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d) return
    const p = toBoard(e)
    const dx = p.x - d.sx, dy = p.y - d.sy
    if (d.kind === 'draw') {
      setDraft({ x: Math.min(p.x, d.sx), y: Math.min(p.y, d.sy), w: Math.abs(dx), h: Math.abs(dy) })
      return
    }
    if (Math.abs(dx) + Math.abs(dy) > inv) d.moved = true
    if (!d.moved) return
    const l = useStore.getState().doc.layers.find(x => x.id === d.id)
    if (!l) return
    if (d.kind === 'move') {
      const s = snapMove(l, d.ox + dx, d.oy + dy, useStore.getState().doc, 6 * inv)
      setGuides({ gx: s.gx, gy: s.gy })
      setLayer(l.id, { x: s.x, y: s.y })
    } else {
      setLayer(l.id, resizePatch(l, d, d.kind.slice(7) as Handle, dx, dy, e.shiftKey))
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d) return
    dragRef.current = null
    setGuides({ gx: null, gy: null })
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
    if (d.moved) commit()
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]')
    const l = el && doc.layers.find(x => x.id === el.dataset.layer)
    if (l && l.kind === 'text' && !l.locked && tool === 'select') setEditing(l.id)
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
    openAnyFile(f, { asBackground: target === 'background', at })
  }

  const editingLayer = editing ? doc.layers.find((l): l is TextLayer => l.id === editing && l.kind === 'text') : null

  return (
    <main
      className={'stage' + (dragOver ? ' dragover' : '')}
      onDragOver={e => { e.preventDefault(); const t = dropTargetAt(e); if (t !== dragOver) setDragOver(t) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(null) }}
      onDrop={onDrop}
    >
      {bg && (
        <div className="toolbar">
          <button className={'tool' + (tool === 'select' ? ' on' : '')} onClick={() => setTool('select')} title="Select & move (V)" aria-label="Select tool"><Icon.cursor /><kbd>V</kbd></button>
          <button className={'tool' + (tool === 'text' ? ' on' : '')} onClick={() => setTool('text')} title="Drag on the image to place text (T)" aria-label="Text tool"><Icon.text /><kbd>T</kbd></button>
          <div className="tsep" />
          <button className="tool" onClick={() => setZoom(Math.max(0.05, scale / 1.25))} title="Zoom out" aria-label="Zoom out"><Icon.minus /></button>
          <button className="tool zoomlbl" onClick={() => setZoom(null)} title="Fit to screen">{zoom == null ? 'Fit' : Math.round(scale * 100) + '%'}</button>
          <button className="tool" onClick={() => setZoom(Math.min(4, scale * 1.25))} title="Zoom in" aria-label="Zoom in"><Icon.plus /></button>
          <div className="tsep" />
          <button className={'tool tog' + (checker ? ' on' : '')} onClick={toggleChecker} title="Toggle transparency grid" aria-label="Transparency grid"><Icon.grid /></button>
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
                if (!l.visible) return null
                const isSel = l.id === sel
                const missing = l.kind === 'image' && !assets[l.assetId]
                return (
                  <div
                    key={l.id}
                    data-layer={l.id}
                    className={'layer' + (isSel ? ' sel' : '') + (l.locked ? ' locked' : '') + (l.id === editing ? ' editing' : '') + (missing ? ' missing' : '')}
                    style={{ left: layerX(l, W), top: layerY(l, H), width: l.w, height: layerHeight(l), zIndex: doc.layers.length - i }}
                  >
                    {isSel && (
                      <span className={'badge' + (isAuto(l) ? ' auto' : '')}>
                        {l.locked && <Icon.lock />}{layerX(l, W)}, {layerY(l, H)}{isAuto(l) ? ' · auto' : ''}
                        {l.kind === 'image' && <span className="dim"> · {l.w}×{l.h}</span>}
                      </span>
                    )}
                    {missing && <span className="missing-label">Missing image</span>}
                    {isSel && !l.locked && <>
                      <i className="handle h-w" data-handle="w" />
                      <i className="handle h-e" data-handle="e" />
                      {l.kind === 'image' && <i className="handle h-s" data-handle="s" />}
                      <i className="handle h-se" data-handle="se" />
                    </>}
                  </div>
                )
              })}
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
            <div className={'drop-zone el' + (dragOver === 'element' ? ' on' : '')}><div className="drop-card"><Icon.image /><b>Add as element</b><span>Lands where you drop it</span></div></div>
            <div className={'drop-zone bgz' + (dragOver === 'background' ? ' on' : '')}><div className="drop-card"><Icon.image /><b>Replace background</b><span>Text and elements are kept</span></div></div>
          </div>
        ) : <div className="drop-veil">Drop an image, GIF or MP4 to use as the overlay, or a .lyro project to open it.</div>}
      </div>

      {isAnimated(bg) && <Timeline bg={bg} />}
      <div className="hintbar" style={{ visibility: bg ? 'visible' : 'hidden' }}>
        <span><kbd>T</kbd> drag on the image to place text</span>
        <span className="hide-md">Double-click to edit text in place</span>
        <span className="hide-md"><kbd>←↑↓→</kbd> nudge · <kbd>Shift</kbd> ×10</span>
      </div>
    </main>
  )
}
