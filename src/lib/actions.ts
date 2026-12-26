import { deckOf, emptyDoc, parkedSlide, selectedLayer, useStore } from '../store'
import { setTab } from './inspectorTab'
import { ensureFxAssets } from './gl3d'
import type { Asset, CustomFont, Doc, ExportFormat, ResetMode } from '../types'
import { groupHasAnimation, hasAnimations } from './anim'
import { replayGroupLive } from './liveScene'
import { BACKGROUND_ACCEPT, BACKGROUND_TYPES, createFrameReader, isAnimated, loadBackground, sniffType, type Background } from './background'
import { isBgLayer, newTextLayer, tidyGroups, uid } from './layers'
import { memberIds } from './groups'
import { canvasToBlob, downloadBlob, pickFile, slug } from './files'
import { ensureFonts, fontFamilyFromFile, registerCustomFont } from './fonts'
import { drawScene } from './render'
import { PROJECT_EXT, ProjectError, deckAssetIds, normalizeDeck, normalizeDoc, packProject, singleSlideDeck, unpackProject, usedTFiles, type StoredAsset } from './projectFile'
import { fromStored, linkFor, toStored } from './slides'
import { clearAutosave, readAutosave, writeAutosave } from './persist'
import { SAMPLE_LAYERS, sampleOverlay } from './sample'
import { MEDIA_ACCEPT, MEDIA_TYPES, loadAsset, movingAssets } from './media'
import { hasEndlessLoops } from './loops'
import { defaultWeather } from './weather'
import { probeMedia, shouldOffer, type Probe, type ReduceTarget } from './reduce'

export const PROJECT_ACCEPT = `${PROJECT_EXT},.zip,.json,application/json,application/zip`
export const FONT_ACCEPT = '.ttf,.otf,.woff,.woff2'

const toast = (m: string) => useStore.getState().showToast(m)
const errMsg = (e: unknown, fallback: string) => (e instanceof ProjectError || e instanceof Error ? e.message : fallback)

const makeBackground = (blob: Blob, name: string): Promise<Background> => loadBackground(blob, name)

/** Image, video or animated GIF / WebP as an asset for image layers and frames. */
export const makeAsset = (blob: Blob, name: string, id = uid('A')): Promise<Asset> => loadAsset(blob, name, id)

async function makeAssets(stored: StoredAsset[]): Promise<Record<string, Asset>> {
  const out: Record<string, Asset> = {}
  for (const a of stored) {
    try { out[a.id] = await makeAsset(a.blob, a.name, a.id) } catch { toast(`"${a.name}" in this project could not be loaded.`) }
  }
  return out
}

/**
 * Big files (over 1920px or a few MB) first get the "reduce" dialog: keep, resize or compress.
 * Resolves with the file to import, or null when the import was cancelled there.
 */
export async function offerReduce(file: Blob, name: string, target: ReduceTarget = 'media', known?: Probe): Promise<{ blob: Blob; name: string } | null> {
  // a stinger that has to be converted comes with its probe (read from its headers: it can't be played)
  if (known) {
    return new Promise(resolve => {
      const s = useStore.getState()
      s.reduceReq?.resolve(null)
      s.setReduceReq({ file, name, probe: known, resolve, target })
    })
  }
  const probe = await probeMedia(file, name)
  // stingers always get the choice (when this browser can re-encode); other files only when big
  const stinger = target === 'stinger' && probe?.kind === 'video' && typeof VideoEncoder !== 'undefined'
  if (!probe || (!stinger && !shouldOffer(probe))) return { blob: file, name }
  if (stinger) probe.audio = await import('./stinger').then(m => m.stingerHasAudio(file)).catch(() => false)
  return new Promise(resolve => {
    const s = useStore.getState()
    s.reduceReq?.resolve(null) // a newer import replaces one still waiting
    s.setReduceReq({ file, name, probe, resolve, target })
  })
}

const storedAssets = (assets: Record<string, Asset>): StoredAsset[] =>
  Object.values(assets).map(({ id, name, blob }) => ({ id, name, blob }))

/**
 * Add an image, video or animated GIF on top of the overlay as a draggable element (logo, badge,
 * sticker, animation…). Without an overlay yet, the file becomes the overlay instead.
 */
export async function addImageElement(file: Blob, name: string, at?: { x: number; y: number }) {
  const type = sniffType(file, name)
  if (!useStore.getState().bg || !MEDIA_TYPES.includes(type)) return importBackground(file, name)
  const picked = await offerReduce(file, name)
  if (!picked) return
  try {
    const asset = await makeAsset(picked.blob, picked.name)
    const s = useStore.getState()
    s.addImageLayer(asset, at)
    const what = asset.media?.kind === 'video' ? 'Video' : asset.media ? 'Animation' : 'Image'
    toast(`${what} added. Drag it into place, and use the corner to resize.`)
  } catch (e) {
    toast(errMsg(e, 'That file could not be read.'))
  }
}

export async function pickAndAddImage() {
  const f = await pickFile(MEDIA_ACCEPT)
  if (f) await addImageElement(f, f.name)
}

/** Swap the picture of an existing image layer, keeping its width and position. */
export async function replaceLayerImage(layerId: string) {
  const f = await pickFile(MEDIA_ACCEPT)
  const picked = f && await offerReduce(f, f.name)
  if (!picked) return
  try {
    const asset = await makeAsset(picked.blob, picked.name)
    const s = useStore.getState()
    const l = s.doc.layers.find(x => x.id === layerId)
    if (!l || l.kind !== 'image') return
    s.addAsset(asset)
    s.setLayer(l.id, { assetId: asset.id, h: Math.max(1, Math.round(l.w * asset.img.naturalHeight / asset.img.naturalWidth)) })
    s.commit()
    toast('Replaced.')
  } catch (e) {
    toast(errMsg(e, 'That file could not be read.'))
  }
}

/** Pick an image, GIF or video for a green screen; resolves to its asset id (added to the library). */
export async function pickScreenMedia(): Promise<string | null> {
  const f = await pickFile(MEDIA_ACCEPT)
  const picked = f && await offerReduce(f, f.name)
  if (!picked) return null
  try {
    const asset = await makeAsset(picked.blob, picked.name)
    useStore.getState().addAsset(asset)
    return asset.id
  } catch (e) {
    toast(errMsg(e, 'That file could not be read.'))
    return null
  }
}

/**
 * Pick an eliminated effect: added as it is, without offering to shrink it (shrinking re-encodes the
 * picture only and would drop the sound). Returns the new asset's id.
 */
export async function pickEffectMedia(): Promise<string | null> {
  const f = await pickFile(MEDIA_ACCEPT)
  // a 4K / 50 fps effect gets the reduce dialog too (it plays over the whole overlay)
  const picked = f && await offerReduce(f, f.name)
  if (!picked) return null
  try {
    const asset = await makeAsset(picked.blob, picked.name)
    useStore.getState().addAsset(asset)
    return asset.id
  } catch (e) {
    toast(errMsg(e, 'That file could not be read.'))
    return null
  }
}

export function resetImageSize(layerId: string) {
  const s = useStore.getState()
  const l = s.doc.layers.find(x => x.id === layerId)
  // the overlay's layer: back to covering the canvas
  if (l && isBgLayer(l)) { s.setLayer(l.id, { x: 0, y: 0, w: s.doc.width, h: s.doc.height }); s.commit(); return }
  const a = l?.kind === 'image' ? s.assets[l.assetId] : undefined
  if (!l || !a) return
  s.setLayer(l.id, { w: a.img.naturalWidth, h: a.img.naturalHeight })
  s.commit()
}

/**
 * Play one group's / template's animations again from the start, all together as set per element,
 * in the editor and (when live) in OBS. Other layers are not touched.
 */
export function replayGroup(group: string) {
  const s = useStore.getState()
  if (!groupHasAnimation(s.doc, group)) return
  s.setGroupReplay(group, true)
  replayGroupLive(group)
}

/** Hide the layers, or show them all if every one is hidden already (one undo step). */
export function toggleVisibility(ids: string[]) {
  const s = useStore.getState()
  const picked = s.doc.layers.filter(l => ids.includes(l.id))
  if (!picked.length) return
  const visible = !picked.some(l => l.visible)
  s.putLayers(picked.map(l => ({ ...l, visible })))
  s.commit()
}

/** Put an image into a frame: it is scaled to cover the frame, centred. */
export async function fillFrame(layerId: string, file: Blob, name: string) {
  if (!MEDIA_TYPES.includes(sniffType(file, name))) return toast('Frames take an image (PNG, JPG, WebP), an animated GIF or a video (MP4, WebM, MOV).')
  const picked = await offerReduce(file, name)
  if (!picked) return
  try {
    const asset = await makeAsset(picked.blob, picked.name)
    const s = useStore.getState()
    const l = s.doc.layers.find(x => x.id === layerId)
    if (!l || l.kind !== 'frame') return
    s.addAsset(asset)
    s.setLayer(l.id, { assetId: asset.id, zoom: 1, panX: 0, panY: 0 })
    s.commit()
    s.select(l.id)
    toast('Placed in the frame. Double-click it to move the picture inside.')
  } catch (e) {
    toast(errMsg(e, 'That file could not be read.'))
  }
}

export async function pickAndFillFrame(layerId: string) {
  const f = await pickFile(MEDIA_ACCEPT)
  if (f) await fillFrame(layerId, f, f.name)
}

export function addFrame() {
  useStore.getState().addFrameLayer()
  toast('Frame added. Drop an image on it, or double-click it to pick one.')
}

export const BLANK_MIN = 16
export const BLANK_MAX = 8192
export const BLANK_SIZES: [number, number, string][] = [[1920, 1080, 'Full HD'], [1280, 720, 'HD'], [1080, 1920, 'Vertical'], [1080, 1080, 'Square']]

/** Start without an overlay file: a transparent canvas of the given size, to build on with text, images and frames. */
export async function startBlank(width: number, height: number) {
  if (!(width >= BLANK_MIN && width <= BLANK_MAX && height >= BLANK_MIN && height <= BLANK_MAX)) {
    return toast(`Canvas size must be ${BLANK_MIN}–${BLANK_MAX}px per side.`)
  }
  width = Math.round(width); height = Math.round(height)
  try {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    const bg = await makeBackground(await canvasToBlob(c, 'image/png'), `transparent-${width}x${height}.png`)
    useStore.getState().setBackground(bg)
    toast(`Blank ${width}×${height} canvas (transparent). Add text, images or frames.`)
  } catch (e) {
    toast(errMsg(e, 'Could not create the canvas.'))
  }
}

export async function importBackground(file: Blob, name: string) {
  if (!BACKGROUND_TYPES.includes(sniffType(file, name))) return toast('Use a PNG, JPG, WebP, GIF or MP4 file.')
  const picked = await offerReduce(file, name)
  if (!picked) return
  try {
    const first = !useStore.getState().bg
    const bg = await makeBackground(picked.blob, picked.name)
    useStore.getState().setBackground(bg)
    const what = bg.kind === 'image' ? '' : bg.kind === 'video' ? ` video (${bg.duration.toFixed(1)}s)` : ` animation (${bg.duration.toFixed(1)}s)`
    toast(first ? `Imported ${bg.width}×${bg.height}${what}. Press T and drag to place text.` : 'Background replaced. Your layers are kept.')
  } catch (e) {
    toast(errMsg(e, 'That image could not be read.'))
  }
}

/** Route any dropped/picked file to the right importer. Images become elements unless `asBackground`. */
export async function openAnyFile(file: File, opts: { asBackground?: boolean; at?: { x: number; y: number }; frame?: string } = {}) {
  if (opts.frame && MEDIA_TYPES.includes(sniffType(file))) return fillFrame(opts.frame, file, file.name)
  if (BACKGROUND_TYPES.includes(sniffType(file))) {
    return opts.asBackground || !useStore.getState().bg ? importBackground(file, file.name) : addImageElement(file, file.name, opts.at)
  }
  if (/\.(ttf|otf|woff2?)$/i.test(file.name)) return addCustomFont(file)
  return openProject(file)
}

export async function openProject(file: Blob) {
  try {
    const p = await unpackProject(file)
    const s = useStore.getState()
    if (p.layoutOnly) {
      // Layout-only template: keep the current image, apply the text layers.
      const tpl = p.deck.slides[0].doc
      const doc = s.bg ? { ...tpl, width: s.doc.width, height: s.doc.height } : tpl
      // keep the image elements and frames already in this project
      useStore.setState({ doc: tidyGroups({ ...doc, name: s.doc.name, layers: [...doc.layers, ...s.doc.layers.filter(l => l.kind !== 'text')], groups: s.doc.groups, bgKey: s.doc.bgKey, groupFx: s.doc.groupFx, weather: s.doc.weather, elimFx: s.doc.elimFx }), sel: [], editing: null })
      s.commit()
      return toast(`Loaded ${doc.layers.length} text layers from the template.`)
    }
    for (const f of p.fonts) await registerCustomFont(f).catch(() => toast(`Font "${f.family}" in this project could not be loaded.`))
    const deck = await fromStored(p.deck)
    s.replaceDeck(deck, p.fonts, await makeAssets(p.assets))
    const n = deck.slides.filter(x => x.role === 'slide').length
    toast(`Opened "${deck.name}"${n > 1 ? ` (${n} slides)` : ''}.`)
  } catch (e) {
    toast(errMsg(e, 'This file could not be opened.'))
  }
}

export async function pickAndOpenProject() {
  const f = await pickFile(PROJECT_ACCEPT)
  if (f) await openProject(f)
}

/**
 * A new slide from an image, GIF or video (its overlay), opened in the editor. Big files get the same
 * "reduce before import" choice (resize / compress) as the first overlay.
 */
export async function importSlide(file: Blob, name: string, link = '') {
  if (!BACKGROUND_TYPES.includes(sniffType(file, name))) return toast('Use a PNG, JPG, WebP, GIF or MP4 file.')
  const picked = await offerReduce(file, name)
  if (!picked) return
  try {
    const bg = await makeBackground(picked.blob, picked.name)
    const title = picked.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 60) || 'Slide'
    useStore.getState().addSlide(parkedSlide({ ...emptyDoc(), name: title, width: bg.width, height: bg.height }, bg, { output: linkFor(link) }))
    const what = bg.kind === 'image' ? '' : bg.kind === 'video' ? ' (video)' : ' (animation)'
    toast(`New slide "${title}"${what}, ${bg.width}×${bg.height}.`)
  } catch (e) {
    toast(errMsg(e, 'That file could not be read.'))
  }
}

export async function pickAndImportSlide(link = '') {
  const f = await pickFile(BACKGROUND_ACCEPT)
  if (f) await importSlide(f, f.name, link)
}

export async function pickAndImportBackground() {
  const f = await pickFile(BACKGROUND_ACCEPT)
  if (f) await importBackground(f, f.name)
}

export async function saveProject() {
  const s = useStore.getState()
  try {
    const blob = await packProject(toStored(deckOf(s)), s.fonts, storedAssets(s.assets))
    downloadBlob(blob, slug(s.deckName, 'overlay') + PROJECT_EXT)
    toast('Project saved with its images, layout and fonts.')
  } catch (e) {
    toast(errMsg(e, 'Could not save the project.'))
  }
}

/**
 * keep-overlay: removes all text + image layers, keeps the background (undoable).
 * blank: back to an empty canvas, the overlay is removed too (not undoable).
 * Uploaded fonts stay available in both cases.
 */
export async function resetProject(mode: ResetMode) {
  const s = useStore.getState()
  s.setResetOpen(false)
  if (mode === 'keep-overlay') {
    const n = s.doc.layers.length
    s.clearLayers()
    return toast(`Removed ${n} layer${n === 1 ? '' : 's'}. The overlay is kept. Ctrl+Z to undo.`)
  }
  s.replaceProject({ ...emptyDoc(), name: s.deckName === 'Sample scoreboard' ? emptyDoc().name : s.deckName }, null, s.fonts, {})
  await clearAutosave().catch(() => {})
  toast('Canvas cleared. Import an overlay to start again.')
}

export async function addCustomFont(file: File) {
  try {
    const data = await file.arrayBuffer()
    const font: CustomFont = { family: fontFamilyFromFile(file.name), fileName: file.name, data }
    await registerCustomFont(font)
    const s = useStore.getState()
    s.setFonts([...s.fonts.filter(f => f.family !== font.family), font])
    const sel = selectedLayer(s)
    if (sel?.kind === 'text') { s.setLayer(sel.id, { font: font.family, weight: 400 }); s.commit() }
    toast(`Font "${font.family}" added.`)
  } catch {
    toast('That font file could not be read.')
  }
}

export async function pickAndAddFont() {
  const f = await pickFile(FONT_ACCEPT)
  if (f) await addCustomFont(f)
}

export async function loadSample() {
  try {
    const blob = await sampleOverlay()
    const bg = await makeBackground(blob, 'sample-scoreboard.png')
    const layers = SAMPLE_LAYERS.map((p, i) => newTextLayer(p, i))
    useStore.getState().replaceProject({ name: 'Sample scoreboard', width: 1920, height: 1080, layers, groups: {}, bgKey: null, groupFx: {} }, bg, useStore.getState().fonts, {})
    toast('Sample loaded. Try dragging the text around.')
  } catch (e) {
    toast(errMsg(e, 'Could not load the sample.'))
  }
}

/* ---------- export ---------- */

export const FORMAT_INFO: Record<ExportFormat, { label: string; ext: string; mime: string; note: string }> = {
  png: { label: 'PNG', ext: 'png', mime: 'image/png', note: 'Full colour with smooth transparency. Best quality for OBS.' },
  gif: { label: 'GIF', ext: 'gif', mime: 'image/gif', note: 'Animated GIF that loops. Max 256 colours and no soft transparency, and files get big at full size.' },
  mp4: { label: 'MP4', ext: 'mp4', mime: 'video/mp4', note: 'H.264 video with smooth colours and small files. MP4 has no transparency, so empty areas get the fill colour.' },
}

/** Formats offered: still overlays export PNG; animated overlays, layer animations, video / GIF elements, text effects or snow export GIF or MP4. */
export const formatsFor = (bg: Background | null, doc: Doc, assets: Record<string, Asset>): ExportFormat[] =>
  (isAnimated(bg) || hasAnimations(doc) || movingAssets(doc, assets).length || hasEndlessLoops(doc) ? ['mp4', 'gif'] : ['png'])

/** Render the still composite at native resolution with the shared renderer. */
export async function renderComposite(canvas: HTMLCanvasElement) {
  const { doc, bg, assets, playhead } = useStore.getState()
  canvas.width = doc.width
  canvas.height = doc.height
  await ensureFonts(doc.layers)
  await ensureFxAssets()
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available.')
  // For animated overlays this is a poster frame at the current playhead.
  const reader = bg ? createFrameReader(bg) : null
  try {
    drawScene(ctx, doc, reader ? await reader.get(playhead) : null, assets, { instantMarks: true })
  } finally {
    reader?.dispose()
  }
}

export function outputName(fmt: ExportFormat) {
  const s = useStore.getState()
  // with several slides, the file is named after the project and the slide
  const many = s.slides.length > 1 && s.doc.name !== s.deckName
  return `${slug(many ? `${s.deckName} ${s.doc.name}` : s.deckName, 'overlay')}.${FORMAT_INFO[fmt].ext}`
}

export async function downloadResult(canvas: HTMLCanvasElement) {
  try {
    downloadBlob(await canvasToBlob(canvas, 'image/png'), outputName('png'))
    toast('Image downloaded.')
  } catch (e) {
    toast(errMsg(e, 'Could not export the image.'))
  }
}

export async function copyResult(canvas: HTMLCanvasElement) {
  try {
    const blob = await canvasToBlob(canvas, 'image/png')
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    toast('Copied to clipboard.')
  } catch {
    toast('Clipboard access was blocked. Use Download instead.')
  }
}

/* ---------- autosave ---------- */

export async function restoreAutosave() {
  try {
    const data = await readAutosave()
    if (data) {
      for (const f of data.fonts ?? []) await registerCustomFont(f).catch(() => {})
      // v1 autosaves hold one overlay (and may have layers without `kind`; normalizeDoc fixes them)
      const stored = data.version === 2 ? normalizeDeck(data.deck) : data.doc ? singleSlideDeck(normalizeDoc(data.doc), data.background) : null
      if (stored) useStore.getState().replaceDeck(await fromStored(stored), data.fonts ?? [], await makeAssets(data.assets ?? []))
    }
  } catch {
    toast('Could not restore your last session.')
  } finally {
    useStore.setState({ hydrated: true })
  }
}

export function startAutosave() {
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = async () => {
    const s = useStore.getState()
    useStore.setState({ save: 'saving' })
    try {
      const deck = toStored(deckOf(s))
      // only keep images still referenced by a layer, and transition files still used by a preset
      const used = deckAssetIds(deck.slides)
      const usedT = usedTFiles(deck.transitions)
      deck.tfiles = deck.tfiles.filter(f => usedT.has(f.id))
      await writeAutosave({ version: 2, deck, fonts: s.fonts, assets: storedAssets(s.assets).filter(a => used.has(a.id)), savedAt: Date.now() })
      useStore.setState({ save: 'saved' })
    } catch {
      useStore.setState({ save: 'error' })
    }
  }
  return useStore.subscribe((s, prev) => {
    if (!s.hydrated || (s.doc === prev.doc && s.bg === prev.bg && s.fonts === prev.fonts && s.assets === prev.assets && s.slides === prev.slides
      && s.deckName === prev.deckName && s.transitions === prev.transitions && s.defaultTransition === prev.defaultTransition && s.tfiles === prev.tfiles && s.onAir === prev.onAir && s.outputs === prev.outputs)) return
    clearTimeout(timer)
    timer = setTimeout(flush, 700)
  })
}

/** File → Weather effects: shows the weather settings in the Canvas panel (winter to start with, if none yet). */
export function openWeatherSettings() {
  const s = useStore.getState()
  if (!s.bg) return
  const had = !!s.doc.weather
  useStore.setState(st => ({ doc: { ...st.doc, weather: st.doc.weather ?? defaultWeather('winter') }, sel: [], editing: null, tool: 'select' }))
  // the weather settings are in the canvas panel's Scene tab
  setTab('canvas', 'scene')
  if (!had) { useStore.getState().commit(); toast('Winter is on. Pick another season or add mist in the Canvas panel on the right.') }
}

/**
 * Mark layers as eliminated (greyed out with a skull), or unmark them if they all are already.
 * A whole group / template gets one skull for the group.
 */
export function toggleMarked(ids: string[]) {
  const s = useStore.getState()
  const picked = s.doc.layers.filter(l => ids.includes(l.id))
  if (!picked.length) return
  const dead = !picked.every(l => l.dead)
  s.putLayers(picked.map(l => {
    const { dead: _old, ...rest } = l
    return dead ? { ...rest, dead: true } : rest
  }))
  s.commit()
  toast(dead ? 'Marked as eliminated. Press K (or the skull) again to undo.' : 'Mark removed.')
}

/** the layer itself, or its whole group / template when it belongs to one (a player card) */
export const markTargets = (layerId: string) => {
  const { doc } = useStore.getState()
  const l = doc.layers.find(x => x.id === layerId)
  // its own (innermost) group: a player card inside a team group marks just that card
  return l?.group ? memberIds(doc, l.group) : [layerId]
}
