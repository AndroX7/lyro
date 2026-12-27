import { useStore } from '../store'
import type { AdBreak, AdContent, Doc, FrameLayer, ImageLayer, Layer, ShapeLayer, TextLayer } from '../types'
import { adBreakOf } from './ads'
import { inGroup } from './groups'
import { newImageLayer, newTextLayer, uid } from './layers'
import { groupHasAnimation } from './anim'
import { replayGroupLive } from './liveScene'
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
  const mine = doc.layers.filter(l => inGroup(doc, l, ads.group) && !l.ad).reverse()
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
  if (st.ads.on) replayAds()
}

/**
 * Play the ad break's animations (its texts' / media's entrances) from the start, in the editor and in
 * OBS: when the break comes in, and when another ad goes on during it. Nothing animated: nothing to do.
 */
export function replayAds() {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  if (!ads || !groupHasAnimation(s.doc, ads.group)) return
  s.setGroupReplay(ads.group, true)
  replayGroupLive(ads.group)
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
  // its own texts, pictures and videos too, in the same places
  const copies = itemsOf(st.doc, src.id).map(l => ({ ...l, id: uid(), ad: id }))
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
  // its own texts, pictures and videos go with it
  const gone = st.list[i].id
  const layers = st.doc.layers.filter(l => l.ad !== gone)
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

/* ---------- an ad's own texts, pictures and videos, placed anywhere ---------- */

/**
 * Ad `adId`'s own texts, pictures and videos, top-most first. They are ordinary layers (so they have
 * every setting a text or picture has: font, effects, animation…) in the ad break's group, drawn over
 * its blocks, shown only while that ad is on.
 */
export const itemsOf = (doc: Doc, adId: string): Layer[] => doc.layers.filter(l => l.ad === adId)
export const mediaOf = (doc: Doc, adId: string): ImageLayer[] =>
  doc.layers.filter((l): l is ImageLayer => l.kind === 'image' && l.ad === adId)

/** The layers with `add` put on top of the ad break's group (so the group stays in one piece). */
function withMedia(doc: Doc, ads: AdBreak, add: Layer[]): Layer[] {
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

/** Add a text to ad `i` (it starts in the middle of the left column, on top); returns its layer id. */
export function addAdText(i: number): string | null {
  const st = state()
  if (!st || !st.list[i]) return null
  const { width: W, height: H } = st.doc
  const u = Math.min(W / 1920, H / 1080)
  const colW = W * (1 - st.ads.scale)
  const n = itemsOf(st.doc, st.list[i].id).filter(l => l.kind === 'text').length
  const size = Math.max(8, Math.round(40 * u))
  const w = Math.max(40, Math.round(colW - 28 * u))
  const l = newTextLayer({
    name: `Ad text ${n + 1}`, text: 'YOUR TEXT', font: 'Montserrat', weight: 700, align: 'center', lh: 1.15, size, w,
    x: Math.round((colW - w) / 2), y: Math.round(Math.min(H - size * 1.2, H * 0.2 + n * size * 1.6)), ad: st.list[i].id,
  }, st.doc.layers.length)
  put(st.doc, st.ads, st.list, st.current, withMedia(st.doc, st.ads, [l]))
  return l.id
}

/** Move one of an ad's own items over / under its neighbour of the same ad (`up` = drawn on top); other ads' items keep their place. */
export function moveAdItem(id: string, up: boolean) {
  const s = useStore.getState()
  const at = s.doc.layers.findIndex(l => l.id === id)
  const l = s.doc.layers[at]
  if (!l?.ad) return
  const mine = s.doc.layers.map((x, j) => (x.ad === l.ad ? j : -1)).filter(j => j >= 0)
  const k = mine.indexOf(at)
  const to = mine[up ? k - 1 : k + 1]
  if (to == null) return
  const layers = [...s.doc.layers]
  ;[layers[at], layers[to]] = [layers[to], layers[at]]
  useStore.setState({ doc: { ...s.doc, layers } })
  s.commit()
}

/* ---------- the blocks: how many, and their colours ---------- */

export const BLOCKS = { min: 1, max: 24, default: 11 }

/**
 * `n` blocks laid out evenly in the space the shrunk picture leaves: a column on the left (full height)
 * and, from two blocks on, a band along the bottom (about two blocks in eleven: 11 → 9 + 2, like the
 * template). In reading order, as [x, y, w, h] on a W × H canvas.
 */
export function blockRects(W: number, H: number, scale: number, n: number): [number, number, number, number][] {
  n = Math.max(BLOCKS.min, Math.min(BLOCKS.max, Math.round(n)))
  const colW = Math.round(W * (1 - scale)), top = Math.round(H * scale)
  const band = n >= 2 ? Math.max(1, Math.round(n * 2 / 11)) : 0
  const col = n - band
  const out: [number, number, number, number][] = []
  for (let i = 0; i < col; i++) {
    const y0 = Math.round(H * i / col), y1 = Math.round(H * (i + 1) / col)
    out.push([0, y0, colW, y1 - y0])
  }
  for (let i = 0; i < band; i++) {
    const x0 = colW + Math.round((W - colW) * i / band), x1 = colW + Math.round((W - colW) * (i + 1) / band)
    out.push([x0, top, x1 - x0, H - top])
  }
  return out
}

/**
 * A custom ad break with `n` blocks, laid out again evenly (one undo step). The blocks it keeps keep
 * their colours and settings; new ones look like the last one; the ones beyond `n` go. Blocks still
 * called "Block N" are renumbered; ones renamed by hand keep their name.
 */
export function setBlockCount(n: number) {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  const blocks = adBlocks(s.doc)
  if (!ads || !blocks.length) return
  n = Math.max(BLOCKS.min, Math.min(BLOCKS.max, Math.round(n)))
  const rects = blockRects(s.doc.width, s.doc.height, ads.scale, n)
  const last = blocks[blocks.length - 1]
  const named = (l: ShapeLayer, i: number) => (/^Block \d+$/.test(l.name) ? { name: `Block ${i + 1}`, block: `Block ${i + 1}` } : {})
  const placed = new Map(blocks.slice(0, n).map((l, i) => {
    const [x, y, w, h] = rects[i]
    return [l.id, { ...l, ...named(l, i), x, y, w, h, rotation: 0 }]
  }))
  const extra = rects.slice(blocks.length).map(([x, y, w, h], j) => {
    const i = blocks.length + j
    return { ...last, id: uid(), name: `Block ${i + 1}`, block: `Block ${i + 1}`, x, y, w, h, rotation: 0 }
  })
  const gone = new Set(blocks.slice(n).map(l => l.id))
  // new blocks go just over the top-most one (Block 1 is the bottom-most), in the blocks' group
  const topAt = s.doc.layers.findIndex(l => placed.has(l.id))
  const layers = s.doc.layers.flatMap((l, i) => {
    if (gone.has(l.id)) return []
    const me = placed.get(l.id) ?? l
    return i === topAt ? [...[...extra].reverse(), me] : [me]
  })
  useStore.setState({ doc: { ...s.doc, layers }, sel: s.sel.filter(id => !gone.has(id)) })
  s.commit()
}

/* ---------- the blocks' colours ---------- */

/** The ad break's blocks in reading order (Block 1 first), shared by every ad. */
export function adBlocks(doc: Doc): ShapeLayer[] {
  const ads = adBreakOf(doc)
  return ads ? adFields(doc, ads).blocks : []
}

/** Paint some blocks (one step on screen; `commit` when the pick is done). */
export function paintBlocks(ids: string[], patch: Partial<Pick<ShapeLayer, 'paint' | 'c1' | 'c2' | 'angle' | 'opacity'>>, commit = false) {
  const s = useStore.getState()
  const want = new Set(ids)
  const picked = s.doc.layers.filter((l): l is ShapeLayer => l.kind === 'shape' && want.has(l.id))
  if (!picked.length) return
  s.putLayers(picked.map(l => ({ ...l, ...patch })))
  if (commit) s.commit()
}

/** Remove one of an ad's pictures / videos. */
export function removeAdMedia(id: string) {
  useStore.getState().removeLayers([id])
}
