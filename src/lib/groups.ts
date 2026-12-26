import type { Doc, Layer } from '../types'

/**
 * Nested groups, like folders in Photoshop's layer panel.
 *
 * A layer names only its innermost group (`layer.group`); a group inside another names its parent in
 * `doc.groupParent` (top-level groups have no entry). A group's members are every layer below it, in
 * its sub-groups too. Every group's members sit next to each other in the layer list (`arrange` keeps
 * it so after any change), so each group is one block, and its sub-groups are blocks inside it.
 */

const MAX_DEPTH = 32

export const parentOf = (doc: Pick<Doc, 'groupParent'>, g: string): string | null => doc.groupParent?.[g] ?? null

/** a group and its ancestors, innermost first (cycles in a broken file are cut) */
export function chainOf(doc: Pick<Doc, 'groupParent'>, g: string | null): string[] {
  const out: string[] = []
  for (let x = g; x && out.length < MAX_DEPTH && !out.includes(x); x = parentOf(doc, x)) out.push(x)
  return out
}

/** the groups a layer is in, innermost first */
export const layerChain = (doc: Pick<Doc, 'groupParent'>, l: Layer) => chainOf(doc, l.group)
export const inGroup = (doc: Pick<Doc, 'groupParent'>, l: Layer, g: string) => layerChain(doc, l).includes(g)
/** every layer in a group, in its sub-groups too */
export const membersOf = (doc: Pick<Doc, 'groupParent' | 'layers'>, g: string) => doc.layers.filter(l => inGroup(doc, l, g))
export const memberIds = (doc: Pick<Doc, 'groupParent' | 'layers'>, g: string) => membersOf(doc, g).map(l => l.id)
/** how deep a group sits (0 = top level) */
export const depthOf = (doc: Pick<Doc, 'groupParent'>, g: string) => chainOf(doc, g).length - 1
/** the groups directly inside `g` (null = the top-level groups) */
export const childGroups = (doc: Pick<Doc, 'groupParent' | 'groups'>, g: string | null) => Object.keys(doc.groups).filter(x => parentOf(doc, x) === g)

/**
 * Which part of `scope` (a group, or null for the whole list) a layer belongs to: 'g:<id>' for one of
 * its sub-groups, 'l:<id>' for a layer right in it, '' for a layer outside it.
 */
export function unitKey(doc: Pick<Doc, 'groupParent'>, l: Layer, scope: string | null): string {
  const chain = layerChain(doc, l)
  const at = scope == null ? chain.length : chain.indexOf(scope)
  if (at < 0) return ''
  return at === 0 ? 'l:' + l.id : 'g:' + chain[at - 1]
}

/** [start, end) ranges of the parts of `scope` in `layers` (one per sub-group block or loose layer); outside layers are left out */
export function unitsIn(doc: Pick<Doc, 'groupParent'>, layers: Layer[], scope: string | null): [number, number, string][] {
  const out: [number, number, string][] = []
  for (let i = 0; i < layers.length;) {
    const k = unitKey(doc, layers[i], scope)
    let j = i + 1
    while (j < layers.length && unitKey(doc, layers[j], scope) === k) j++
    if (k) out.push([i, j, k])
    i = j
  }
  return out
}

/** the innermost group holding all these layers (null: none, or they span the top level) */
export function commonGroup(doc: Pick<Doc, 'groupParent'>, layers: Layer[]): string | null {
  if (!layers.length) return null
  let chain = layerChain(doc, layers[0])
  for (const l of layers.slice(1)) {
    const c = new Set(layerChain(doc, l))
    chain = chain.filter(g => c.has(g))
  }
  return chain[0] ?? null
}

/**
 * Order the list so every group is one block (its sub-groups blocks inside it). Where that already
 * holds, nothing moves; a block that got split comes together where it first appears.
 */
export function arrange(doc: Pick<Doc, 'groupParent'>, layers: Layer[], scope: string | null = null): Layer[] {
  const order: string[] = []
  const parts = new Map<string, Layer[]>()
  for (const l of layers) {
    const k = unitKey(doc, l, scope) || 'l:' + l.id
    if (!parts.has(k)) { parts.set(k, []); order.push(k) }
    parts.get(k)!.push(l)
  }
  return order.flatMap(k => (k.startsWith('g:') ? arrange(doc, parts.get(k)!, k.slice(2)) : parts.get(k)!))
}

/**
 * Move a block down to the bottom of every group around it, and those to the bottom of the list
 * (the overlay's layer joining a group: it must stay under everything). Blocks keep their own order.
 */
export function sinkLayer(doc: Pick<Doc, 'groupParent'>, layers: Layer[], id: string): Layer[] {
  const target = layers.find(l => l.id === id)
  if (!target) return layers
  const chain = [...layerChain(doc, target)].reverse()
  // how many of the target's groups (from the top level in) a layer shares: more shared, lower down
  const shared = (l: Layer) => {
    if (l.id === id) return chain.length + 1
    const c = layerChain(doc, l)
    let n = 0
    while (n < chain.length && c.includes(chain[n])) n++
    return n
  }
  return layers.map((l, i) => ({ l, i, k: shared(l) })).sort((a, b) => a.k - b.k || a.i - b.i).map(x => x.l)
}

/**
 * What a click on layer `l` picks: its outer-most group, or, when the selection already sits inside
 * a group around it (after a double-click went in), the part of that group holding `l`. Clicking
 * the picked group again keeps it (so it can be dragged).
 */
export function clickUnit(doc: Pick<Doc, 'groupParent' | 'layers'>, sel: string[], l: Layer): string[] {
  const chain = [...layerChain(doc, l)].reverse()
  let i = 0
  for (; i < chain.length; i++) {
    const m = memberIds(doc, chain[i])
    const inside = sel.length > 0 && sel.every(id => m.includes(id)) && sel.length !== m.length
    if (!inside) break
  }
  return i < chain.length ? memberIds(doc, chain[i]) : [l.id]
}

/** A double-click goes one level in: from the picked group to its part holding `l` (a sub-group, or `l`). */
export function stepIn(doc: Pick<Doc, 'groupParent' | 'layers'>, sel: string[], l: Layer): string[] {
  const chain = [...layerChain(doc, l)].reverse()
  // the deepest group around `l` that holds the whole selection
  const i = chain.findLastIndex(g => { const m = memberIds(doc, g); return sel.length > 0 && sel.every(id => m.includes(id)) })
  return i + 1 < chain.length ? memberIds(doc, chain[i + 1]) : [l.id]
}
