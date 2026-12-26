import { useStore } from '../store'
import type { Doc, Layer } from '../types'
import { BG_ASSET, isBaseLayer, newImageLayer, overlayToLayer, tidyGroups } from './layers'
import { commonGroup, inGroup, memberIds, sinkLayer } from './groups'
import { drawScene } from './render'
import { canvasToBlob } from './files'
import { makeAsset } from './actions'
import { hasFx } from './textfx'
import { hasImageFx } from './imagefx'
import { clawCount } from './fxart'
import { screensMove } from './screens'

/**
 * Merge layers (Photoshop's Ctrl+E): the picked visible layers, the overlay too when its row is picked,
 * are drawn into one picture that replaces them, exactly as they look now (cropped to what they cover).
 * Only still things merge: video / GIF, looping effects and live data (brackets, tables, comments) keep
 * moving or changing, so they would freeze; those stay layers (group them instead).
 */

const toast = (m: string) => useStore.getState().showToast(m)

/** why a layer can't be merged, or null */
function cantMerge(l: Layer, doc: Doc): string | null {
  const { assets, bg } = useStore.getState()
  // plain checks (not type guards): each one must leave the others to look at every kind
  const pic = l.kind === 'image' || l.kind === 'frame' ? l : null
  const text = l.kind === 'text' ? l : null
  if (l.kind === 'bracket' || l.kind === 'table' || l.kind === 'chat') return `"${l.name}" shows live data`
  if (l.kind === 'items') return `"${l.name}" shows on demand (Show / Hide)`
  if (l.dead) return `"${l.name}" is marked eliminated`
  if (pic?.assetId === BG_ASSET) return bg && bg.kind !== 'image' ? 'the background is a video / animation' : null
  if (pic && assets[pic.assetId]?.media) return `"${l.name}" is a video / animation`
  if (pic && screensMove(pic.key, assets)) return `"${l.name}" plays a video on its green screen`
  if (hasImageFx(l) as boolean) return `"${l.name}" has a looping effect`
  if (text && (hasFx(text) as boolean || text.marquee || clawCount(text) || text.countMode)) return `"${l.name}" is animated text`
  if (l.link && doc.layers.some(x => x !== l && x.link === l.link)) return `"${l.name}" belongs to a hook counter`
  return null
}

/** the box of the non-transparent pixels, or null when nothing shows */
function opaqueBox(c: HTMLCanvasElement) {
  const { width: W, height: H } = c
  const data = c.getContext('2d')!.getImageData(0, 0, W, H).data
  let x0 = W, y0 = H, x1 = -1, y1 = -1
  for (let y = 0; y < H; y++) {
    const row = y * W * 4
    for (let x = 0; x < W; x++) {
      if (data[row + x * 4 + 3] === 0) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      y1 = y
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** Merge the selection (and the overlay, when its row is picked) into one image layer. */
export async function mergeSelected() {
  const s = useStore.getState()
  const start = s.doc
  let doc = s.doc
  const ids = [...s.sel]
  // the overlay's row picked: it becomes a layer first, then merges like the others
  if (s.bgPicked && s.bg && !doc.layers.some(isBaseLayer)) {
    const made = overlayToLayer(doc)
    doc = made.doc
    ids.push(made.id)
  }
  // hidden layers are left as they are (as in Photoshop, only what shows is merged)
  const parts = doc.layers.filter(l => ids.includes(l.id) && l.visible)
  if (parts.length < 2) return toast('Pick at least two visible layers (or a layer and the background) to merge.')
  for (const l of parts) {
    const why = cantMerge(l, doc)
    if (why) return toast(`Can't merge: ${why}. Group it instead, so it keeps moving.`)
  }

  // drawn just as they look now, without the weather or the eliminated effect over them
  const c = document.createElement('canvas')
  c.width = doc.width
  c.height = doc.height
  const ctx = c.getContext('2d')
  if (!ctx) return toast('Could not merge the layers.')
  const own = parts.some(isBaseLayer)
  const bgImg = own && s.bg?.kind === 'image' ? s.bg.img : null
  drawScene(ctx, { ...doc, layers: parts, weather: null, snow: null, elimFx: null }, bgImg, s.assets, { instantMarks: true, clock: 0 })
  const box = opaqueBox(c)
  if (!box) return toast('Nothing to merge: these layers are see-through here.')
  const out = document.createElement('canvas')
  out.width = box.w
  out.height = box.h
  out.getContext('2d')!.drawImage(c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h)

  let asset
  try { asset = await makeAsset(await canvasToBlob(out, 'image/png'), 'Merged.png') } catch { return toast('Could not merge the layers.') }
  // edited meanwhile (the picture took a moment): merging the old state would undo those edits
  const now = useStore.getState()
  if (now.doc !== start) return toast('The layers changed while merging. Try again.')

  // the picture goes in the innermost group holding all of them (none: it stands alone)
  const group = commonGroup(doc, parts)
  const merged = newImageLayer({
    assetId: asset.id, name: own ? 'Background (merged)' : 'Merged', x: box.x, y: box.y, w: box.w, h: box.h, group,
    // merged from the overlay: the weather keeps drawing over it, as it did over the overlay
    ...(parts.some(isBaseLayer) ? { base: true } : {}),
  }, doc.layers.length)
  // it takes the top-most part's place, like Photoshop; with the overlay in it, the bottom-most one's, so the
  // now opaque picture never covers the layers that were between the parts
  const partIds = new Set(parts.map(l => l.id))
  const idx = doc.layers.map((l, i) => (partIds.has(l.id) ? i : -1)).filter(i => i >= 0)
  const at = own ? idx[idx.length - 1] : idx[0]
  const layers = doc.layers.flatMap((l, i) => (i === at ? [merged] : partIds.has(l.id) ? [] : [l]))
  now.addAsset(asset)
  useStore.setState({ doc: tidyGroups({ ...doc, layers }), sel: [merged.id], bgPicked: false, editing: null })
  now.commit()
  const lost = parts.some(l => l.anim) ? ' Their entrance animations were dropped.' : ''
  toast(`Merged ${parts.length} layers into one image.${lost} Ctrl+Z to undo.`)
}

/** Put the overlay into an existing group (its row picked with the group): at the group's bottom. */
export function addBackgroundToGroup(group: string) {
  const s = useStore.getState()
  if (!s.bg || s.doc.layers.some(isBaseLayer)) return
  const made = overlayToLayer(s.doc)
  if (!made.doc.layers.some(l => l.id !== made.id && inGroup(made.doc, l, group))) return
  // at the bottom of the group, and the group (and any group around it) at the bottom of the list:
  // whatever was under it stays over the overlay, so now over the group too
  const joined = made.doc.layers.map(l => (l.id === made.id ? { ...l, group } : l))
  const layers = sinkLayer(made.doc, joined, made.id)
  // the layers under the group's last one, that now sit above it
  const before = made.doc.layers.filter(l => l.id !== made.id)
  const under = before.length - (before.findLastIndex(l => inGroup(made.doc, l, group)) + 1)
  useStore.setState({ doc: tidyGroups({ ...made.doc, layers }), sel: memberIds({ ...made.doc, layers: joined }, group), bgPicked: false })
  s.commit()
  toast(under ? `The background joined the group, at the bottom. ${under === 1 ? 'The layer' : `${under} layers`} that sat under the group now ${under === 1 ? 'sits' : 'sit'} above it.` : 'The background joined the group.')
}
