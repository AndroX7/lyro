import type { Doc } from '../types'
import { commonGroup, layerChain, memberIds, parentOf, unitsIn } from './groups'
import { isBaseLayer, tidyGroups, uid } from './layers'

/**
 * Group layers (Ctrl G), nesting like Photoshop:
 *  - exactly one group's layers picked: that group goes into the new one (a parent around it);
 *  - otherwise the new group sits in the innermost group holding all of them, and takes in each
 *    picked sub-group whole (keeping its own nesting) and each other picked layer on its own.
 * The picked layers come together at the top-most one's place, or with the overlay's layer among them
 * at the bottom-most one's (the opaque overlay must never cover the layers in between).
 */
/** `wrap`: the group picked as a whole, when several have just these layers (one holding only the other) */
export function groupDoc(doc: Doc, ids: string[], name?: string, wrap?: string | null): { doc: Doc; group: string } | null {
  const picked = doc.layers.filter(l => ids.includes(l.id))
  if (!picked.length) return null
  const pickedIds = new Set(picked.map(l => l.id))
  const g = uid('G')
  const groups = { ...doc.groups, [g]: name || `Group ${Object.keys(doc.groups).length + 1}` }
  const groupParent = { ...doc.groupParent }
  const whole = (x: string) => memberIds(doc, x).every(id => pickedIds.has(id))
  const home = wrap && whole(wrap) && memberIds(doc, wrap).length === picked.length ? wrap : commonGroup(doc, picked)
  if (home && whole(home)) {
    const up = parentOf(doc, home)
    if (up) groupParent[g] = up
    groupParent[home] = g
    return { doc: tidyGroups({ ...doc, groups, groupParent }), group: g }
  }
  if (home) groupParent[g] = home
  const moved = doc.layers.map(l => {
    if (!pickedIds.has(l.id)) return l
    // the outer-most sub-group (below `home`) it is in that was picked whole moves in as it is
    const chain = layerChain(doc, l)
    const below = (home ? chain.slice(0, chain.indexOf(home)) : chain).reverse()
    const keep = below.find(whole)
    if (keep) { groupParent[keep] = g; return l }
    return { ...l, group: g }
  })
  const next = { ...doc, groups, groupParent }
  const idx = doc.layers.flatMap((l, i) => (pickedIds.has(l.id) ? [i] : []))
  const at = picked.some(isBaseLayer) ? idx[idx.length - 1] : idx[0]
  const rest = moved.filter(l => !pickedIds.has(l.id))
  const block = moved.filter(l => pickedIds.has(l.id))
  let pos = doc.layers.slice(0, at).filter(l => !pickedIds.has(l.id)).length
  // never inside another part of the group they land in: above it, or (with the overlay) below it
  const unit = unitsIn(next, rest, home).find(([a, b]) => pos > a && pos < b)
  if (unit) pos = picked.some(isBaseLayer) ? unit[1] : unit[0]
  return { doc: tidyGroups({ ...next, layers: [...rest.slice(0, pos), ...block, ...rest.slice(pos)] }), group: g }
}
