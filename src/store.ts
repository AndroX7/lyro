import { create } from 'zustand'
import type { Asset, Background, CustomFont, Doc, ExportFormat, FrameLayer, GroupFx, ImageLayer, Layer, LayerPatch, TextLayer, Tool } from './types'
import { cloneLayer, layerUnits, newFrameLayer, newImageLayer, newTextLayer, tidyGroups, uid } from './lib/layers'
import { layerX, layerY } from './lib/geometry'
import { disposeBackground, isAnimated } from './lib/background'
import { disposeAsset } from './lib/media'
import type { ReduceRequest } from './lib/reduce'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export const emptyDoc = (): Doc => ({ name: 'Untitled overlay', width: 1920, height: 1080, layers: [], groups: {}, bgKey: null, groupFx: {} })

interface State {
  doc: Doc
  bg: Background | null
  /** image binaries for image layers, keyed by assetId (not part of undo history) */
  assets: Record<string, Asset>
  fonts: CustomFont[]
  /** selected layer ids (a selected group = all of its members) */
  sel: string[]
  /** show the group's settings even when it holds a single layer (cleared on any other selection) */
  inspectGroup: string | null
  /** text layer being typed in, or frame whose image is being repositioned */
  editing: string | null
  tool: Tool
  zoom: number | null
  checker: boolean
  resultOpen: boolean
  /** playhead for animated overlays, in seconds */
  playhead: number
  playing: boolean
  /** performance.now() when the animation preview started; null = editor shows the finished state */
  animStart: number | null
  /** true: the preview repeats until stopped (toolbar Play); false: it plays once */
  animLoop: boolean
  /** groups replaying on their own in the editor: group id → performance.now() at replay */
  groupReplay: Record<string, number>
  resetOpen: boolean
  /** the "create bracket" dialog */
  bracketOpen: boolean
  /** a big file waiting for the "reduce before import" choice */
  reduceReq: ReduceRequest | null
  exportFormat: ExportFormat
  /** colour semi-transparent edges are blended with when exporting GIF */
  gifMatte: string
  hydrated: boolean
  save: SaveState
  toast: { msg: string; id: number } | null

  past: string[]
  future: string[]
  lastSnap: string
  /** the doc object as of the last commit / undo / redo: a different object means unsaved-to-history edits */
  committedDoc: Doc

  setLayer: (id: string, patch: LayerPatch) => void
  /** replace layers by id (no commit) */
  putLayers: (layers: Layer[]) => void
  setDocName: (name: string) => void
  commit: () => void
  undo: () => void
  redo: () => void
  resetHistory: () => void

  select: (ids: string | string[] | null) => void
  /** add the ids to the selection, or remove them if they are all selected already */
  toggleSelect: (ids: string[]) => void
  setEditing: (id: string | null) => void
  setTool: (t: Tool) => void
  setZoom: (z: number | null) => void
  toggleChecker: () => void
  setResultOpen: (open: boolean) => void
  setPlayhead: (t: number) => void
  setPlaying: (p: boolean) => void
  setAnimPreview: (on: boolean, loop?: boolean) => void
  /** replay one group's animations in the editor (and stop it when `on` is false) */
  setGroupReplay: (group: string, on: boolean) => void
  setResetOpen: (open: boolean) => void
  setBracketOpen: (open: boolean) => void
  setReduceReq: (req: ReduceRequest | null) => void
  /** remove every text and image layer but keep the overlay (undoable) */
  clearLayers: () => void
  setExportFormat: (f: ExportFormat) => void
  setGifMatte: (c: string) => void

  addTextLayer: (patch?: Partial<TextLayer>) => TextLayer
  /** `center`: drop point the image should be centred on */
  addImageLayer: (asset: Asset, center?: { x: number; y: number }) => ImageLayer
  addFrameLayer: (patch?: Partial<FrameLayer>) => FrameLayer
  /** put layers (and their groups, with their animation) on top of the stack and select them */
  insertLayers: (layers: Layer[], groups: Record<string, string>, fx?: Record<string, GroupFx>) => void
  addAsset: (asset: Asset) => void
  removeLayers: (ids: string[]) => void
  duplicateLayers: (ids: string[]) => void
  /** move a layer up/down; inside a group it stays inside, otherwise it jumps over whole groups */
  moveLayer: (id: string, dir: -1 | 1) => void
  moveGroup: (group: string, dir: -1 | 1) => void
  nudge: (ids: string[], dx: number, dy: number) => void
  /** group the layers (they are moved next to each other, at the top-most one's place); returns the group id. One layer is allowed. */
  groupLayers: (ids: string[], name?: string) => string | null
  ungroup: (group: string) => void
  renameGroup: (group: string, name: string) => void
  /** set a group's animation / loop (no commit) */
  setGroupFx: (group: string, fx: GroupFx | null) => void

  setBackground: (bg: Background | null) => void
  setFonts: (fonts: CustomFont[]) => void
  replaceProject: (doc: Doc, bg: Background | null, fonts: CustomFont[], assets: Record<string, Asset>) => void
  showToast: (msg: string) => void
}

const snap = (d: Doc) => JSON.stringify(d)
const mapLayers = (doc: Doc, fn: (l: Layer) => Layer): Doc => ({ ...doc, layers: doc.layers.map(fn) })
const keepSel = (doc: Doc, sel: string[]) => sel.filter(id => doc.layers.some(l => l.id === id))
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id))

/** Swap the unit holding index `i` with the neighbouring unit in direction `dir`. */
function swapUnit(layers: Layer[], i: number, dir: -1 | 1): Layer[] {
  const units = layerUnits(layers)
  const u = units.findIndex(([a, b]) => i >= a && i < b)
  const v = u + dir
  if (u < 0 || v < 0 || v >= units.length) return layers
  const [first, second] = dir < 0 ? [units[u], units[v]] : [units[v], units[u]]
  return [...layers.slice(0, Math.min(first[0], second[0])), ...layers.slice(first[0], first[1]), ...layers.slice(second[0], second[1]), ...layers.slice(Math.max(first[1], second[1]))]
}

export const useStore = create<State>((set, get) => ({
  doc: emptyDoc(),
  bg: null,
  assets: {},
  fonts: [],
  sel: [],
  inspectGroup: null,
  editing: null,
  tool: 'select',
  zoom: null,
  checker: true,
  resultOpen: false,
  playhead: 0,
  playing: false,
  animStart: null,
  animLoop: false,
  groupReplay: {},
  resetOpen: false,
  bracketOpen: false,
  reduceReq: null,
  exportFormat: 'png',
  gifMatte: '#000000',
  hydrated: false,
  save: 'idle',
  toast: null,
  past: [],
  future: [],
  lastSnap: snap(emptyDoc()),
  committedDoc: emptyDoc(),

  setLayer: (id, patch) => set(s => ({ doc: mapLayers(s.doc, l => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) })),
  putLayers: layers => {
    const byId = new Map(layers.map(l => [l.id, l]))
    set(s => ({ doc: mapLayers(s.doc, l => byId.get(l.id) ?? l) }))
  },
  setDocName: name => set(s => ({ doc: { ...s.doc, name } })),

  commit: () => {
    const s = get()
    const now = snap(s.doc)
    if (now === s.lastSnap) { if (s.committedDoc !== s.doc) set({ committedDoc: s.doc }); return }
    set({ past: [...s.past, s.lastSnap].slice(-200), future: [], lastSnap: now, committedDoc: s.doc })
  },
  undo: () => {
    get().commit()
    const s = get()
    const prev = s.past.at(-1)
    if (!prev) return
    const doc: Doc = JSON.parse(prev)
    set({
      doc, past: s.past.slice(0, -1), future: [s.lastSnap, ...s.future], lastSnap: prev, committedDoc: doc, editing: null,
      sel: keepSel(doc, s.sel),
    })
  },
  redo: () => {
    const s = get()
    const next = s.future[0]
    if (!next) return
    const doc: Doc = JSON.parse(next)
    set({
      doc, past: [...s.past, s.lastSnap], future: s.future.slice(1), lastSnap: next, committedDoc: doc, editing: null,
      sel: keepSel(doc, s.sel),
    })
  },
  resetHistory: () => set(s => ({ past: [], future: [], lastSnap: snap(s.doc), committedDoc: s.doc })),

  select: ids => set(s => {
    const sel = ids == null ? [] : typeof ids === 'string' ? [ids] : ids
    if (sameIds(sel, s.sel)) return s
    return { sel, inspectGroup: null, editing: s.editing && sel.length === 1 && sel[0] === s.editing ? s.editing : null }
  }),
  toggleSelect: ids => set(s => ({
    inspectGroup: null,
    sel: ids.every(id => s.sel.includes(id)) ? s.sel.filter(id => !ids.includes(id)) : [...s.sel, ...ids.filter(id => !s.sel.includes(id))],
    editing: null,
  })),
  setEditing: id => set({ editing: id }),
  setTool: tool => set({ tool }),
  setZoom: zoom => set({ zoom }),
  toggleChecker: () => set(s => ({ checker: !s.checker })),
  setResultOpen: resultOpen => set(s => ({ resultOpen, editing: null, playing: resultOpen ? false : s.playing, animStart: resultOpen ? null : s.animStart, groupReplay: resultOpen ? {} : s.groupReplay })),
  setPlayhead: playhead => set({ playhead }),
  setPlaying: playing => set({ playing }),
  setAnimPreview: (on, loop = false) => set({ animStart: on ? performance.now() : null, animLoop: on && loop, groupReplay: {} }),
  setGroupReplay: (group, on) => set(s => {
    const groupReplay = { ...s.groupReplay }
    if (on) groupReplay[group] = performance.now()
    else delete groupReplay[group]
    return { groupReplay }
  }),
  setResetOpen: resetOpen => set({ resetOpen, editing: null }),
  setBracketOpen: bracketOpen => set({ bracketOpen, editing: null }),
  setReduceReq: reduceReq => set({ reduceReq }),
  clearLayers: () => {
    set(s => ({ doc: { ...s.doc, layers: [], groups: {} }, sel: [], editing: null, tool: 'select' }))
    get().commit()
  },
  setExportFormat: exportFormat => set({ exportFormat }),
  setGifMatte: gifMatte => set({ gifMatte }),

  addTextLayer: patch => {
    const s = get()
    const l = newTextLayer(patch ?? {}, s.doc.layers.length)
    set({ doc: { ...s.doc, layers: [l, ...s.doc.layers] }, sel: [l.id] })
    get().commit()
    return l
  },
  addImageLayer: (asset, center) => {
    get().addAsset(asset)
    const s = get()
    const { naturalWidth: nw, naturalHeight: nh } = asset.img
    // Native size, but never larger than half the canvas on either side.
    const k = Math.min(1, (s.doc.width * 0.5) / nw, (s.doc.height * 0.5) / nh)
    const l = newImageLayer({
      name: asset.name.replace(/\.[^.]+$/, '') || 'Image',
      w: Math.max(1, Math.round(nw * k)), h: Math.max(1, Math.round(nh * k)),
      assetId: asset.id,
    }, s.doc.layers.length)
    if (center) { l.x = Math.round(center.x - l.w / 2); l.y = Math.round(center.y - l.h / 2) }
    set({ doc: { ...s.doc, layers: [l, ...s.doc.layers] }, sel: [l.id], tool: 'select' })
    get().commit()
    return l
  },
  addFrameLayer: patch => {
    const s = get()
    const side = Math.round(Math.min(s.doc.width, s.doc.height) / 3)
    const l = newFrameLayer({ w: side, h: side, ...patch }, s.doc.layers.length)
    set({ doc: { ...s.doc, layers: [l, ...s.doc.layers] }, sel: [l.id], tool: 'select' })
    get().commit()
    return l
  },
  insertLayers: (layers, groups, fx = {}) => {
    set(s => ({ doc: tidyGroups({ ...s.doc, layers: [...layers, ...s.doc.layers], groups: { ...s.doc.groups, ...groups }, groupFx: { ...s.doc.groupFx, ...fx } }), sel: layers.map(l => l.id), editing: null, tool: 'select' }))
    get().commit()
  },
  addAsset: asset => set(s => ({ assets: { ...s.assets, [asset.id]: asset } })),
  removeLayers: ids => {
    // a generator's icon and number go together: removing one removes its partner
    const links = new Set(get().doc.layers.filter(l => ids.includes(l.id) && l.link).map(l => l.link))
    if (links.size) ids = [...ids, ...get().doc.layers.filter(l => l.link && links.has(l.link)).map(l => l.id)]
    set(s => ({ doc: tidyGroups({ ...s.doc, layers: s.doc.layers.filter(l => !ids.includes(l.id)) }), sel: s.sel.filter(id => !ids.includes(id)), editing: null }))
    get().commit()
  },
  duplicateLayers: ids => {
    const s = get()
    const { width: W, height: H } = s.doc
    const picked = s.doc.layers.filter(l => ids.includes(l.id))
    if (!picked.length) return
    // a whole group copied gets a group of its own; a single member copy stays in its group
    const whole = new Set(Object.keys(s.doc.groups).filter(g => s.doc.layers.every(l => l.group !== g || ids.includes(l.id))))
    const newGroup = new Map([...whole].map(g => [g, uid('G')]))
    const groups = { ...s.doc.groups }
    const groupFx = { ...s.doc.groupFx }
    for (const [g, n] of newGroup) {
      groups[n] = `${s.doc.groups[g]} copy`
      if (s.doc.groupFx[g]) groupFx[n] = s.doc.groupFx[g]
    }
    // a copied generator (icon and number together) gets a link of its own; a lone copied half becomes a plain layer
    const relink = new Map<string, string | undefined>()
    for (const l of picked) if (l.link && !relink.has(l.link)) {
      const both = s.doc.layers.filter(x => x.link === l.link).every(x => ids.includes(x.id))
      relink.set(l.link, both ? uid('K') : undefined)
    }
    const copies = picked.map(l => cloneLayer(l, {
      link: l.link ? relink.get(l.link) : undefined,
      name: picked.length === 1 ? `${l.name} copy` : l.name, x: layerX(l, W) + 24, y: layerY(l, H) + 24, locked: false,
      // a lone copy stays in its group; copied parts of a group become loose layers
      group: (l.group && newGroup.get(l.group)) || (picked.length === 1 ? l.group : null),
    }))
    // copies go right above the top-most original (a lone copy inside its group, otherwise above that whole unit)
    const at = s.doc.layers.findIndex(l => ids.includes(l.id))
    const layers = [...s.doc.layers]
    layers.splice(picked.length === 1 ? at : layerUnits(layers).find(([a, b]) => at >= a && at < b)![0], 0, ...copies)
    set({ doc: tidyGroups({ ...s.doc, layers, groups, groupFx }), sel: copies.map(c => c.id), editing: null })
    get().commit()
  },
  moveLayer: (id, dir) => {
    const s = get()
    const layers = s.doc.layers
    const i = layers.findIndex(l => l.id === id)
    if (i < 0) return
    const g = layers[i].group
    let next: Layer[]
    if (g) {
      const j = i + dir
      if (j < 0 || j >= layers.length || layers[j].group !== g) return
      next = [...layers];
      [next[i], next[j]] = [next[j], next[i]]
    } else next = swapUnit(layers, i, dir)
    if (next === layers) return
    set({ doc: { ...s.doc, layers: next } })
    get().commit()
  },
  moveGroup: (group, dir) => {
    const s = get()
    const i = s.doc.layers.findIndex(l => l.group === group)
    const next = i < 0 ? s.doc.layers : swapUnit(s.doc.layers, i, dir)
    if (next === s.doc.layers) return
    set({ doc: { ...s.doc, layers: next } })
    get().commit()
  },
  nudge: (ids, dx, dy) => {
    const { doc } = get()
    set({ doc: mapLayers(doc, l => (ids.includes(l.id) && !l.locked ? { ...l, x: layerX(l, doc.width) + dx, y: layerY(l, doc.height) + dy } : l)) })
  },
  groupLayers: (ids, name) => {
    const s = get()
    const picked = s.doc.layers.filter(l => ids.includes(l.id))
    if (!picked.length) return null
    const g = uid('G')
    const at = s.doc.layers.findIndex(l => ids.includes(l.id))
    const rest = s.doc.layers.filter(l => !ids.includes(l.id))
    // where the top-most picked layer was, counted in the remaining list
    const pos = s.doc.layers.slice(0, at).filter(l => !ids.includes(l.id)).length
    // never land inside another group's block
    const unit = layerUnits(rest).find(([a, b]) => pos > a && pos < b)
    const insertAt = unit ? unit[0] : pos
    const members = picked.map(l => ({ ...l, group: g }))
    const n = Object.keys(s.doc.groups).length + 1
    set({ doc: tidyGroups({ ...s.doc, layers: [...rest.slice(0, insertAt), ...members, ...rest.slice(insertAt)], groups: { ...s.doc.groups, [g]: name || `Group ${n}` } }), sel: members.map(l => l.id) })
    get().commit()
    return g
  },
  ungroup: group => {
    set(s => ({ doc: tidyGroups(mapLayers(s.doc, l => (l.group === group ? { ...l, group: null } : l))) }))
    get().commit()
  },
  renameGroup: (group, name) => set(s => ({ doc: { ...s.doc, groups: { ...s.doc.groups, [group]: name } } })),
  setGroupFx: (group, fx) => set(s => {
    const groupFx = { ...s.doc.groupFx }
    if (fx && (fx.anim || fx.loop != null)) groupFx[group] = fx
    else delete groupFx[group]
    return { doc: { ...s.doc, groupFx } }
  }),

  setBackground: bg => {
    const prev = get().bg
    if (prev && prev !== bg) disposeBackground(prev)
    set(s => ({
      bg, doc: bg ? { ...s.doc, width: bg.width, height: bg.height } : s.doc, zoom: null,
      playhead: 0, playing: isAnimated(bg), exportFormat: isAnimated(bg) ? (s.exportFormat === 'png' ? 'mp4' : s.exportFormat) : 'png',
    }))
    get().commit()
  },
  setFonts: fonts => set({ fonts }),
  replaceProject: (doc, bg, fonts, assets) => {
    const prev = get()
    if (prev.bg && prev.bg !== bg) disposeBackground(prev.bg)
    for (const a of Object.values(prev.assets)) if (assets[a.id] !== a) disposeAsset(a)
    set({ doc, bg, fonts, assets, sel: [], editing: null, zoom: null, tool: 'select', playhead: 0, playing: isAnimated(bg), exportFormat: isAnimated(bg) ? 'mp4' : 'png' })
    get().resetHistory()
  },
  showToast: msg => set({ toast: { msg, id: Date.now() } }),
}))

/** the selected layer when exactly one is selected */
export const selectedLayer = (s: Pick<State, 'doc' | 'sel'>) => (s.sel.length === 1 ? s.doc.layers.find(l => l.id === s.sel[0]) ?? null : null)

/** ids of a whole group */
export const groupMembers = (doc: Doc, group: string) => doc.layers.filter(l => l.group === group).map(l => l.id)

/** the group that is selected as a whole, if the selection is exactly one group */
export function selectedGroup(s: Pick<State, 'doc' | 'sel'>): string | null {
  const first = s.doc.layers.find(l => l.id === s.sel[0])
  const g = first?.group
  if (!g) return null
  return sameIds(s.sel, groupMembers(s.doc, g)) ? g : null
}
