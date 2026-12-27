import { useStore } from '../store'
import type { ItemsLayer, SlotAdj, SlotLook } from '../types'
import { MAX_ITEM_SLOTS, SLOT_LOOK, newItemsLayer, uid } from './layers'
import { loadAsset } from './media'
import { pickFile } from './files'

/** Player's Item: adding the card, and filling its slots (pictures) and name bars. */

const toast = (m: string) => useStore.getState().showToast(m)
const PICTURES = 'image/png,image/jpeg,image/webp,image/gif,image/avif,.png,.jpg,.jpeg,.webp,.gif,.avif'

const current = (id: string) => {
  const l = useStore.getState().doc.layers.find(x => x.id === id)
  return l?.kind === 'items' ? l : null
}

/** the height that suits a layout at a width */
export const itemsHeightFor = (layout: ItemsLayer['layout'], w: number) => Math.round(w * (layout === 'bar' ? 0.15 : 0.535))

/** Add a Player's Item, sized for the canvas (the bar almost its whole width, near the bottom) and centred. */
export function addItemsCard() {
  const s = useStore.getState()
  if (!s.bg) return toast('Import an overlay (or make a blank canvas) first.')
  const { width: W, height: H } = s.doc
  const w = Math.round(Math.min(W * 0.92, H * 1.65)), h = itemsHeightFor('bar', w)
  const l = newItemsLayer({ w, h, y: Math.round(H - h - H * 0.03) }, s.doc.layers.length)
  s.insertLayers([l], {})
  toast("Player's Item added (faint: it is off screen until you press Show). Double-click a slot to pick its picture; Show is in its inspector and the Replace tab.")
}

/** Pick a picture for a player's slot ('pic') or their item's ('gear'). */
export async function pickItemsSlot(id: string, part: 'pic' | 'gear', i: number) {
  const f = await pickFile(PICTURES)
  if (!f) return
  try {
    const asset = await loadAsset(f, f.name, uid('A'))
    const l = current(id)
    if (!l) return
    const s = useStore.getState()
    s.addAsset(asset)
    const key = part === 'pic' ? 'pics' : 'gear'
    const list = [...l[key]]
    list[i] = asset.id
    s.setLayer(id, { [key]: list })
    s.commit()
  } catch (e) {
    toast(e instanceof Error ? e.message : 'That picture could not be read.')
  }
}

/** Empty a slot. */
export function clearItemsSlot(id: string, part: 'pic' | 'gear', i: number) {
  const l = current(id)
  if (!l) return
  const key = part === 'pic' ? 'pics' : 'gear'
  const list = [...l[key]]
  list[i] = ''
  useStore.getState().setLayer(id, { [key]: list })
  useStore.getState().commit()
}

/** A player's name (commit when done typing). */
/** A slot's picture look: glow, outline, looping effect (like any picture's). */
export function setSlotLook(id: string, part: 'pic' | 'gear', i: number, patch: Partial<SlotLook>, commit = false) {
  const l = current(id)
  if (!l) return
  const key = part === 'pic' ? 'picLook' : 'gearLook'
  const list = Array.from({ length: MAX_ITEM_SLOTS }, (_, j) => l[key]?.[j] ?? null)
  list[i] = { ...(list[i] ?? SLOT_LOOK), ...patch }
  useStore.getState().setLayer(id, { [key]: list })
  if (commit) useStore.getState().commit()
}

export function setItemsName(id: string, i: number, name: string, commit = false) {
  const l = current(id)
  if (!l) return
  const tags = [...l.tags]
  tags[i] = name
  useStore.getState().setLayer(id, { tags })
  if (commit) useStore.getState().commit()
}

/** Colour sets: the reference's blues and purple, and a few others. */
export const ITEMS_PRESETS: { name: string; patch: Partial<ItemsLayer> }[] = [
  { name: 'Frost', patch: { panelC: '#0d2a6b', edgeC: '#2fd4ff', accentC: '#a24cff', barC: '#8fd0ff', inkC: '#0a1f4d' } },
  { name: 'Inferno', patch: { panelC: '#3b0d0d', edgeC: '#ffb02e', accentC: '#ff3b1f', barC: '#ffd48a', inkC: '#3b0d0d' } },
  { name: 'Toxic', patch: { panelC: '#0d3324', edgeC: '#7dff6a', accentC: '#13c4a3', barC: '#c9ffb8', inkC: '#0d3324' } },
  { name: 'Royal', patch: { panelC: '#2a1050', edgeC: '#f5c542', accentC: '#e040fb', barC: '#ffe59a', inkC: '#2a1050' } },
  { name: 'Mono', patch: { panelC: '#1b1d22', edgeC: '#e8e8e8', accentC: '#8a8f99', barC: '#f2f2f2', inkC: '#1b1d22' } },
]

export const itemSlotsMax = MAX_ITEM_SLOTS

/** Show it: it flies in from its side, stays its time (or until Hide), then sinks back. Live in OBS too. */
export function showItems(id: string) {
  const l = current(id)
  if (!l) return
  useStore.getState().setLayer(id, { pop: { ...l.pop, cue: l.pop.cue + 1 } })
  useStore.getState().commit()
}

/** Hide it now: it sinks back out the way it came. */
export function hideItems(id: string) {
  const l = current(id)
  if (!l) return
  useStore.getState().setLayer(id, { pop: { ...l.pop, hideCue: l.pop.hideCue + 1 } })
  useStore.getState().commit()
}

/** Where it flies in from, how fast, how long it stays (no commit while a slider moves). */
export function setItemsPop(id: string, patch: Partial<ItemsLayer['pop']>, commit = false) {
  const l = current(id)
  if (!l) return
  useStore.getState().setLayer(id, { pop: { ...l.pop, ...patch } })
  if (commit) useStore.getState().commit()
}

/** A picture's zoom / offset in its slot (no commit while dragging or wheeling). */
export function setSlotAdj(id: string, part: 'pic' | 'gear', i: number, patch: Partial<SlotAdj>, commit = false) {
  const l = current(id)
  if (!l) return
  const key = part === 'pic' ? 'picAdj' : 'gearAdj'
  const list = Array.from({ length: MAX_ITEM_SLOTS }, (_, j) => l[key]?.[j] ?? { z: 1, x: 0, y: 0 })
  const a = { ...list[i], ...patch }
  const size = (v: number | undefined) => Math.min(6, Math.max(0.1, v ?? a.z))
  // out of the card it may go further (half a slot past any edge)
  const lim = a.out ? 2 : 1
  list[i] = { z: Math.min(6, Math.max(0.1, a.z)), x: Math.min(lim, Math.max(-lim, a.x)), y: Math.min(lim, Math.max(-lim, a.y)), w: size(a.w), h: size(a.h), ...(a.out ? { out: true } : {}) }
  useStore.getState().setLayer(id, { [key]: list })
  if (commit) useStore.getState().commit()
}

/** Back to fitting its slot. */
export const resetSlotAdj = (id: string, part: 'pic' | 'gear', i: number) => setSlotAdj(id, part, i, { z: 1, x: 0, y: 0, w: 1, h: 1, out: false }, true)
