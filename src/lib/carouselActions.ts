import { useStore } from '../store'
import type { Asset, Carousel, ImageLayer } from '../types'
import { pickFiles } from './files'
import { MEDIA_ACCEPT, loadAsset } from './media'
import { uid } from './layers'
import { CAROUSEL, DEFAULT_CAROUSEL, isCarousel } from './carousel'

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
  s.setLayer(l.id, { name: 'Carousel', carousel: newCarousel(assets.map(a => a.id)) } as Partial<ImageLayer>)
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

/** the items written back (the layer's own picture is always the first one) */
function setItems(l: ImageLayer, items: string[], base: Carousel | undefined) {
  const s = useStore.getState()
  s.setLayer(l.id, { carousel: { ...(base ?? newCarousel(items)), items }, assetId: items[0] } as Partial<ImageLayer>)
  s.commit()
}

/** Add pictures / videos to an image layer's carousel (a single picture becomes one). */
export async function addCarouselItems(id: string) {
  const l0 = imageOf(id)
  if (!l0) return
  const have = l0.carousel?.items ?? (l0.assetId ? [l0.assetId] : [])
  if (have.length >= CAROUSEL.max) { toast(`A carousel holds up to ${CAROUSEL.max} pictures.`); return }
  const assets = await pickCarouselMedia(CAROUSEL.max - have.length)
  const l = imageOf(id)
  if (!assets.length || !l) return
  setItems(l, [...(l.carousel?.items ?? (l.assetId ? [l.assetId] : [])), ...assets.map(a => a.id)], l.carousel)
  toast(`${assets.length} added to the carousel.`)
}

/** Take picture `i` out of the carousel (the last one stays) */
export function removeCarouselItem(id: string, i: number) {
  const l = imageOf(id)
  if (!l || !isCarousel(l) || l.carousel.items.length < 2) return
  setItems(l, l.carousel.items.filter((_, n) => n !== i), l.carousel)
}

/** Move picture `i` earlier (-1) or later (1) */
export function moveCarouselItem(id: string, i: number, dir: -1 | 1) {
  const l = imageOf(id)
  if (!l || !isCarousel(l)) return
  const items = [...l.carousel.items], j = i + dir
  if (j < 0 || j >= items.length) return
  ;[items[i], items[j]] = [items[j], items[i]]
  setItems(l, items, l.carousel)
}

/** Back to a single picture (the first one) */
export function endCarousel(id: string) {
  const l = imageOf(id)
  if (!l || !l.carousel) return
  const s = useStore.getState()
  const { carousel: _drop, ...rest } = l
  void _drop
  s.putLayers([{ ...rest, assetId: l.carousel.items[0] ?? l.assetId }])
  s.commit()
}
