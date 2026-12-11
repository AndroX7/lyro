import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { CustomFont, Doc } from '../types'
import { normalizeSnow } from './snow'
import { layerAssetId, normalizeGroupFx, normalizeKey, normalizeLayer, tidyGroups } from './layers'

/**
 * .lyro project file = zip containing:
 *   project.json      manifest + layout
 *   background.<ext>  the overlay image (optional)
 *   fonts/<file>      custom fonts used by the project
 *   assets/<id>.<ext> images used by image layers (v2+) and frames (v3+)
 */

export const PROJECT_VERSION = 3
export const PROJECT_EXT = '.lyro'
const MAX_SIDE = 16384

export class ProjectError extends Error {}

interface Manifest {
  app: 'lyro'
  version: number
  doc: Doc
  background: { file: string; name: string; type: string } | null
  fonts: { family: string; file: string; fileName: string }[]
  assets?: { id: string; file: string; name: string; type: string }[]
}

export interface StoredAsset { id: string; name: string; blob: Blob }

export interface LoadedProject {
  doc: Doc
  background: { blob: Blob; name: string } | null
  fonts: CustomFont[]
  assets: StoredAsset[]
  /** true when the file only held a layout (legacy JSON template) */
  layoutOnly: boolean
}

const extFor = (type: string) =>
  ({ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' } as Record<string, string>)[type] ?? 'png'

export async function packProject(doc: Doc, background: { blob: Blob; name: string } | null, fonts: CustomFont[], assets: StoredAsset[]): Promise<Blob> {
  const used = new Set(doc.layers.map(l => (l.kind === 'text' ? l.font : l.kind === 'bracket' ? l.style.font : '')))
  const keptFonts = fonts.filter(f => used.has(f.family))
  const usedAssets = new Set(doc.layers.map(layerAssetId))
  const keptAssets = assets.filter(a => usedAssets.has(a.id))
  const files: Zippable = {}
  const manifest: Manifest = {
    app: 'lyro',
    version: PROJECT_VERSION,
    doc,
    background: background ? { file: `background.${extFor(background.blob.type)}`, name: background.name, type: background.blob.type || 'image/png' } : null,
    fonts: keptFonts.map((f, i) => ({ family: f.family, fileName: f.fileName, file: `fonts/${i}-${f.fileName.replace(/[^\w.-]/g, '_')}` })),
    assets: keptAssets.map(a => ({ id: a.id, name: a.name, type: a.blob.type || 'image/png', file: `assets/${a.id.replace(/[^\w-]/g, '_')}.${extFor(a.blob.type)}` })),
  }
  files['project.json'] = strToU8(JSON.stringify(manifest, null, 2))
  if (background && manifest.background) {
    files[manifest.background.file] = [new Uint8Array(await background.blob.arrayBuffer()), { level: 0 }]
  }
  keptFonts.forEach((f, i) => { files[manifest.fonts[i].file] = new Uint8Array(f.data) })
  for (const [i, a] of keptAssets.entries()) files[manifest.assets![i].file] = [new Uint8Array(await a.blob.arrayBuffer()), { level: 0 }]
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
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
  return tidyGroups({
    name: typeof r.name === 'string' && r.name.trim() ? r.name : 'Untitled overlay',
    width: side(r.width),
    height: r.height == null ? 1080 : side(r.height),
    layers,
    groups,
    bgKey: normalizeKey(r.bgKey),
    groupFx,
    snow: normalizeSnow(r.snow),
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
    return { doc: tidyGroups({ ...doc, layers: doc.layers.filter(l => l.kind === 'text') }), background: null, fonts: [], assets: [], layoutOnly: true }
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

  const doc = normalizeDoc(manifest.doc)
  let background: LoadedProject['background'] = null
  if (manifest.background && entries[manifest.background.file]) {
    const data = entries[manifest.background.file]
    background = { blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: manifest.background.type || 'image/png' }), name: manifest.background.name || 'background' }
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
  return { doc, background, fonts, assets, layoutOnly: false }
}
