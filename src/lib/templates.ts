import { create } from 'zustand'
import { ensureFxAssets } from './gl3d'
import { selectedGroup, useStore } from '../store'
import type { CustomFont, GroupFx, Layer } from '../types'
import { makeAsset, replayGroup } from './actions'
import { canvasToBlob } from './files'
import { ensureFonts, registerCustomFont } from './fonts'
import { boundsOf, layerX, layerY } from './geometry'
import { chainOf, memberIds, parentOf } from './groups'
import { cloneLayer, isBgLayer, layerAssetIds, layerFonts, normalizeGroupFx, normalizeLayer, scaleLayer, uid } from './layers'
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
  /** where the bounding box sat on the canvas it was saved from (absent in older templates) */
  x?: number
  y?: number
  canvasW?: number
  canvasH?: number
  /** the template's own animation / loop */
  fx?: GroupFx
  /** groups inside the template (absent in older ones): names, nesting (absent = right in the template) and animations; layers name theirs in `group` */
  inner?: { groups: Record<string, string>; parents: Record<string, string>; fx: Record<string, GroupFx> }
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
  /** saved position, if known */
  x?: number
  y?: number
}

export const useTemplates = create<{ items: TemplateItem[]; loaded: boolean }>(() => ({ items: [], loaded: false }))

const toast = (m: string) => useStore.getState().showToast(m)

const toItem = (r: TemplateRecord): TemplateItem => ({
  id: r.id, name: r.name, createdAt: r.createdAt, w: r.w, h: r.h, count: r.layers.length, thumbUrl: URL.createObjectURL(r.thumb), x: r.x, y: r.y,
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
  await ensureFxAssets()
  ctx.scale(k, k)
  ctx.translate(-x, -y)
  drawScene(ctx, { ...doc, layers, snow: null }, null, assets, { placeholders: true, instantMarks: true })
  return canvasToBlob(c, 'image/png')
}

/** Save the given layers as a template. Returns its name. */
export async function saveTemplate(ids: string[], name?: string) {
  const { doc, assets, fonts } = useStore.getState()
  // the overlay's layer stays with its slide: it has no file of its own to save
  const picked = doc.layers.filter(l => ids.includes(l.id) && l.visible && !isBgLayer(l))
  if (!picked.length) return toast('Select the visible layers you want in the template (the background is not saved in templates).')
  const { width: W, height: H } = doc
  const b = boundsOf(picked, W, H)
  const usedAssets = new Set(picked.flatMap(layerAssetIds))
  const families = new Set(picked.flatMap(layerFonts))
  // a whole group keeps its name
  const group = selectedGroup({ doc, sel: picked.map(l => l.id), inspectGroup: useStore.getState().inspectGroup })
  const wholeGroup = !!group && picked.length > 1
  // the groups inside it, whole, keep their nesting
  const ids2 = new Set(picked.map(l => l.id))
  const inner = new Set(Object.keys(doc.groups).filter(g => g !== group && memberIds(doc, g).every(id => ids2.has(id))))
  const innerOf = (g: string | null) => chainOf(doc, g).find(x => inner.has(x)) ?? null
  const tree = inner.size ? {
    groups: Object.fromEntries([...inner].map(g => [g, doc.groups[g]])),
    parents: Object.fromEntries([...inner].flatMap(g => { const p = innerOf(parentOf(doc, g)); return p ? [[g, p]] : [] })),
    fx: Object.fromEntries([...inner].flatMap(g => (doc.groupFx[g] ? [[g, doc.groupFx[g]]] : []))),
  } : undefined
  const n = useTemplates.getState().items.length + 1
  const rec: TemplateRecord = {
    id: uid('T'),
    name: name?.trim() || (wholeGroup ? doc.groups[group] : '') || `Template ${n}`,
    createdAt: Date.now(),
    w: b.w, h: b.h,
    x: b.x, y: b.y, canvasW: W, canvasH: H,
    fx: wholeGroup ? doc.groupFx[group] : undefined,
    inner: tree,
    layers: picked.map(l => ({ ...l, x: layerX(l, W) - b.x, y: layerY(l, H) - b.y, group: innerOf(l.group), locked: false })),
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
  // on the canvas too, the saved layers become one unit named after the template, and play together once
  const unit = wholeGroup ? group! : useStore.getState().groupLayers(picked.map(l => l.id), rec.name)
  if (unit) replayGroup(unit)
  toast(`Saved template "${rec.name}". Find it in the Templates tab.`)
}

/**
 * Drop a template into the project at the position it was saved from (scaled to this canvas if its
 * size differs; older templates are centred), shrunk only if it does not fit, as one group.
 */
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
  const saved = rec.x != null && rec.y != null
  const k = Math.min(1, (saved ? W : W * 0.9) / rec.w, (saved ? H : H * 0.9) / rec.h)
  const w = rec.w * k, h = rec.h * k
  let ox = (W - w) / 2, oy = (H - h) / 2
  if (saved) {
    ox = rec.x! * (rec.canvasW ? W / rec.canvasW : 1)
    oy = rec.y! * (rec.canvasH ? H / rec.canvasH : 1)
  }
  // keep it on the canvas
  ox = Math.round(Math.min(Math.max(0, ox), W - w))
  oy = Math.round(Math.min(Math.max(0, oy), H - h))
  const group = uid('G')
  const ids = new Map(Object.keys(rec.inner?.groups ?? {}).map(g => [g, uid('G')]))
  // saved by older versions: fill in fields added since (text effects…) the same way projects are loaded
  // a template always comes in fresh: an eliminated mark saved with it is dropped
  // a generator inserted twice must not share its counter: fresh link ids per insert
  const links = new Map<string, string>()
  // (the same for a split bracket's halves: they stay in sync with each other, not with the ones already there)
  const splits = new Map<string, string>()
  const layers = rec.layers.map((raw, i) => { const { dead: _dead, ...l } = normalizeLayer(raw, i); return (l.link ? { ...l, link: links.get(l.link) ?? links.set(l.link, uid('K')).get(l.link) } : l) as Layer })
    .map(l => (l.kind === 'bracket' && l.split ? { ...l, split: splits.get(l.split) ?? splits.set(l.split, uid('S')).get(l.split)! } : l)).map(l => {
    const placed = scaleLayer(l, k, l.x ?? 0, l.y ?? 0, 0, 0)
    return cloneLayer(placed, { x: (placed.x ?? 0) + ox, y: (placed.y ?? 0) + oy, group: (l.group && ids.get(l.group)) || group })
  })
  const fx = normalizeGroupFx(rec.fx)
  // its inner groups, with fresh ids, nested as saved
  const groups: Record<string, string> = { [group]: rec.name }, parents: Record<string, string> = {}, fxs: Record<string, GroupFx> = fx ? { [group]: fx } : {}
  for (const [g, n] of ids) {
    groups[n] = typeof rec.inner?.groups[g] === 'string' ? rec.inner.groups[g] : 'Group'
    const p = rec.inner?.parents[g]
    parents[n] = (p && ids.get(p)) || group
    const f = normalizeGroupFx(rec.inner?.fx[g])
    if (f) fxs[n] = f
  }
  useStore.getState().insertLayers(layers, groups, fxs, parents)
  replayGroup(group)
  const where = !saved ? 'in the centre' : rec.canvasW === W && rec.canvasH === H ? `at its saved spot (${ox}, ${oy})` : 'at its saved spot, adjusted to this canvas size'
  toast(`Added "${rec.name}" ${where}.${k < 1 ? ' It was scaled down to fit.' : ''}`)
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
