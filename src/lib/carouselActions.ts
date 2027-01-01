import { useStore } from '../store'
import type { Asset, Carousel, CarouselBox, ImageLayer } from '../types'
import { pickFiles } from './files'
import { MEDIA_ACCEPT, loadAsset } from './media'
import { uid } from './layers'
import { CAROUSEL, DEFAULT_CAROUSEL, boxFor, editIndex, isCarousel, itemBoxes } from './carousel'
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

type Pair = { id: string; box: CarouselBox }

/** the carousel's pictures with where each one sits (the edited one: the layer's box) */
function pairsOf(l: ImageLayer): Pair[] {
  const { width: W, height: H } = useStore.getState().doc
  if (!isCarousel(l)) return l.assetId ? [{ id: l.assetId, box: { x: layerX(l, W), y: layerY(l, H), w: l.w, h: l.h } }] : []
  const bx = itemBoxes(l, W, H)
  return l.carousel.items.map((id, i) => ({ id, box: bx[i] }))
}

/** write the pictures back, picture `edit` in the layer's box (the layer's own picture is always the first one) */
function writePairs(l: ImageLayer, pairs: Pair[], edit: number, base: Carousel | undefined) {
  const s = useStore.getState()
  const e = Math.min(pairs.length - 1, Math.max(0, edit))
  const b = pairs[e].box
  const carousel: Carousel = { ...(base ?? newCarousel([])), items: pairs.map(p => p.id), boxes: pairs.map(p => ({ ...p.box })), edit: e }
  s.setLayer(l.id, { carousel, assetId: pairs[0].id, x: Math.round(b.x), y: Math.round(b.y), w: Math.max(1, Math.round(b.w)), h: Math.max(1, Math.round(b.h)) } as Partial<ImageLayer>)
  s.commit()
}

/** Pick which picture is placed and sized on the canvas (the layer's box becomes that picture's). */
export function selectCarouselItem(id: string, i: number) {
  const l = imageOf(id)
  if (!l || !isCarousel(l) || i === editIndex(l.carousel) || i < 0 || i >= l.carousel.items.length) return
  writePairs(l, pairsOf(l), i, l.carousel)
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
  const added = boxesFor(base, assets).map((box, i) => ({ id: assets[i].id, box }))
  // the first one added is the one to place next
  writePairs(l, [...pairs, ...added], pairs.length, l.carousel)
  toast(`${assets.length} added to the carousel. Each picture has its own place and size: pick one to move or resize it.`)
}

/** Take picture `i` out of the carousel (the last one stays) */
export function removeCarouselItem(id: string, i: number) {
  const l = imageOf(id)
  if (!l || !isCarousel(l) || l.carousel.items.length < 2) return
  const e = editIndex(l.carousel)
  writePairs(l, pairsOf(l).filter((_, n) => n !== i), e > i ? e - 1 : e === i ? Math.max(0, i - 1) : e, l.carousel)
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
  const s = useStore.getState()
  const { carousel: _drop, ...rest } = l
  void _drop
  s.putLayers([{ ...rest, assetId: l.carousel.items[editIndex(l.carousel)] ?? l.assetId }])
  s.commit()
}
