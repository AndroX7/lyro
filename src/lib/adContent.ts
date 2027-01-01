import { useStore } from '../store'
import type { Rect } from './geometry'
import type { AdBreak, AdContent, Doc, FrameLayer, ImageLayer, Layer, ShapeLayer, TextLayer } from '../types'
import { AD_SCALE, adBreakOf } from './ads'
import { inGroup } from './groups'
import { newImageLayer, newShapeLayer, newTextLayer, uid } from './layers'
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

/** Add a carousel to ad `i`: several pictures / videos taking turns in one box (over the left column to begin with); returns its layer id. */
export async function addAdCarousel(i: number): Promise<string | null> {
  const { pickCarouselMedia, newCarousel, boxesFor } = await import('./carouselActions')
  const assets = await pickCarouselMedia()
  const st = state()
  if (!assets.length || !st || !st.list[i]) return null
  const { width: W, height: H } = st.doc
  const { naturalWidth: nw, naturalHeight: nh } = assets[0].img
  const k = Math.min(1, (W / 3) / nw, (H / 3) / nh)
  const w = Math.max(1, Math.round(nw * k)), h = Math.max(1, Math.round(nh * k))
  const colW = W * (1 - st.ads.scale)
  const x = Math.round(Math.max(0, colW / 2 - w / 2)), y = Math.round(H / 2 - h / 2), base = { x, y, w, h }
  // each picture in its own box (as tall as the first, its own proportions)
  const l = newImageLayer({ name: 'Carousel', assetId: assets[0].id, w, h, x, y, ad: st.list[i].id, carousel: { ...newCarousel(assets.map(a => a.id)), boxes: [base, ...boxesFor(base, assets.slice(1))], edit: 0 } }, st.doc.layers.length)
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
  if (!ads) return
  n = Math.max(BLOCKS.min, Math.min(BLOCKS.max, Math.round(n)))
  const rects = blockRects(s.doc.width, s.doc.height, ads.scale, n)
  const last = blocks[blocks.length - 1]
  const named = (l: ShapeLayer, i: number) => (/^Block \d+$/.test(l.name) ? { name: `Block ${i + 1}`, block: `Block ${i + 1}` } : {})
  const placed = new Map(blocks.slice(0, n).map((l, i) => {
    const [x, y, w, h] = rects[i]
    return [l.id, { ...l, ...named(l, i), x, y, w, h, rotation: 0 }]
  }))
  const extra = rects.slice(blocks.length).map(([x, y, w, h], j) => newBlock(s.doc, last, blocks.length + j, { x, y, w, h }))
  const gone = new Set(blocks.slice(n).map(l => l.id))
  const kept = s.doc.layers.flatMap(l => (gone.has(l.id) ? [] : [placed.get(l.id) ?? l]))
  // new blocks go just over the top-most one (Block 1 is the bottom-most), in the blocks' group
  const layers = extra.length ? withBlocks({ ...s.doc, layers: kept }, ads, [...extra].reverse()) : kept
  useStore.setState({ doc: { ...s.doc, layers }, sel: s.sel.filter(id => !gone.has(id)) })
  s.commit()
}

/** How a block starts when there is none to look like: the custom layout's dark blue gradient. */
const BLOCK_LOOK: Partial<ShapeLayer> = { form: 'rect', radius: 0, paint: 'linear', c1: '#0e2f52', c2: '#2c7fb8', angle: 90 }

/** Block number `i + 1` at `r`: a copy of `like` (colours, shape, picture…), or a plain one. */
function newBlock(doc: Doc, like: ShapeLayer | undefined, i: number, r: Rect): ShapeLayer {
  const name = `Block ${i + 1}`
  const at = { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) }
  return like
    ? { ...like, ...at, id: uid(), name, block: name, rotation: 0, visible: true, locked: false }
    : newShapeLayer({ ...BLOCK_LOOK, ...at, name, block: name }, doc.layers.length + i)
}

/**
 * The layers with `add` (new blocks, top-most first) put in just over the top-most block, in its group;
 * with no block yet, at the bottom of the ad break (under every ad's texts and media).
 */
function withBlocks(doc: Doc, ads: AdBreak, add: ShapeLayer[]): Layer[] {
  const top = adBlocks(doc).at(-1)
  let at: number, group: string | null
  if (top) { at = doc.layers.findIndex(l => l.id === top.id); group = top.group }
  else { at = doc.layers.findLastIndex(l => inGroup(doc, l, ads.group)) + 1; group = ads.group }
  return [...doc.layers.slice(0, at), ...add.map(b => ({ ...b, group })), ...doc.layers.slice(at)]
}

/** A new block drawn at `r` (next in number, looking like the last one), picked. Returns its id. */
export function addBlock(r: Rect): string | null {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  if (!ads) return null
  const blocks = adBlocks(s.doc)
  if (blocks.length >= BLOCKS.max) { toast(`Up to ${BLOCKS.max} blocks.`); return null }
  const b = newBlock(s.doc, blocks.at(-1), blocks.length, r)
  useStore.setState({ doc: { ...s.doc, layers: withBlocks(s.doc, ads, [b]) }, sel: [b.id] })
  s.commit()
  return b.id
}

/** The layers with every block still called "Block N" numbered again in reading order (renamed ones keep their name). */
function renumbered(doc: Doc, layers: Layer[]): Layer[] {
  const blocks = adBlocks({ ...doc, layers })
  const at = new Map(blocks.map((b, i) => [b.id, i + 1]))
  return layers.map(l => {
    const n = at.get(l.id)
    if (!n || l.kind !== 'shape' || !/^Block \d+$/.test(l.name) || l.name === `Block ${n}`) return l
    return { ...l, name: `Block ${n}`, block: `Block ${n}` }
  })
}

/**
 * Split a block in two, the other blocks staying where they are: along `cut` (a line across it, `axis`
 * x = an up-down line at x, y = a left-right one at y), or else a block in the left column into a top
 * and a bottom half, one along the bottom into a left and a right half. The new part is a copy (same
 * colours, picture…), next in reading order. Returns its id.
 */
export function splitBlock(id: string, cut?: { axis: 'x' | 'y'; at: number }): string | null {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  const at = s.doc.layers.findIndex(l => l.id === id)
  const b = s.doc.layers[at]
  if (!ads || b?.kind !== 'shape' || !b.block) return null
  if (adBlocks(s.doc).length >= BLOCKS.max) { toast(`Up to ${BLOCKS.max} blocks.`); return null }
  const x = b.x ?? 0, y = b.y ?? 0
  const axis = cut?.axis ?? (x + b.w / 2 < s.doc.width * (1 - ads.scale) ? 'y' : 'x')
  let first: Partial<ShapeLayer>, second: Partial<ShapeLayer>
  if (axis === 'y') {
    const h1 = Math.round(cut ? cut.at - y : b.h / 2)
    if (h1 < 2 || b.h - h1 < 2) return null
    first = { y, h: h1 }; second = { y: y + h1, h: b.h - h1 }
  } else {
    const w1 = Math.round(cut ? cut.at - x : b.w / 2)
    if (w1 < 2 || b.w - w1 < 2) return null
    first = { x, w: w1 }; second = { x: x + w1, w: b.w - w1 }
  }
  const half: ShapeLayer = { ...b, ...second, id: uid(), name: 'Block 0', block: 'Block 0' }
  // just over it in the list: right after it in reading order
  const layers = [...s.doc.layers.slice(0, at), half, { ...b, ...first }, ...s.doc.layers.slice(at + 1)]
  useStore.setState({ doc: { ...s.doc, layers: renumbered(s.doc, layers) }, sel: [half.id] })
  s.commit()
  return half.id
}

/**
 * The line between blocks under the pointer (within `tol`): blocks touching on both sides of it, each
 * chained to the next along the line, so dragging it moves that edge of all of them at once (one gets
 * bigger, the one across smaller). `ends` have the line as their right / bottom edge, `starts` as their
 * left / top one; it can go from `min` to `max` (every block keeping `keep` px). Turned blocks are left out.
 */
export interface BlockEdge { axis: 'x' | 'y'; at: number; starts: string[]; ends: string[]; min: number; max: number }
export function blockEdgeAt(blocks: ShapeLayer[], px: number, py: number, tol: number, keep = 8): BlockEdge | null {
  const flat = blocks.filter(b => b.visible && !b.locked && !(((b.rotation % 360) + 360) % 360))
  let best: BlockEdge | null = null, bestD = tol
  for (const axis of ['x', 'y'] as const) {
    // along the line: a (where it is) and b (the other way)
    const A = (l: ShapeLayer) => (axis === 'x' ? l.x ?? 0 : l.y ?? 0), S = (l: ShapeLayer) => (axis === 'x' ? l.w : l.h)
    const B = (l: ShapeLayer) => (axis === 'x' ? l.y ?? 0 : l.x ?? 0), T = (l: ShapeLayer) => (axis === 'x' ? l.h : l.w)
    const pa = axis === 'x' ? px : py, pb = axis === 'x' ? py : px
    for (const h of flat) for (const line of [A(h), A(h) + S(h)]) {
      const d = Math.abs(pa - line)
      if (d >= bestD || pb < B(h) || pb > B(h) + T(h)) continue
      const on = (l: ShapeLayer) => Math.abs(A(l) - line) <= 2 || Math.abs(A(l) + S(l) - line) <= 2
      // chained along the line: overlapping (not just touching at a corner) what is in already
      const inn = new Set([h.id]); let lo = B(h), hi = B(h) + T(h), grew = true
      while (grew) {
        grew = false
        for (const l of flat) if (!inn.has(l.id) && on(l) && B(l) < hi - 2 && B(l) + T(l) > lo + 2) { inn.add(l.id); lo = Math.min(lo, B(l)); hi = Math.max(hi, B(l) + T(l)); grew = true }
      }
      const set = flat.filter(l => inn.has(l.id))
      const ends = set.filter(l => Math.abs(A(l) + S(l) - line) <= 2), starts = set.filter(l => Math.abs(A(l) - line) <= 2 && !ends.includes(l))
      if (!ends.length || !starts.length) continue
      const min = Math.max(...ends.map(l => A(l) + keep)), max = Math.min(...starts.map(l => A(l) + S(l) - keep))
      if (min > max) continue
      best = { axis, at: line, starts: starts.map(l => l.id), ends: ends.map(l => l.id), min, max }; bestD = d
    }
  }
  return best
}

/** The blocks' new places with `e`'s line moved to `at`. */
export function edgePatches(blocks: ShapeLayer[], e: BlockEdge, at: number): Map<string, Partial<ShapeLayer>> {
  at = Math.round(Math.min(e.max, Math.max(e.min, at)))
  const out = new Map<string, Partial<ShapeLayer>>()
  for (const b of blocks) {
    const x = b.x ?? 0, y = b.y ?? 0
    if (e.ends.includes(b.id)) out.set(b.id, e.axis === 'x' ? { w: at - x } : { h: at - y })
    else if (e.starts.includes(b.id)) out.set(b.id, e.axis === 'x' ? { x: at, w: x + b.w - at } : { y: at, h: y + b.h - at })
  }
  return out
}

/**
 * Remove a block (the last one too: blocks can be drawn again). A neighbour sharing the whole edge with it (above / left first)
 * grows into its place, so no hole is left; with none, the space stays empty.
 */
export function removeBlock(id: string) {
  const s = useStore.getState()
  const blocks = adBlocks(s.doc)
  const b = blocks.find(l => l.id === id)
  if (!b) return
  const X = (l: Layer) => l.x ?? 0, Y = (l: Layer) => l.y ?? 0
  const near = (a: number, c: number) => Math.abs(a - c) <= 2
  let grow: { id: string; patch: Partial<ShapeLayer> } | null = null
  for (const o of blocks) {
    if (o.id === id) continue
    if (near(X(o), X(b)) && near(o.w, b.w)) {
      if (near(Y(o) + o.h, Y(b))) { grow = { id: o.id, patch: { h: Y(b) + b.h - Y(o) } }; break }
      if (near(Y(b) + b.h, Y(o)) && !grow) grow = { id: o.id, patch: { y: Y(b), h: Y(o) + o.h - Y(b) } }
    }
    if (near(Y(o), Y(b)) && near(o.h, b.h)) {
      if (near(X(o) + o.w, X(b))) { grow = { id: o.id, patch: { w: X(b) + b.w - X(o) } }; break }
      if (near(X(b) + b.w, X(o)) && !grow) grow = { id: o.id, patch: { x: X(b), w: X(o) + o.w - X(b) } }
    }
  }
  const layers = s.doc.layers.filter(l => l.id !== id).map(l => (grow && l.id === grow.id ? { ...l, ...grow.patch } as Layer : l))
  useStore.setState({ doc: { ...s.doc, layers: renumbered(s.doc, layers) }, sel: grow ? [grow.id] : [] })
  s.commit()
}

/**
 * The ad area's size (how much the picture shrinks: 1 - `scale` of the width / height), worked out from
 * `origin` (the project when the slider was grabbed) so dragging back and forth never drifts. Everything
 * in the ad break follows: the left column's blocks get wider / narrower (heights kept), the bottom
 * band's taller / shorter, the frame follows the picture's edge, and the ads' texts / media keep their
 * place in their part, scaled with it. `commit` when the slider is let go.
 */
export function resizeAdArea(origin: Doc, scale: number, commit = false) {
  const next = withAdArea(origin, scale)
  const s = useStore.getState()
  if (next === origin || !adBreakOf(s.doc)) return
  useStore.setState({ doc: { ...s.doc, layers: next.layers, ads: { ...adBreakOf(s.doc)!, scale: next.ads!.scale } } })
  if (commit) s.commit()
}

/** `origin` with its ad area at `scale` (see resizeAdArea); nothing is stored, so it can be previewed while dragging. */
export function withAdArea(origin: Doc, scale: number): Doc {
  const ads0 = adBreakOf(origin)
  if (!ads0) return origin
  const s1 = Math.min(AD_SCALE.max, Math.max(AD_SCALE.min, scale))
  const { width: W, height: H } = origin
  const c0 = W * (1 - ads0.scale), c1 = W * (1 - s1), t0 = H * ads0.scale, t1 = H * s1
  const fx = (x: number) => (x <= c0 ? x * c1 / c0 : c1 + (x - c0) * (W - c1) / (W - c0))
  const fy = (y: number) => (y <= t0 ? y * t1 / t0 : t1 + (y - t0) * (H - t1) / (H - t0))
  const layers = origin.layers.map(l => {
    if (!inGroup(origin, l, ads0.group) || (l.kind !== 'shape' && l.kind !== 'text' && l.kind !== 'image')) return l
    const r = { x: l.x ?? Math.round((W - l.w) / 2), y: l.y ?? 0, w: l.w, h: l.kind === 'text' ? Math.round(l.text.split('\n').length * l.size * l.lh) : l.h }
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2
    // the left column keeps its height (it runs the whole height whatever the area)
    const column = cx < c0
    const mx = fx, my = column ? (y: number) => y : fy
    if (l.kind === 'shape') {
      const x = Math.round(mx(r.x)), y = Math.round(my(r.y))
      return { ...l, x, y, w: Math.max(1, Math.round(mx(r.x + r.w)) - x), h: Math.max(1, Math.round(my(r.y + r.h)) - y) }
    }
    // a text / picture keeps its proportions: scaled as its part is, around where its centre goes
    const k = column ? c1 / c0 : cy >= t0 ? (H - t1) / (H - t0) : t1 / t0
    const w = Math.max(1, Math.round(r.w * k)), h = Math.max(1, Math.round(r.h * k))
    const x = Math.round(Math.min(W - w, Math.max(0, mx(cx) - w / 2))), y = Math.round(Math.min(H - h, Math.max(0, my(cy) - h / 2)))
    return l.kind === 'text' ? { ...l, x, y, w, size: Math.max(6, Math.round(l.size * k)) } : { ...l, x, y, w, h }
  })
  return { ...origin, layers, ads: { ...ads0, scale: s1 } }
}

/* ---------- the blocks' colours ---------- */

/** The ad break's blocks in reading order (Block 1 first), shared by every ad. */
export function adBlocks(doc: Doc): ShapeLayer[] {
  const ads = adBreakOf(doc)
  return ads ? adFields(doc, ads).blocks : []
}

/** Paint some blocks (one step on screen; `commit` when the pick is done). */
export function paintBlocks(ids: string[], patch: Partial<Pick<ShapeLayer, 'paint' | 'c1' | 'c2' | 'angle' | 'opacity' | 'img' | 'imgFit'>>, commit = false) {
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
