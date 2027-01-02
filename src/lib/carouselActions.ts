import { useStore } from '../store'
import type { Asset, Carousel, CarouselBox, CarouselFx, ImageLayer, Layer, TextLayer } from '../types'
import { pickFiles } from './files'
import { MEDIA_ACCEPT, loadAsset } from './media'
import { newTextLayer, uid } from './layers'
import { CAROUSEL, DEFAULT_CAROUSEL, TEXT_SLIDE, boxFor, firstPicture, isTextSlide, carRiders, carTexts, editIndex, fitRiders, isCarousel, itemBoxes, keysOf } from './carousel'
import { layerX, layerY } from './geometry'

const toast = (m: string) => useStore.getState().showToast(m)

/**
 * Pick pictures / videos for a carousel (several at once); each big file gets the reduce dialog first, like
 * any imported element. Resolves to the assets read, added to the library (none when cancelled).
 */
export async function pickCarouselMedia(room = CAROUSEL.max): Promise<Asset[]> {
  const files = (await pickFiles(MEDIA_ACCEPT)).slice(0, Math.max(0, room))
  if (!files.length) return []
  const { offerReduce } = await import('./actions')
  const out: Asset[] = []
  for (const f of files) {
    const picked = await offerReduce(f, f.name)
    if (!picked) continue
    try {
      const a = await loadAsset(picked.blob, picked.name, uid('A'))
      useStore.getState().addAsset(a)
      out.push(a)
    } catch (e) { toast(e instanceof Error ? `${f.name}: ${e.message}` : `${f.name} could not be read.`) }
  }
  return out
}

/** a new carousel of `items` (the transition as it was last picked) */
export const newCarousel = (items: string[]): Carousel => ({ ...DEFAULT_CAROUSEL, ...lastLook(), items })

/** the look the last carousel was given, for the next one */
let last: Partial<Omit<Carousel, 'items'>> = {}
const lastLook = () => last

/** Add a carousel to the slide: pick its pictures / videos, it goes in the middle, sized by the first one. */
export async function addCarousel() {
  const assets = await pickCarouselMedia()
  if (!assets.length) return
  const s = useStore.getState()
  const l = s.addImageLayer(assets[0])
  const { width: W, height: H } = s.doc
  const base = { x: layerX(l, W), y: layerY(l, H), w: l.w, h: l.h }
  // each picture gets its own box (as tall as the first, its own proportions), so none is cropped
  s.setLayer(l.id, { name: 'Carousel', x: base.x, y: base.y, carousel: { ...newCarousel(assets.map(a => a.id)), boxes: [base, ...boxesFor(base, assets.slice(1))], edit: 0 } } as Partial<ImageLayer>)
  s.commit()
  toast(assets.length > 1 ? `Carousel with ${assets.length} pictures added. Pick its transition in the Media tab.` : 'Carousel added. Add more pictures in its Media tab.')
}

const imageOf = (id: string) => {
  const l = useStore.getState().doc.layers.find(x => x.id === id)
  return l?.kind === 'image' ? l : null
}

/** Change a carousel's settings (`now`: one undo step at once; sliders commit when let go). */
export function setCarousel(id: string, patch: Partial<Omit<Carousel, 'items'>>, now = true) {
  const l = imageOf(id)
  if (!l || !isCarousel(l)) return
  last = { ...last, ...patch }
  useStore.getState().setLayer(id, { carousel: { ...l.carousel, ...patch } } as Partial<ImageLayer>)
  if (now) useStore.getState().commit()
}

/** a picture of the carousel: its file, where it sits, its lasting key (its texts point to it) and its own transition */
type Pair = { id: string; box: CarouselBox; key: string; fx: CarouselFx | null }

/** the carousel's pictures with where each one sits (the edited one: the layer's box) */
function pairsOf(l: ImageLayer): Pair[] {
  const { width: W, height: H } = useStore.getState().doc
  if (!isCarousel(l)) return l.assetId ? [{ id: l.assetId, box: { x: layerX(l, W), y: layerY(l, H), w: l.w, h: l.h }, key: 'p0', fx: null }] : []
  const bx = itemBoxes(l, W, H), keys = keysOf(l.carousel)
  return l.carousel.items.map((id, i) => ({ id, box: bx[i], key: keys[i], fx: l.carousel.fxs?.[i] ?? null }))
}

/** write the pictures back, picture `edit` in the layer's box (the layer's own picture is always the first one) */
function writePairs(l: ImageLayer, pairs: Pair[], edit: number, base: Carousel | undefined, commit = true) {
  const s = useStore.getState()
  const e = Math.min(pairs.length - 1, Math.max(0, edit))
  const b = pairs[e].box
  const { fxs: _fxs, ...rest } = base ?? newCarousel([])
  void _fxs
  const carousel: Carousel = {
    ...rest, items: pairs.map(p => p.id), boxes: pairs.map(p => ({ ...p.box })), edit: e, keys: pairs.map(p => p.key),
    ...(pairs.some(p => p.fx) ? { fxs: pairs.map(p => p.fx) } : {}),
  }
  // (the layer's own picture: the first real one; a text slide has none)
  s.setLayer(l.id, { carousel, assetId: firstPicture(carousel.items), x: Math.round(b.x), y: Math.round(b.y), w: Math.max(1, Math.round(b.w)), h: Math.max(1, Math.round(b.h)) } as Partial<ImageLayer>)
  if (commit) s.commit()
}

/** the layers (without committing): `drop` taken out, `patch` applied (the selection keeps to what is left) */
function editLayers(drop: (l: Layer) => boolean, patch: (l: Layer) => Layer = l => l) {
  const s = useStore.getState()
  const layers = s.doc.layers.filter(l => !drop(l)).map(patch)
  useStore.setState({ doc: { ...s.doc, layers }, sel: s.sel.filter(id => layers.some(l => l.id === id)) })
}

/** Pick which picture is placed and sized on the canvas (the layer's box becomes that picture's). */
export function selectCarouselItem(id: string, i: number, commit = true) {
  const l = imageOf(id)
  if (!l || !isCarousel(l) || i === editIndex(l.carousel) || i < 0 || i >= l.carousel.items.length) return
  writePairs(l, pairsOf(l), i, l.carousel, commit)
}

/** the texts on the picture carousel `id` has on now, as they are (for them to follow its box) */
export function ridersOf(id: string): TextLayer[] {
  const l = imageOf(id), s = useStore.getState()
  return l && isCarousel(l) ? carRiders(s.doc, l, s.sel) : []
}

/** put `riders` (as they were while the carousel's box was `from`) where its box is now */
export function followBox(id: string, from: CarouselBox, riders: readonly TextLayer[]) {
  const l = imageOf(id)
  if (!l || !riders.length) return
  const { width: W, height: H } = useStore.getState().doc
  useStore.getState().putLayers(fitRiders(riders, from, { x: layerX(l, W), y: layerY(l, H), w: l.w, h: l.h }, W, H))
}

/** new pictures' boxes, next to `base` (as tall, their own proportions) */
export const boxesFor = (base: CarouselBox, assets: Asset[], W = useStore.getState().doc.width) => assets.map(a => boxFor(base, a, W))

/** Add pictures / videos to an image layer's carousel (a single picture becomes one). */
export async function addCarouselItems(id: string) {
  const l0 = imageOf(id)
  if (!l0) return
  const have = l0.carousel?.items.length ?? (l0.assetId ? 1 : 0)
  if (have >= CAROUSEL.max) { toast(`A carousel holds up to ${CAROUSEL.max} pictures.`); return }
  const assets = await pickCarouselMedia(CAROUSEL.max - have)
  const l = imageOf(id)
  if (!assets.length || !l) return
  const pairs = pairsOf(l)
  const base = pairs[isCarousel(l) ? editIndex(l.carousel) : 0]?.box ?? { x: 0, y: 0, w: l.w, h: l.h }
  const added = boxesFor(base, assets).map((box, i) => ({ id: assets[i].id, box, key: uid('P'), fx: null }))
  // the first one added is the one to place next
  writePairs(l, [...pairs, ...added], pairs.length, l.carousel)
  toast(`${assets.length} added to the carousel. Each picture has its own place and size: pick one to move or resize it.`)
}

/** Take picture `i` out of the carousel (the last one stays) */
export function removeCarouselItem(id: string, i: number) {
  const l = imageOf(id)
  if (!l || !isCarousel(l) || l.carousel.items.length < 2) return
  const e = editIndex(l.carousel), pairs = pairsOf(l), gone = pairs[i]?.key
  writePairs(l, pairs.filter((_, n) => n !== i), e > i ? e - 1 : e === i ? Math.max(0, i - 1) : e, l.carousel, false)
  // its texts go with it
  editLayers(x => x.kind === 'text' && x.car?.id === id && x.car.item === gone)
  useStore.getState().commit()
}

/** Move picture `i` earlier (-1) or later (1) */
export function moveCarouselItem(id: string, i: number, dir: -1 | 1) {
  const l = imageOf(id)
  if (!l || !isCarousel(l)) return
  const pairs = pairsOf(l), j = i + dir
  if (j < 0 || j >= pairs.length) return
  ;[pairs[i], pairs[j]] = [pairs[j], pairs[i]]
  const e = editIndex(l.carousel)
  writePairs(l, pairs, e === i ? j : e === j ? i : e, l.carousel)
}

/** Back to a single picture (the one being placed, where it is) */
export function endCarousel(id: string) {
  const l = imageOf(id)
  if (!l || !l.carousel) return
  // the picture kept: the one being placed (a text slide: the first picture, where it is)
  const items = l.carousel.items, e = editIndex(l.carousel)
  const at = !isTextSlide(items[e]) ? e : items.findIndex(id => !isTextSlide(id))
  if (at < 0) { toast('This carousel has only text slides: add a picture first, or delete it.'); return }
  const s = useStore.getState()
  const { width: W, height: H } = s.doc
  const b = itemBoxes(l as ImageLayer & { carousel: Carousel }, W, H)[at]
  const { carousel: _drop, ...rest } = l
  void _drop
  s.putLayers([{ ...rest, assetId: items[at], x: Math.round(b.x), y: Math.round(b.y), w: Math.max(1, Math.round(b.w)), h: Math.max(1, Math.round(b.h)) }])
  // the texts on the picture kept become texts of their own; the other pictures' texts go
  const kept = keysOf(l.carousel)[at]
  editLayers(x => x.kind === 'text' && x.car?.id === id && x.car.item !== kept, x => {
    if (x.kind !== 'text' || x.car?.id !== id) return x
    const { car: _c, ...t } = x
    void _c
    return t as TextLayer
  })
  s.commit()
}

/** Picture `i`'s own transition to the next one (null: the carousel's). */
export function setCarouselItemFx(id: string, i: number, fx: CarouselFx | null) {
  const l = imageOf(id)
  if (!l || !isCarousel(l) || i < 0 || i >= l.carousel.items.length) return
  const fxs = l.carousel.items.map((_, n) => (n === i ? fx : l.carousel.fxs?.[n] ?? null))
  const { fxs: _f, ...c } = l.carousel
  void _f
  useStore.getState().setLayer(id, { carousel: { ...c, keys: keysOf(l.carousel), ...(fxs.some(Boolean) ? { fxs } : {}) } } as Partial<ImageLayer>)
  useStore.getState().commit()
}

/**
 * Put a text on picture `i` (it goes along the bottom of the picture, over the carousel): it shows only with
 * that picture, goes over to the next one with it, and is styled like any text. Picked, ready to edit.
 */
export function addCarouselText(id: string, i: number, title = false) {
  const l = imageOf(id)
  if (!l || !isCarousel(l) || i < 0 || i >= l.carousel.items.length) return
  // (the picture comes on the canvas to place it there)
  writePairs(l, pairsOf(l), i, l.carousel, false)
  const s = useStore.getState()
  const { width: W, height: H } = s.doc
  const b = itemBoxes(imageOf(id) as ImageLayer & { carousel: Carousel }, W, H)[i]
  const key = keysOf((imageOf(id) as ImageLayer & { carousel: Carousel }).carousel)[i]
  const n = carTexts(s.doc, l).filter(t => t.car.item === key).length
  // a text slide's title: big, in the middle of its box; a caption: along the bottom of the picture
  const size = Math.max(12, Math.min(title ? 240 : 160, Math.round(b.h * (title ? 0.24 : 0.12))))
  const w = Math.max(40, Math.round(b.w * 0.9))
  const slide = isTextSlide((imageOf(id) as ImageLayer & { carousel: Carousel }).carousel.items[i])
  const y = title ? b.y + b.h / 2 - size * 0.6 + n * size * 1.3 : b.y + b.h - size * (1.6 + n * 1.3)
  const t = newTextLayer({
    name: `${slide ? 'Slide' : 'Picture'} ${i + 1} text${n ? ` ${n + 1}` : ''}`, text: title ? 'TITLE' : 'YOUR TEXT', size, w, lh: 1.15,
    x: Math.round(b.x + (b.w - w) / 2), y: Math.round(Math.max(0, Math.min(H - size, y))),
    car: { id, item: key }, group: l.group, ...(l.ad ? { ad: l.ad } : {}),
  }, s.doc.layers.length)
  // right over the carousel (its other texts stay over it too)
  const layers = [...s.doc.layers]
  layers.splice(layers.findIndex(x => x.id === id), 0, t)
  useStore.setState({ doc: { ...s.doc, layers }, sel: [t.id], tool: 'select' })
  s.commit()
  if (!title) toast(`Text added to ${slide ? 'slide' : 'picture'} ${i + 1}: style it like any text. It shows only with it and goes over with it.`)
}

/**
 * Add a text slide (no picture, a title to style like any text) right after the one being placed, in the
 * same box; it is picked, ready to type and style. Move it earlier with ‹ to open the carousel with it.
 */
export function addTextSlide(id: string) {
  const l0 = imageOf(id)
  if (!l0) return
  const have = l0.carousel?.items.length ?? (l0.assetId ? 1 : 0)
  if (have >= CAROUSEL.max) { toast(`A carousel holds up to ${CAROUSEL.max} slides.`); return }
  const pairs = pairsOf(l0)
  const e = isCarousel(l0) ? editIndex(l0.carousel) : 0
  const base = pairs[e]?.box ?? { x: 0, y: 0, w: l0.w, h: l0.h }
  const next = [...pairs.slice(0, e + 1), { id: TEXT_SLIDE, box: { ...base }, key: uid('P'), fx: null }, ...pairs.slice(e + 1)]
  writePairs(l0, next, e + 1, l0.carousel, false)
  addCarouselText(id, e + 1, true)
  toast(`Text slide added as slide ${e + 2}: type your title and style it (font, size, effects…). Drag its corner to size it, ‹ › to move the slide.`)
}
