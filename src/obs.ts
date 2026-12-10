/**
 * OBS Browser Source player for /obs/<id>. Shows whichever the editor published last:
 *  - a live scene: drawn here with the editor's renderer (animated backgrounds keep playing)
 *  - a rendered file: shown as an image / looping video
 * New versions arrive through a realtime ping, with a slow poll as a safety net.
 */
import './fontFaces'
import { ensureFxAssets } from './lib/gl3d'
import { createFrameReader, disposeBackground, loadBackground, type Background, type FrameReader } from './lib/background'
import { loadAsset, movingAssets } from './lib/media'
import { hasEndlessLoops } from './lib/loops'
import { marksAnimating } from './lib/marks'
import { ensureFonts, registerCustomFont } from './lib/fonts'
import { drawScene } from './lib/render'
import { animatingAt, groupAnimatingAt } from './lib/anim'
import type { Scene } from './lib/scene'
import { RENDERS_BUCKET, liveChannel, supabase } from './lib/supabase'
import type { Asset } from './types'

interface Row { file_path: string | null; updated_at: string; scene: Scene | null; scene_at: string | null }

const id = /^\/obs\/([\w-]+)/.exec(location.pathname)?.[1] ?? new URLSearchParams(location.search).get('id')
const publicUrl = (path: string) => supabase!.storage.from(RENDERS_BUCKET).getPublicUrl(path).data.publicUrl

async function fetchBlob(path: string) {
  const r = await fetch(publicUrl(path))
  if (!r.ok) throw new Error(`Could not load ${path}`)
  return r.blob()
}

function mount(el: HTMLElement) {
  el.id = 'm'
  document.getElementById('m')!.replaceWith(el)
}

/* ---------- scene mode ---------- */

let bgState: { path: string | null; bg: Background | null; reader: FrameReader | null } = { path: null, bg: null, reader: null }
const assetCache = new Map<string, Asset>()
const fontPaths = new Map<string, string>()
let canvas: HTMLCanvasElement | null = null
let drawing: { scene: Scene; assets: Record<string, Asset> } | null = null
let raf = 0
/** bumped on every (re)start so a frame still awaiting a decode never revives an old loop */
let drawGen = 0
/** layer animations play from the first time the overlay is shown (OBS: when the source loads or refreshes), or from the last replay */
let animStart = 0
let shownOnce = false
let lastReplay: number | undefined
/** groups restarted by their Replay button: group id → performance.now() */
const groupStart = new Map<string, number>()
let lastGroupReplay: Record<string, number> = {}

function dropBackground() {
  bgState.reader?.dispose()
  if (bgState.bg) disposeBackground(bgState.bg)
  bgState = { path: null, bg: null, reader: null }
}

async function showScene(scene: Scene) {
  const bgPath = scene.bg?.path ?? null
  if (bgPath !== bgState.path) {
    const bg = scene.bg ? await loadBackground(await fetchBlob(scene.bg.path), scene.bg.name) : null
    dropBackground()
    bgState = { path: bgPath, bg, reader: bg ? createFrameReader(bg, { shareVideo: true }) : null }
    if (bg?.kind === 'video') void bg.video.play().catch(() => {})
  }

  const assets: Record<string, Asset> = {}
  for (const [assetId, f] of Object.entries(scene.assets)) {
    let a = assetCache.get(f.path)
    if (!a) {
      const blob = await fetchBlob(f.path)
      a = await loadAsset(blob, f.name, assetId)
      assetCache.set(f.path, a)
    }
    assets[assetId] = a
  }

  for (const f of scene.fonts) {
    if (fontPaths.get(f.family) === f.path) continue
    await registerCustomFont({ family: f.family, fileName: f.name, data: await (await fetchBlob(f.path)).arrayBuffer() })
    fontPaths.set(f.family, f.path)
  }
  await ensureFonts(scene.doc.layers)
  await ensureFxAssets()

  if (!canvas) { canvas = document.createElement('canvas'); mount(canvas) }
  if (canvas.width !== scene.doc.width) canvas.width = scene.doc.width
  if (canvas.height !== scene.doc.height) canvas.height = scene.doc.height
  // start the clock once everything is loaded, so the entrance is not missed; a new `replay` restarts it
  if (!shownOnce || scene.replay !== lastReplay) animStart = performance.now()
  // a group whose replay stamp changed restarts on its own (the first scene only records the stamps)
  const stamps = scene.groupReplay ?? {}
  if (shownOnce) for (const [g, at] of Object.entries(stamps)) if (lastGroupReplay[g] !== at) groupStart.set(g, performance.now())
  if (shownOnce && scene.replay !== lastReplay) groupStart.clear() // "Replay animations" restarts everything together
  lastGroupReplay = stamps
  shownOnce = true
  lastReplay = scene.replay
  drawing = { scene, assets }
  startDrawing()
}

function startDrawing() {
  cancelAnimationFrame(raf)
  const gen = ++drawGen
  const ctx = canvas!.getContext('2d')!
  let lastDraw = 0, fxOnly = false
  const frame = async (stamp?: number) => {
    if (!drawing || gen !== drawGen) return
    // looping text effects / snow alone are drawn at 30 fps (they are designed for it), saving OBS half the work
    if (fxOnly && stamp != null && stamp - lastDraw < 1000 / 30 - 2) { raf = requestAnimationFrame(frame); return }
    lastDraw = stamp ?? performance.now()
    const { bg, reader } = bgState
    // video plays natively; animated GIF/WebP frames are picked by wall-clock time
    const src = !bg || !reader ? null : bg.kind === 'video' ? bg.video : await reader.get(performance.now() / 1000)
    if (!drawing || gen !== drawGen) return
    const now = performance.now()
    const t = (now - animStart) / 1000
    const doc = drawing.scene.doc
    const groupT: Record<string, number> = {}
    for (const [g, at] of groupStart) groupT[g] = (now - at) / 1000
    drawScene(ctx, doc, src, drawing.assets, { t, groupT })
    // keep drawing while the background moves or something is still animating
    const groupMoving = Object.entries(groupT).some(([g, gt]) => groupAnimatingAt(doc, g, gt))
    const busy = (bg && bg.kind !== 'image') || groupMoving || animatingAt(doc, t) || movingAssets(doc, drawing.assets).length > 0 || marksAnimating()
    fxOnly = !busy && hasEndlessLoops(doc)
    if (busy || fxOnly) raf = requestAnimationFrame(frame)
  }
  void frame()
}

/* ---------- file mode ---------- */

function showFile(path: string) {
  drawing = null
  canvas = null
  drawGen++
  cancelAnimationFrame(raf)
  dropBackground()
  const url = publicUrl(path)
  const el = /\.mp4$/.test(path)
    ? Object.assign(document.createElement('video'), { autoplay: true, loop: true, muted: true, playsInline: true })
    : document.createElement('img')
  el.src = url
  mount(el)
}

/* ---------- sync ---------- */

let shown: string | null = null
let busy = false
let again = false

async function refresh() {
  if (!supabase || !id) return
  if (busy) { again = true; return }
  busy = true
  try {
    const { data } = await supabase.rpc('live_link', { p_id: id })
    const row = (data as Row[] | null)?.[0]
    if (!row) return
    const useScene = !!row.scene && (!row.file_path || new Date(row.scene_at ?? 0) >= new Date(row.updated_at))
    const key = useScene ? `scene:${row.scene_at}` : `file:${row.file_path}`
    if (key === shown) return
    if (useScene) await showScene(row.scene!)
    else if (row.file_path) showFile(row.file_path)
    shown = key
  } catch (e) {
    // keep showing the previous version; the next ping or poll retries
    console.warn('[lyro] live update failed', e)
  } finally {
    busy = false
    if (again) { again = false; void refresh() }
  }
}

if (supabase && id) {
  supabase.channel(liveChannel(id))
    .on('broadcast', { event: 'update' }, () => void refresh())
    // also catches anything published while the connection was down
    .subscribe(status => { if (status === 'SUBSCRIBED') void refresh() })
  // safety net in case realtime is blocked
  setInterval(() => void refresh(), 15_000)
}
