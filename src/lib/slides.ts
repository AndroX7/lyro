import { currentSlides, outputOf, parkedSlide, useStore, type DeckData } from '../store'
import type { Background, ParkedSlide, TFile, TransitionKind } from '../types'
import { createFrameReader, loadBackground } from './background'
import { canvasToBlob, pickFile } from './files'
import { ensureFonts } from './fonts'
import { drawScene } from './render'
import { normalizeDoc, type StoredDeck } from './projectFile'
import { newPreset, resolveTransition, tfileType, transitionSource } from './transitions'
import { takeLive } from './liveScene'
import { uid } from './layers'

/**
 * Slides: one project holds several overlays, shown one at a time on the same OBS link.
 * The operator puts any slide on air ("Take") with a transition. Slides can also go to live links of
 * their own (outputs): each link shows one of its slides, taken on its own.
 */

const toast = (m: string) => useStore.getState().showToast(m)

/* ---------- storing ---------- */

export function toStored(deck: DeckData): StoredDeck {
  return {
    name: deck.name, slideId: deck.slideId, transitions: deck.transitions, defaultTransition: deck.defaultTransition, outputs: deck.outputs, onAir: deck.onAir,
    slides: deck.slides.map(x => ({ id: x.id, role: x.role, output: x.output, transIn: x.transIn, transOut: x.transOut, doc: x.doc, background: x.bg && { blob: x.bg.blob, name: x.bg.name } })),
    tfiles: Object.values(deck.tfiles).map(({ id, name, blob }) => ({ id, name, blob })),
  }
}

export const makeTFile = (id: string, name: string, blob: Blob): TFile => ({ id, name, blob, url: URL.createObjectURL(blob) })

/** Load a stored deck: backgrounds are decoded per slide (each needs its own video element). */
export async function fromStored(d: StoredDeck): Promise<DeckData> {
  const slides: ParkedSlide[] = []
  for (const x of d.slides) {
    const doc = normalizeDoc(x.doc)
    let bg: Background | null = null
    if (x.background) {
      bg = await loadBackground(x.background.blob, x.background.name).catch(() => { toast(`The overlay of "${doc.name}" could not be loaded.`); return null })
      // slides that shared a file keep sharing it
      if (bg) bg.blob = x.background.blob
    }
    slides.push(parkedSlide(doc, bg, { id: x.id, role: x.role, output: x.output ?? '', transIn: x.transIn, transOut: x.transOut }))
  }
  const tfiles: Record<string, TFile> = {}
  for (const f of d.tfiles) tfiles[f.id] = makeTFile(f.id, f.name, f.blob)
  return { name: d.name, slides, slideId: d.slideId, transitions: d.transitions, defaultTransition: d.defaultTransition, tfiles, outputs: d.outputs ?? [], onAir: Array.isArray(d.onAir) ? d.onAir : d.onAir ? [d.onAir] : [] }
}

/* ---------- adding / removing ---------- */

/** the link a new slide goes to: an existing one ('' = main), or NEW_LINK for a new link of its own */
export const NEW_LINK = '+new'
/** the link for a slide being added now (a new link is made here, once the slide is sure to exist) */
export const linkFor = (target: string) => (target === NEW_LINK ? useStore.getState().addOutput() : target)

async function blankBackground(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return loadBackground(await canvasToBlob(c, 'image/png'), `transparent-${w}x${h}.png`)
}

const nextName = (prefix: string) => {
  const names = new Set(currentSlides(useStore.getState()).map(x => x.doc.name))
  let n = 1
  while (names.has(`${prefix} ${n}`)) n++
  return `${prefix} ${n}`
}

/** A new empty slide: a transparent canvas, the size of the current one unless `size` is given. */
export async function addBlankSlide(role: ParkedSlide['role'] = 'slide', size?: { w: number; h: number }, link = '') {
  const s = useStore.getState()
  try {
    const bg = await blankBackground(Math.round(size?.w ?? s.doc.width), Math.round(size?.h ?? s.doc.height))
    const name = nextName(role === 'transition' ? 'Transition' : 'Slide')
    const slide = parkedSlide({ ...normalizeDoc({}), name, width: bg.width, height: bg.height }, bg, { role, output: role === 'slide' ? linkFor(link) : '' })
    useStore.getState().addSlide(slide)
    return slide
  } catch {
    toast('Could not create the slide.')
    return null
  }
}

/** Copy a slide with its layers and overlay (on the same live link, unless `link` picks another). */
export async function duplicateSlide(id: string, link?: string) {
  const src = currentSlides(useStore.getState()).find(x => x.id === id)
  if (!src) return
  try {
    const bg = src.bg ? await loadBackground(src.bg.blob, src.bg.name) : null
    // same file as the original (its own decoder / video element): saved and uploaded once
    if (bg && src.bg) bg.blob = src.bg.blob
    const doc = { ...JSON.parse(JSON.stringify(src.doc)), name: `${src.doc.name} copy` }
    const output = src.role === 'slide' ? (link == null ? src.output : linkFor(link)) : ''
    useStore.getState().addSlide(parkedSlide(doc, bg, { role: src.role, output, transIn: src.transIn, transOut: src.transOut }))
    toast('Slide duplicated.')
  } catch {
    toast('Could not copy the slide.')
  }
}

export function deleteSlide(id: string) {
  const s = useStore.getState()
  const slides = currentSlides(s)
  const x = slides.find(y => y.id === id)
  if (!x) return
  if (x.role === 'slide' && slides.filter(y => y.role === 'slide').length <= 1) return toast('A project keeps at least one slide.')
  if (!confirm(`Delete "${x.doc.name}"? This can't be undone.`)) return
  s.removeSlide(id)
  toast('Slide deleted.')
}

/** A transition designed in the editor: a new transition slide plus a preset that plays it. */
export async function addDesignedTransition() {
  const slide = await addBlankSlide('transition')
  if (!slide) return
  const s = useStore.getState()
  const preset = newPreset('scene', { name: slide.doc.name, slide: slide.id, duration: 1.5, point: 0.75 })
  s.setTransitions([...s.transitions, preset])
  s.setTransitionsOpen(false)
  toast('Design the transition here: give elements entrance animations that cover the screen, then leave. The slides switch at the transition point.')
}

export function addPreset(kind: TransitionKind) {
  const s = useStore.getState()
  const p = newPreset(kind)
  s.setTransitions([...s.transitions, p])
  return p
}

/** Upload a stinger video, wipe picture or sound into the deck's file library; returns its id. */
export async function pickTFile(accept: string, types: string[]): Promise<string | null> {
  const f = await pickFile(accept)
  if (!f) return null
  const type = tfileType(f, f.name)
  if (!types.some(t => type === t || type.startsWith(t))) { toast('That file type is not supported here.'); return null }
  let blob: Blob
  try { blob = new Blob([await f.arrayBuffer()], { type }) } catch { toast('That file could not be read.'); return null }
  let name = f.name
  // stinger videos and wipe pictures: offer to resize / compress (stingers keep transparency and sound)
  if (type.startsWith('video/') || type.startsWith('image/')) {
    const { offerReduce } = await import('./actions')
    let known: import('./reduce').Probe | undefined
    if (type.startsWith('video/')) {
      // a video the browser (and so OBS) can't show, e.g. an Apple ProRes .mov: offer to convert it
      const { probeMedia } = await import('./reduce')
      const { stingerMeta, UNPLAYABLE } = await import('./stinger')
      const playable = await probeMedia(blob, name)
      const meta = await stingerMeta(blob)
      if (!meta || !meta.width) { toast(UNPLAYABLE); return null }
      if (!playable || !meta.decodable) {
        if (typeof WebAssembly === 'undefined' && !meta.decodable) { toast(UNPLAYABLE); return null }
        known = {
          kind: 'video', type, size: blob.size, width: meta.width, height: meta.height, frames: 1, duration: meta.duration,
          alpha: meta.alpha, audio: meta.audio, convert: true, ffmpeg: !meta.decodable, codec: meta.codec,
        }
      }
    }
    const picked = await offerReduce(blob, name, type.startsWith('video/') ? 'stinger' : 'media', known)
    if (!picked) return null
    blob = picked.blob
    name = picked.name
  }
  // checked after reducing: a big file can come in once it is made smaller
  if (blob.size > 50 * 1024 * 1024) { toast('Files over 50 MB can\'t go live. Resize or compress it, or use a shorter file.'); return null }
  const file = makeTFile(uid('F'), name, blob)
  useStore.getState().addTFile(file)
  return file.id
}

/* ---------- on air ---------- */

/**
 * Put a slide on air. `transition` overrides the slides' own transitions for this take only; by
 * default the one picked next to Take, which then goes back to "slide's own" so it never sticks to
 * later takes of other slides.
 */
export function take(slideId: string, transition: string | null = useStore.getState().takeTransition) {
  const s = useStore.getState()
  const slide = currentSlides(s).find(x => x.id === slideId)
  if (!slide || slide.role !== 'slide') return
  s.setOnAir(slideId)
  if (s.takeTransition) s.setTakeTransition(null)
  void takeLive(slideId, transition)
}

/** The slide on air on `slide`'s live link, if any. */
export function onAirBeside<T extends Pick<ParkedSlide, 'id' | 'output'>>(slides: T[], slide: Pick<ParkedSlide, 'output'>): T | undefined {
  const { onAir, outputs } = useStore.getState()
  const link = outputOf(outputs, slide)
  return slides.find(x => onAir.includes(x.id) && outputOf(outputs, x) === link)
}

/** The transition a take of `toId` would use right now (from whatever is on air on its link), and why. */
export function nextTransition(toId: string, picked = useStore.getState().takeTransition) {
  const s = useStore.getState()
  const slides = currentSlides(s)
  const to = slides.find(x => x.id === toId)
  const on = to && onAirBeside(slides, to)
  const from = on && on.id !== toId ? on : undefined
  const preset = resolveTransition(s.transitions, picked, to?.transIn, s.defaultTransition, from?.transOut)
  return { preset, source: transitionSource(s.transitions, picked, to?.transIn, from?.transOut), from }
}

/* ---------- thumbnails ---------- */

/** Draw a small preview of a slide (finished state, first frame of animated overlays). */
export async function drawThumb(canvas: HTMLCanvasElement, slide: Pick<ParkedSlide, 'doc' | 'bg'>) {
  const { doc, bg } = slide
  const k = canvas.width / doc.width
  canvas.height = Math.max(1, Math.round(doc.height * k))
  await ensureFonts(doc.layers)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  // animated GIF / WebP: a reader of its own for the first frame, closed again right after drawing
  const reader = bg?.kind === 'anim' ? createFrameReader(bg) : null
  try {
    const src = !bg ? null : bg.kind === 'image' ? bg.img : bg.kind === 'video' ? (bg.video.readyState >= 2 ? bg.video : null) : await reader!.get(0).catch(() => null)
    ctx.setTransform(k, 0, 0, k, 0, 0)
    drawScene(ctx, doc, src, useStore.getState().assets, { instantMarks: true })
  } finally {
    reader?.dispose()
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}
