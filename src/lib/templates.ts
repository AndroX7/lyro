import { create } from 'zustand'
import { useStore } from '../store'
import type { CustomFont, Layer } from '../types'
import { makeAsset } from './actions'
import { canvasToBlob } from './files'
import { ensureFonts, registerCustomFont } from './fonts'
import { boundsOf, layerX, layerY } from './geometry'
import { cloneLayer, layerAssetId, scaleLayer, uid } from './layers'
import { deleteRecord, getAllWithPrefix, getRecord, putRecord } from './persist'
import type { StoredAsset } from './projectFile'
import { drawScene } from './render'

/**
 * Templates: a set of layers (text, images, frames) saved with the images and fonts they use,
 * so they can be dropped into any project later. Stored on this device (IndexedDB).
 */

const PREFIX = 'tpl:'
const THUMB = 320

interface TemplateRecord {
  id: string
  name: string
  createdAt: number
  /** size of the saved layers' bounding box */
  w: number
  h: number
  /** positions are relative to the bounding box */
  layers: Layer[]
  assets: StoredAsset[]
  fonts: CustomFont[]
  thumb: Blob
}

export interface TemplateItem {
  id: string
  name: string
  createdAt: number
  w: number
  h: number
  count: number
  thumbUrl: string
}

export const useTemplates = create<{ items: TemplateItem[]; loaded: boolean }>(() => ({ items: [], loaded: false }))

const toast = (m: string) => useStore.getState().showToast(m)

const toItem = (r: TemplateRecord): TemplateItem => ({
  id: r.id, name: r.name, createdAt: r.createdAt, w: r.w, h: r.h, count: r.layers.length, thumbUrl: URL.createObjectURL(r.thumb),
})

export async function loadTemplates() {
  if (useTemplates.getState().loaded) return
  try {
    const all = await getAllWithPrefix<TemplateRecord>(PREFIX)
    useTemplates.setState({ items: all.sort((a, b) => b.createdAt - a.createdAt).map(toItem), loaded: true })
  } catch {
    useTemplates.setState({ loaded: true })
    toast('Could not load your templates.')
  }
}

async function renderThumb(layers: Layer[], x: number, y: number, w: number, h: number): Promise<Blob> {
  const { doc, assets } = useStore.getState()
  const k = Math.min(1, THUMB / Math.max(w, h, 1))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k))
  c.height = Math.max(1, Math.round(h * k))
  const ctx = c.getContext('2d')!
  await ensureFonts(layers)
  ctx.scale(k, k)
  ctx.translate(-x, -y)
  drawScene(ctx, { ...doc, layers }, null, assets, { placeholders: true })
  return canvasToBlob(c, 'image/png')
}

/** Save the given layers as a template. Returns its name. */
export async function saveTemplate(ids: string[], name?: string) {
  const { doc, assets, fonts } = useStore.getState()
  const picked = doc.layers.filter(l => ids.includes(l.id) && l.visible)
  if (!picked.length) return toast('Select the visible layers you want in the template.')
  const { width: W, height: H } = doc
  const b = boundsOf(picked, W, H)
  const usedAssets = new Set(picked.map(layerAssetId))
  const families = new Set(picked.map(l => (l.kind === 'text' ? l.font : '')))
  // a whole group keeps its name
  const group = picked[0].group
  const wholeGroup = !!group && picked.length > 1 && picked.every(l => l.group === group) && doc.layers.filter(l => l.group === group).length === picked.length
  const n = useTemplates.getState().items.length + 1
  const rec: TemplateRecord = {
    id: uid('T'),
    name: name?.trim() || (wholeGroup ? doc.groups[group] : '') || `Template ${n}`,
    createdAt: Date.now(),
    w: b.w, h: b.h,
    layers: picked.map(l => ({ ...l, x: layerX(l, W) - b.x, y: layerY(l, H) - b.y, group: null, locked: false })),
    assets: Object.values(assets).filter(a => usedAssets.has(a.id)).map(({ id, name, blob }) => ({ id, name, blob })),
    fonts: fonts.filter(f => families.has(f.family)),
    thumb: await renderThumb(picked, b.x, b.y, b.w, b.h),
  }
  try {
    await putRecord(PREFIX + rec.id, rec)
  } catch {
    return toast('Could not save the template (storage full or blocked).')
  }
  useTemplates.setState(s => ({ items: [toItem(rec), ...s.items] }))
  toast(`Saved template "${rec.name}". Find it in the Templates tab.`)
}

/** Drop a template into the project, centred (and shrunk if it does not fit). */
export async function insertTemplate(id: string) {
  const s = useStore.getState()
  if (!s.bg) return toast('Import an overlay first, then add templates on top.')
  const rec = await getRecord<TemplateRecord>(PREFIX + id).catch(() => undefined)
  if (!rec) return toast('This template could not be loaded.')

  const newFonts = rec.fonts.filter(f => !s.fonts.some(x => x.family === f.family))
  for (const f of newFonts) await registerCustomFont(f).catch(() => toast(`Font "${f.family}" in this template could not be loaded.`))
  if (newFonts.length) s.setFonts([...s.fonts, ...newFonts])
  for (const a of rec.assets) {
    if (useStore.getState().assets[a.id]) continue
    try { useStore.getState().addAsset(await makeAsset(a.blob, a.name, a.id)) } catch { toast(`Image "${a.name}" in this template could not be loaded.`) }
  }

  const { width: W, height: H } = s.doc
  const k = Math.min(1, (W * 0.9) / rec.w, (H * 0.9) / rec.h)
  const ox = Math.round((W - rec.w * k) / 2), oy = Math.round((H - rec.h * k) / 2)
  const group = rec.layers.length > 1 ? uid('G') : null
  const layers = rec.layers.map(l => {
    const placed = scaleLayer(l, k, l.x ?? 0, l.y ?? 0, 0, 0)
    return cloneLayer(placed, { x: (placed.x ?? 0) + ox, y: (placed.y ?? 0) + oy, group })
  })
  useStore.getState().insertLayers(layers, group ? { [group]: rec.name } : {})
  toast(`Added "${rec.name}".${k < 1 ? ' It was scaled down to fit.' : ''} Drop images on its frames to fill them.`)
}

export async function renameTemplate(id: string, name: string) {
  const rec = await getRecord<TemplateRecord>(PREFIX + id).catch(() => undefined)
  if (!rec || !name.trim() || rec.name === name.trim()) return
  rec.name = name.trim()
  await putRecord(PREFIX + id, rec).catch(() => toast('Could not rename the template.'))
  useTemplates.setState(s => ({ items: s.items.map(t => (t.id === id ? { ...t, name: rec.name } : t)) }))
}

export async function deleteTemplate(id: string) {
  try { await deleteRecord(PREFIX + id) } catch { return toast('Could not delete the template.') }
  useTemplates.setState(s => {
    const gone = s.items.find(t => t.id === id)
    if (gone) URL.revokeObjectURL(gone.thumbUrl)
    return { items: s.items.filter(t => t.id !== id) }
  })
}
