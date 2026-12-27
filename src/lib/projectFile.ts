import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { AD_DEFAULTS, AD_SCALE } from './ads'
import type { AdBreak, CustomFont, Doc, LiveOutput, SlideRole, TransitionPreset } from '../types'
import { normalizeWeather } from './weather'
import { docAssetIds, layerFonts, normalizeElimFx, normalizeGroupFx, normalizeKey, normalizeLayer, tidyGroups } from './layers'
import { DEFAULT_TRANSITION, normalizePresets, tfileType } from './transitions'

/**
 * .lyro project file = zip containing:
 *   project.json       manifest + layout
 *   background.<ext>   the overlay image (v1–3, one slide)
 *   slides/<n>.<ext>   each slide's overlay image (v4+, slides)
 *   fonts/<file>       custom fonts used by the project
 *   assets/<id>.<ext>  images used by image layers (v2+) and frames (v3+)
 *   tfiles/<id>.<ext>  stinger videos, wipe pictures and sounds used by transitions (v4+)
 */

export const PROJECT_VERSION = 4
export const PROJECT_EXT = '.lyro'
const MAX_SIDE = 16384

export class ProjectError extends Error {}

type FileRef = { file: string; name: string; type: string }

interface Manifest {
  app: 'lyro'
  version: number
  /** v1–3 */
  doc?: Doc
  background?: FileRef | null
  /** v4 */
  /** onAir: one slide id in projects saved before slides could have live links of their own */
  deck?: { name: string; slideId: string; defaultTransition: string; onAir: string[] | string | null; outputs?: LiveOutput[]; transitions: TransitionPreset[] }
  slides?: { id: string; role: SlideRole; output?: string; transIn: string | null; transOut?: string | null; doc: Doc; background: FileRef | null }[]
  tfiles?: (FileRef & { id: string })[]
  fonts: { family: string; file: string; fileName: string }[]
  assets?: { id: string; file: string; name: string; type: string }[]
}

export interface StoredAsset { id: string; name: string; blob: Blob }
export type StoredFile = StoredAsset

export interface StoredSlide {
  id: string
  role: SlideRole
  output: string
  transIn: string | null
  transOut: string | null
  doc: Doc
  background: { blob: Blob; name: string } | null
}

/** A whole deck in storable form (project files, autosave). */
export interface StoredDeck {
  name: string
  slides: StoredSlide[]
  slideId: string
  transitions: TransitionPreset[]
  defaultTransition: string
  outputs: LiveOutput[]
  /** (a single id or null in older saves) */
  onAir: string[] | string | null
  tfiles: StoredFile[]
}

export interface LoadedProject {
  deck: StoredDeck
  fonts: CustomFont[]
  assets: StoredAsset[]
  /** true when the file only held a layout (legacy JSON template) */
  layoutOnly: boolean
}

/** One slide, as older versions stored a project. */
export function singleSlideDeck(doc: Doc, background: StoredSlide['background']): StoredDeck {
  const id = 'S' + crypto.randomUUID().replace(/-/g, '').slice(0, 10)
  return {
    name: doc.name, slides: [{ id, role: 'slide', output: '', transIn: null, transOut: null, doc, background }],
    slideId: id, transitions: normalizePresets(null), defaultTransition: DEFAULT_TRANSITION, outputs: [], onAir: [], tfiles: [],
  }
}

/** Coerce an untrusted stored deck (keeps ids, fixes references). */
export function normalizeDeck(d: StoredDeck): StoredDeck {
  const outputs = (Array.isArray(d.outputs) ? d.outputs : [])
    .filter(o => o && typeof o.id === 'string' && o.id && typeof o.name === 'string')
    .map(o => ({ id: o.id, name: o.name.slice(0, 60) || 'Link' }))
  const slides = d.slides.filter(x => x && typeof x.id === 'string').map(x => ({
    id: x.id, role: (x.role === 'transition' ? 'transition' : 'slide') as SlideRole,
    // a link that is not there (or a designed transition): the main one
    output: x.role !== 'transition' && outputs.some(o => o.id === x.output) ? x.output : '',
    transIn: typeof x.transIn === 'string' ? x.transIn : null, transOut: typeof x.transOut === 'string' ? x.transOut : null,
    doc: normalizeDoc(x.doc), background: x.background,
  }))
  if (!slides.some(x => x.role === 'slide')) slides.unshift(singleSlideDeck(normalizeDoc({}), null).slides[0])
  const transitions = normalizePresets(d.transitions)
  return {
    name: typeof d.name === 'string' && d.name.trim() ? d.name : slides[0].doc.name,
    slides,
    slideId: slides.some(x => x.id === d.slideId) ? d.slideId : slides[0].id,
    transitions,
    defaultTransition: transitions.some(t => t.id === d.defaultTransition) ? d.defaultTransition : transitions[0].id,
    outputs: outputs.filter(o => slides.some(x => x.output === o.id)),
    onAir: (Array.isArray(d.onAir) ? d.onAir : d.onAir ? [d.onAir] : []).filter(id => slides.some(x => x.id === id && x.role === 'slide')),
    tfiles: d.tfiles ?? [],
  }
}

/** asset ids used by any slide */
export const deckAssetIds = (slides: { doc: Doc }[]) => new Set(slides.flatMap(x => docAssetIds(x.doc)))
const deckFontFamilies = (slides: { doc: Doc }[]) => new Set(slides.flatMap(x => x.doc.layers.flatMap(layerFonts)))
/** transition files still referenced by a preset */
export const usedTFiles = (transitions: TransitionPreset[]) => new Set(transitions.flatMap(t => [t.file, t.sound]).filter((x): x is string => !!x))

const extFor = (type: string) =>
  ({ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' } as Record<string, string>)[type] ?? 'png'

export async function packProject(deck: StoredDeck, fonts: CustomFont[], assets: StoredAsset[]): Promise<Blob> {
  const used = deckFontFamilies(deck.slides)
  const keptFonts = fonts.filter(f => used.has(f.family))
  const usedAssets = deckAssetIds(deck.slides)
  const keptAssets = assets.filter(a => usedAssets.has(a.id))
  const keptT = usedTFiles(deck.transitions)
  const tfiles = deck.tfiles.filter(f => keptT.has(f.id))
  const files: Zippable = {}
  const add = async (path: string, blob: Blob) => { files[path] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }] }
  // slides sharing one picture (duplicated slides) store it once
  const bgFiles = new Map<Blob, FileRef>()
  const slides: NonNullable<Manifest['slides']> = []
  for (const [i, x] of deck.slides.entries()) {
    let ref: FileRef | null = null
    if (x.background) {
      ref = bgFiles.get(x.background.blob) ?? null
      if (!ref) {
        const type = x.background.blob.type || 'image/png'
        ref = { file: `slides/${i}.${extFor(type)}`, name: x.background.name, type }
        bgFiles.set(x.background.blob, ref)
        await add(ref.file, x.background.blob)
      }
    }
    slides.push({ id: x.id, role: x.role, output: x.output, transIn: x.transIn, transOut: x.transOut, doc: x.doc, background: ref })
  }
  const manifest: Manifest = {
    app: 'lyro',
    version: PROJECT_VERSION,
    deck: { name: deck.name, slideId: deck.slideId, defaultTransition: deck.defaultTransition, onAir: deck.onAir, outputs: deck.outputs, transitions: deck.transitions },
    slides,
    tfiles: tfiles.map(f => {
      const type = tfileType(f.blob, f.name)
      return { id: f.id, name: f.name, type, file: `tfiles/${f.id.replace(/[^\w-]/g, '_')}.${(f.name.split('.').pop() || 'bin').replace(/[^\w]/g, '')}` }
    }),
    fonts: keptFonts.map((f, i) => ({ family: f.family, fileName: f.fileName, file: `fonts/${i}-${f.fileName.replace(/[^\w.-]/g, '_')}` })),
    assets: keptAssets.map(a => ({ id: a.id, name: a.name, type: a.blob.type || 'image/png', file: `assets/${a.id.replace(/[^\w-]/g, '_')}.${extFor(a.blob.type)}` })),
  }
  files['project.json'] = strToU8(JSON.stringify(manifest, null, 2))
  keptFonts.forEach((f, i) => { files[manifest.fonts[i].file] = new Uint8Array(f.data) })
  for (const [i, a] of keptAssets.entries()) await add(manifest.assets![i].file, a.blob)
  for (const [i, f] of tfiles.entries()) await add(manifest.tfiles![i].file, f.blob)
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}

/** an ad break: its group, on / off, how much the picture shrinks and how fast */
function normalizeAds(raw: unknown): AdBreak | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.group !== 'string' || !r.group) return null
  const num = (v: unknown, d: number, a: number, b: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d)
  const strs = (v: unknown) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([, x]) => typeof x === 'string').map(([k, x]) => [k, (x as string).slice(0, 2000)]))
  const variants = Array.isArray(r.variants) ? r.variants.slice(0, 20).flatMap((v, i) => {
    if (!v || typeof v !== 'object') return []
    const o = v as Record<string, unknown>
    return [{ id: typeof o.id === 'string' && o.id ? o.id : `ad${i}`, name: typeof o.name === 'string' && o.name.trim() ? o.name.slice(0, 60) : `Ad ${i + 1}`, texts: strs(o.texts), pics: strs(o.pics) }]
  }) : []
  return {
    group: r.group, on: r.on === true, scale: num(r.scale, AD_DEFAULTS.scale, AD_SCALE.min, AD_SCALE.max), duration: num(r.duration, AD_DEFAULTS.duration, 0.1, 5),
    ...(variants.length ? { variants, current: Math.round(num(r.current, 0, 0, variants.length - 1)) } : {}),
    ...(r.layout === 'custom' ? { layout: 'custom' as const } : {}),
  }
}

export function normalizeDoc(raw: unknown): Doc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const side = (v: unknown) => (typeof v === 'number' && v >= 1 && v <= MAX_SIDE ? Math.round(v) : 1920)
  const layers = Array.isArray(r.layers) ? r.layers.map((l, i) => normalizeLayer(l, i)) : []
  const groups: Record<string, string> = {}
  if (r.groups && typeof r.groups === 'object') {
    for (const [g, n] of Object.entries(r.groups)) if (typeof n === 'string') groups[g] = n
  }
  const groupFx: Doc['groupFx'] = {}
  if (r.groupFx && typeof r.groupFx === 'object') {
    for (const [g, fx] of Object.entries(r.groupFx)) { const n = normalizeGroupFx(fx); if (n) groupFx[g] = n }
  }
  // nested groups: only strings, and a group never inside itself (chainOf cuts loops)
  const groupParent: Record<string, string> = {}
  if (r.groupParent && typeof r.groupParent === 'object') {
    for (const [g, p] of Object.entries(r.groupParent)) if (typeof p === 'string' && p && p !== g) groupParent[g] = p
  }
  return tidyGroups({
    groupParent,
    name: typeof r.name === 'string' && r.name.trim() ? r.name : 'Untitled overlay',
    width: side(r.width),
    height: r.height == null ? 1080 : side(r.height),
    layers,
    groups,
    bgKey: normalizeKey(r.bgKey),
    groupFx,
    // older projects' snow becomes winter weather
    weather: normalizeWeather(r.weather, r.snow),
    elimFx: normalizeElimFx(r.elimFx),
    ads: normalizeAds(r.ads),
  })
}

export async function unpackProject(file: Blob): Promise<LoadedProject> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b

  if (!isZip) {
    // Legacy layout-only template (JSON) from the prototype.
    let json: unknown
    try { json = JSON.parse(strFromU8(bytes)) } catch { throw new ProjectError('This file is not a Lyro project or template.') }
    const j = json as Record<string, unknown>
    if (!j || typeof j !== 'object' || !Array.isArray(j.layers)) throw new ProjectError('This file is not a Lyro project or template.')
    const doc = normalizeDoc(j)
    // a layout-only template has no image binaries, so drop image layers
    return { deck: singleSlideDeck(tidyGroups({ ...doc, layers: doc.layers.filter(l => l.kind === 'text') }), null), fonts: [], assets: [], layoutOnly: true }
  }

  let entries: Record<string, Uint8Array>
  try { entries = unzipSync(bytes) } catch { throw new ProjectError('The project file is damaged and could not be opened.') }
  const mf = entries['project.json']
  if (!mf) throw new ProjectError('This zip is not a Lyro project (project.json is missing).')
  let manifest: Manifest
  try { manifest = JSON.parse(strFromU8(mf)) } catch { throw new ProjectError('The project file is damaged (project.json is unreadable).') }
  if (manifest.app !== 'lyro') throw new ProjectError('This zip is not a Lyro project.')
  if (typeof manifest.version !== 'number' || manifest.version > PROJECT_VERSION) {
    throw new ProjectError('This project was made with a newer version of Lyro. Please update the app.')
  }

  const blobOf = (ref: FileRef | null | undefined) => {
    const data = ref && entries[ref.file]
    return data ? { blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: ref.type || 'image/png' }), name: ref.name || 'background' } : null
  }
  let deck: StoredDeck
  if (manifest.version >= 4 && Array.isArray(manifest.slides)) {
    // one Blob per stored file, so slides sharing a picture keep sharing it
    const shared = new Map<string, ReturnType<typeof blobOf>>()
    const bgOf = (ref: FileRef | null) => {
      if (!ref) return null
      if (!shared.has(ref.file)) shared.set(ref.file, blobOf(ref))
      return shared.get(ref.file) ?? null
    }
    const d = manifest.deck
    deck = normalizeDeck({
      name: d?.name ?? '', slideId: d?.slideId ?? '', defaultTransition: d?.defaultTransition ?? '', onAir: d?.onAir ?? null, outputs: d?.outputs ?? [], transitions: d?.transitions ?? [],
      slides: manifest.slides.map(x => ({ id: String(x.id), role: x.role, output: typeof x.output === 'string' ? x.output : '', transIn: x.transIn, transOut: x.transOut ?? null, doc: x.doc, background: bgOf(x.background) })),
      tfiles: (manifest.tfiles ?? []).filter(f => entries[f.file]).map(f => ({ id: f.id, name: f.name, blob: new Blob([entries[f.file] as Uint8Array<ArrayBuffer>], { type: f.type }) })),
    })
  } else {
    deck = singleSlideDeck(normalizeDoc(manifest.doc), blobOf(manifest.background))
  }
  const fonts: CustomFont[] = (manifest.fonts ?? [])
    .filter(f => entries[f.file])
    .map(f => {
      const u8 = entries[f.file]
      return { family: f.family, fileName: f.fileName, data: u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer }
    })
  const assets: StoredAsset[] = (manifest.assets ?? [])
    .filter(a => entries[a.file])
    .map(a => ({ id: a.id, name: a.name, blob: new Blob([entries[a.file] as Uint8Array<ArrayBuffer>], { type: a.type || 'image/png' }) }))
  return { deck, fonts, assets, layoutOnly: false }
}
