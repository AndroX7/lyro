import { useStore } from '../store'
import type { AdBreak, AdContent, Doc, FrameLayer, ImageLayer, Layer, ShapeLayer, TextLayer } from '../types'
import { adBreakOf } from './ads'
import { inGroup } from './groups'
import { newImageLayer, uid } from './layers'
import { MEDIA_ACCEPT, loadAsset } from './media'
import { pickFile } from './files'

/**
 * Several ads in one ad break: the blocks (and their backgrounds) are shared; each ad has its own texts
 * and pictures. The ad on show keeps its content in the layers (so it is edited like any layer, on the
 * canvas or in the Replace tab); the others keep theirs in `variants`. Switching writes one ad's
 * content into the layers in one step (one undo step, one live publish), so drawing costs nothing extra
 * and no layer moves.
 */

const toast = (m: string) => useStore.getState().showToast(m)
export const MAX_ADS = 20

/** The ad blocks' fields, in reading order (top-left to bottom-right): texts, pictures and block backgrounds. */
export interface AdFields { texts: TextLayer[]; pics: FrameLayer[]; blocks: ShapeLayer[] }
export function adFields(doc: Doc, ads: AdBreak): AdFields {
  // bottom-most first: the order they were laid out in
  const mine = doc.layers.filter(l => inGroup(doc, l, ads.group) && !(l.kind === 'image' && l.ad)).reverse()
  return {
    texts: mine.filter((l): l is TextLayer => l.kind === 'text'),
    pics: mine.filter((l): l is FrameLayer => l.kind === 'frame'),
    blocks: mine.filter((l): l is ShapeLayer => l.kind === 'shape' && !!l.block),
  }
}

/** The content in the layers now (the ad on show). */
export function snapshot(doc: Doc, ads: AdBreak, base?: Pick<AdContent, 'id' | 'name'>): AdContent {
  const f = adFields(doc, ads)
  return {
    id: base?.id ?? uid('D'), name: base?.name ?? 'Ad 1',
    texts: Object.fromEntries(f.texts.map(l => [l.id, l.text])),
    pics: Object.fromEntries(f.pics.map(l => [l.id, l.assetId])),
  }
}

/** The layers with an ad's content written into them (fields it has nothing for keep theirs). */
function withContent(layers: Layer[], c: AdContent): Layer[] {
  return layers.map(l => {
    if (l.kind === 'text' && c.texts[l.id] != null && c.texts[l.id] !== l.text) return { ...l, text: c.texts[l.id] }
    if (l.kind === 'frame' && c.pics[l.id] != null && c.pics[l.id] !== l.assetId) return { ...l, assetId: c.pics[l.id] }
    return l
  })
}

/** The ads, with the one on show brought up to date from the layers (an older break: its one ad). */
export function adsOf(doc: Doc, ads: AdBreak): { list: AdContent[]; current: number } {
  const list = ads.variants?.length ? ads.variants : [{ id: 'ad0', name: 'Ad 1', texts: {}, pics: {} }]
  const current = Math.min(list.length - 1, Math.max(0, ads.current ?? 0))
  return { list: list.map((v, i) => (i === current ? snapshot(doc, ads, v) : v)), current }
}

/** A doc whose layers show ad `i` (for the preview; nothing is stored). */
export function docShowing(doc: Doc, i: number): Doc {
  const ads = adBreakOf(doc)
  if (!ads) return doc
  const { list } = adsOf(doc, ads)
  const at = list[i] ? i : 0
  return { ...doc, layers: withContent(doc.layers, list[at]), ads: { ...ads, on: true, variants: list, current: at } }
}

const put = (doc: Doc, ads: AdBreak, list: AdContent[], current: number, layers = doc.layers, commit = true) => {
  useStore.setState({ doc: { ...doc, layers, ads: { ...ads, variants: list, current } } })
  if (commit) useStore.getState().commit()
}

const state = () => {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  return ads ? { doc: s.doc, ads, ...adsOf(s.doc, ads) } : null
}

/** Show ad `i`: its texts and pictures go into the blocks (live too). */
export function switchAd(i: number) {
  const st = state()
  if (!st || !st.list[i] || i === st.current) return
  put(st.doc, st.ads, st.list, i, withContent(st.doc.layers, st.list[i]))
}

/** A text of ad `i` (typing: commit when done). */
export function setAdText(i: number, layerId: string, text: string, commit = false) {
  const st = state()
  if (!st || !st.list[i]) return
  if (i === st.current) {
    useStore.getState().setLayer(layerId, { text })
    if (commit) useStore.getState().commit()
    return
  }
  const list = st.list.map((v, j) => (j === i ? { ...v, texts: { ...v.texts, [layerId]: text } } : v))
  put(st.doc, st.ads, list, st.current, st.doc.layers, commit)
}

/** A picture of ad `i` ('' to clear it). */
export function setAdPic(i: number, layerId: string, assetId: string) {
  const st = state()
  if (!st || !st.list[i]) return
  if (i === st.current) {
    useStore.getState().setLayer(layerId, { assetId })
    useStore.getState().commit()
    return
  }
  const list = st.list.map((v, j) => (j === i ? { ...v, pics: { ...v.pics, [layerId]: assetId } } : v))
  put(st.doc, st.ads, list, st.current)
}

export async function pickAdPic(i: number, layerId: string) {
  const f = await pickFile('image/png,image/jpeg,image/webp,image/gif,image/avif,.png,.jpg,.jpeg,.webp,.gif,.avif')
  if (!f) return
  try {
    const asset = await loadAsset(f, f.name, uid('A'))
    useStore.getState().addAsset(asset)
    setAdPic(i, layerId, asset.id)
  } catch (e) {
    toast(e instanceof Error ? e.message : 'That picture could not be read.')
  }
}

/** A new ad, a copy of ad `from` (its texts and pictures), at the end; returns its index. */
export function addAd(from: number): number {
  const st = state()
  if (!st) return -1
  if (st.list.length >= MAX_ADS) { toast(`Up to ${MAX_ADS} ads.`); return -1 }
  const src = st.list[from] ?? st.list[st.current]
  const n = st.list.length + 1
  let name = `Ad ${n}`
  for (let k = n; st.list.some(v => v.name === name); k++) name = `Ad ${k + 1}`
  const id = uid('D')
  const list = [...st.list, { ...src, id, name, texts: { ...src.texts }, pics: { ...src.pics } }]
  // its own pictures / videos too, in the same places
  const copies = mediaOf(st.doc, src.id).map(l => ({ ...l, id: uid(), ad: id }))
  put(st.doc, st.ads, list, st.current, copies.length ? withMedia(st.doc, st.ads, copies) : st.doc.layers)
  return list.length - 1
}

export function renameAd(i: number, name: string, commit = false) {
  const st = state()
  if (!st || !st.list[i]) return
  put(st.doc, st.ads, st.list.map((v, j) => (j === i ? { ...v, name: name.slice(0, 60) } : v)), st.current, st.doc.layers, commit)
}

/** Remove ad `i` (one always stays); removing the one on show puts its neighbour on. */
export function removeAd(i: number) {
  const st = state()
  if (!st || !st.list[i] || st.list.length <= 1) return
  const list = st.list.filter((_, j) => j !== i)
  // its own pictures / videos go with it
  const gone = st.list[i].id
  const layers = st.doc.layers.filter(l => !(l.kind === 'image' && l.ad === gone))
  if (i === st.current) {
    const next = Math.min(i, list.length - 1)
    put(st.doc, st.ads, list, next, withContent(layers, list[next]))
  } else put(st.doc, st.ads, list, st.current > i ? st.current - 1 : st.current, layers)
  if (useStore.getState().sel.some(id => !layers.some(l => l.id === id))) useStore.setState({ sel: [] })
}

/** Move ad `i` one place up / down in the list. */
export function moveAd(i: number, d: -1 | 1) {
  const st = state()
  const j = i + d
  if (!st || !st.list[i] || !st.list[j]) return
  const list = [...st.list]
  ;[list[i], list[j]] = [list[j], list[i]]
  const cur = st.current === i ? j : st.current === j ? i : st.current
  put(st.doc, st.ads, list, cur)
}

/** Give a new ad break `count` ads, all starting from the blocks' placeholder content. */
export function withAds(doc: Doc, count: number): Doc {
  const ads = adBreakOf(doc)
  if (!ads) return doc
  const first = snapshot(doc, ads, { id: uid('D'), name: 'Ad 1' })
  const list = Array.from({ length: Math.max(1, Math.min(MAX_ADS, count)) }, (_, i) => (i ? { ...first, id: uid('D'), name: `Ad ${i + 1}` } : first))
  return { ...doc, ads: { ...ads, variants: list, current: 0 } }
}

/* ---------- an ad's own pictures / videos, placed anywhere ---------- */

/** Ad `adId`'s own pictures / videos, top-most first. They are image layers in the ad break's group (drawn over its blocks) shown only while that ad is on. */
export const mediaOf = (doc: Doc, adId: string): ImageLayer[] =>
  doc.layers.filter((l): l is ImageLayer => l.kind === 'image' && l.ad === adId)

/** The layers with `add` put on top of the ad break's group (so the group stays in one piece). */
function withMedia(doc: Doc, ads: AdBreak, add: ImageLayer[]): Layer[] {
  const top = doc.layers.findIndex(l => inGroup(doc, l, ads.group))
  const at = top < 0 ? 0 : top
  return [...doc.layers.slice(0, at), ...add.map(l => ({ ...l, group: ads.group })), ...doc.layers.slice(at)]
}

/** Add a picture, GIF or video to ad `i`, anywhere (it starts over the ad break's left column); returns its layer id. */
export async function addAdMedia(i: number): Promise<string | null> {
  const f = await pickFile(MEDIA_ACCEPT)
  // a big / 4K / 50 fps file gets the reduce dialog first, like any imported element
  const picked = f && await (await import('./actions')).offerReduce(f, f.name)
  if (!picked) return null
  let asset
  try { asset = await loadAsset(picked.blob, picked.name, uid('A')) } catch (e) { toast(e instanceof Error ? e.message : 'That file could not be read.'); return null }
  const st = state()
  if (!st || !st.list[i]) return null
  useStore.getState().addAsset(asset)
  const { width: W, height: H } = st.doc
  const { naturalWidth: nw, naturalHeight: nh } = asset.img
  // a third of the canvas at most, in the middle of the left column to begin with
  const k = Math.min(1, (W / 3) / nw, (H / 3) / nh)
  const w = Math.max(1, Math.round(nw * k)), h = Math.max(1, Math.round(nh * k))
  const colW = W * (1 - st.ads.scale)
  const l = newImageLayer({ name: asset.name.replace(/\.[^.]+$/, '') || 'Media', assetId: asset.id, w, h, ad: st.list[i].id }, st.doc.layers.length)
  l.x = Math.round(Math.max(0, colW / 2 - w / 2)); l.y = Math.round(H / 2 - h / 2)
  // the list is written too, so an older break gets its ids
  put(st.doc, st.ads, st.list, st.current, withMedia(st.doc, st.ads, [l]))
  return l.id
}

/** Remove one of an ad's pictures / videos. */
export function removeAdMedia(id: string) {
  useStore.getState().removeLayers([id])
}
