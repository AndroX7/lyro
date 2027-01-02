import { useMemo } from 'react'
import { create } from 'zustand'
import type { Asset, Background, CustomFont, Doc, ExportFormat, FrameLayer, ShapeLayer, GroupFx, ImageLayer, Layer, LayerPatch, LiveOutput, ParkedSlide, SlideRole, TFile, TextLayer, Tool, TransitionPreset } from './types'
import { cloneLayer, isBaseLayer, isBgLayer, newFrameLayer, newImageLayer, newShapeLayer, newTextLayer, overlayToLayer, tidyGroups, uid } from './lib/layers'
import { layerX, layerY } from './lib/geometry'
import { commonGroup, inGroup, layerChain, memberIds, parentOf, unitsIn } from './lib/groups'
import { groupDoc } from './lib/grouping'
import { disposeBackground, isAnimated } from './lib/background'
import { disposeAsset } from './lib/media'
import type { ReduceRequest } from './lib/reduce'
import { DEFAULT_TRANSITION, defaultPresets } from './lib/transitions'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export const emptyDoc = (): Doc => ({ name: 'Untitled overlay', width: 1920, height: 1080, layers: [], groups: {}, bgKey: null, groupFx: {} })

/** a slide as stored aside, with a fresh history */
export function parkedSlide(doc: Doc, bg: Background | null, patch: Partial<ParkedSlide> = {}): ParkedSlide {
  return { id: uid('S'), role: 'slide', output: '', transIn: null, transOut: null, doc, bg, past: [], future: [], lastSnap: JSON.stringify(doc), committedDoc: doc, ...patch }
}

/** What a whole deck is made of (for loading, saving and publishing). */
export interface DeckData {
  name: string
  slides: ParkedSlide[]
  /** slide opened in the editor */
  slideId: string
  transitions: TransitionPreset[]
  defaultTransition: string
  tfiles: Record<string, TFile>
  /** extra live links (the main one is implicit) */
  outputs: LiveOutput[]
  /** the slide on air on each link (at most one per link) */
  onAir: string[]
}

interface State {
  /** project (deck) name: names the live link and saved files */
  deckName: string
  /** every slide in order; the entry for `slideId` is out of date: its doc / bg / history live in the fields below */
  slides: ParkedSlide[]
  /** the slide being edited */
  slideId: string
  transitions: TransitionPreset[]
  /** preset used when neither the take nor the slide picks one */
  defaultTransition: string
  /** files used by transitions (stinger videos, luma pictures, sounds) */
  tfiles: Record<string, TFile>
  /** extra live links, besides the project's main one (output '') */
  outputs: LiveOutput[]
  /** the slides on air in OBS (program): at most one per live link */
  onAir: string[]
  /** transition picked for the next take; null = the slide's own / the deck default */
  takeTransition: string | null
  transitionsOpen: boolean
  doc: Doc
  bg: Background | null
  /** image binaries for image layers, keyed by assetId (not part of undo history) */
  assets: Record<string, Asset>
  fonts: CustomFont[]
  /** selected layer ids (a selected group = all of its members) */
  sel: string[]
  /** the overlay's row in the layer list is picked (with or without layers): grouping / merging turns it into a layer */
  bgPicked: boolean
  /** show the group's settings even when it holds a single layer (cleared on any other selection) */
  inspectGroup: string | null
  /** text layer being typed in, or frame whose image is being repositioned */
  editing: string | null
  tool: Tool
  zoom: number | null
  /** green screens shown on the stage for editing: whose ('bg' or a layer id) and which one has its corners out */
  screenEdit: { owner: string; active: number | null } | null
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
  /** the "generate table" dialog */
  tableOpen: boolean
  /** the ads popup (create the ad break, or edit its ads) */
  adsOpen: boolean
  /** the season & effects popup (Replace tab › Start) */
  fxOpen: boolean
  /** a Player's Item slot whose picture is being moved / zoomed on the canvas */
  itemsEdit: { id: string; part: 'pic' | 'gear'; i: number } | null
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
  /** pick the overlay's row: alone, or added to / taken from the selection */
  pickBackground: (add: boolean) => void
  setEditing: (id: string | null) => void
  setTool: (t: Tool) => void
  setZoom: (z: number | null) => void
  setScreenEdit: (e: { owner: string; active: number | null } | null) => void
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
  addShapeLayer: (patch?: Partial<ShapeLayer>) => ShapeLayer
  /** put layers (and their groups, with their animation) on top of the stack and select them */
  insertLayers: (layers: Layer[], groups: Record<string, string>, fx?: Record<string, GroupFx>, parents?: Record<string, string>) => void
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

  setDeckName: (name: string) => void
  /** open another slide in the editor (the current one is parked with its history) */
  switchSlide: (id: string) => void
  /** insert after the edited slide and open it */
  addSlide: (slide: ParkedSlide) => void
  removeSlide: (id: string) => void
  moveSlide: (id: string, dir: -1 | 1) => void
  setSlideMeta: (id: string, patch: { transIn?: string | null; transOut?: string | null; role?: SlideRole }) => void
  /** move a slide to another live link ('' = the main one); it leaves the air of the one it was on */
  setSlideOutput: (id: string, output: string) => void
  /** a new, still empty live link (dropped again if no slide ends up on it) */
  addOutput: () => string
  renameSlide: (id: string, name: string) => void
  setTransitions: (list: TransitionPreset[]) => void
  updateTransition: (id: string, patch: Partial<TransitionPreset>) => void
  setDefaultTransition: (id: string) => void
  addTFile: (f: TFile) => void
  /** put a slide on air on its link (whatever was on air there leaves it) */
  setOnAir: (id: string) => void
  setTakeTransition: (id: string | null) => void
  setTransitionsOpen: (open: boolean) => void
  replaceDeck: (deck: DeckData, fonts: CustomFont[], assets: Record<string, Asset>) => void
}

const snap = (d: Doc) => JSON.stringify(d)
const mapLayers = (doc: Doc, fn: (l: Layer) => Layer): Doc => ({ ...doc, layers: doc.layers.map(fn) })
const keepSel = (doc: Doc, sel: string[]) => sel.filter(id => doc.layers.some(l => l.id === id))
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id))

/** Swap the unit holding index `i` with the neighbouring unit in direction `dir`. */
/**
 * Swap the part of `scope` (a sub-group block or a loose layer) holding index i with its neighbour
 * above (-1) or below (1) in the same scope; the list is unchanged when there is none.
 */
function swapUnit(doc: Doc, i: number, dir: -1 | 1, scope: string | null): Layer[] {
  const layers = doc.layers
  const units = unitsIn(doc, layers, scope)
  const u = units.findIndex(([a, b]) => i >= a && i < b)
  const v = u + dir
  // the neighbour must touch it: a part of the same scope, not something outside it
  if (u < 0 || v < 0 || v >= units.length || (dir < 0 ? units[v][1] !== units[u][0] : units[v][0] !== units[u][1])) return layers
  const [first, second] = dir < 0 ? [units[u], units[v]] : [units[v], units[u]]
  return [...layers.slice(0, Math.min(first[0], second[0])), ...layers.slice(first[0], first[1]), ...layers.slice(second[0], second[1]), ...layers.slice(Math.max(first[1], second[1]))]
}

const firstSlide = parkedSlide(emptyDoc(), null, { id: 'S-first' })

export const useStore = create<State>((set, get) => ({
  deckName: 'Untitled overlay',
  slides: [firstSlide],
  slideId: firstSlide.id,
  transitions: defaultPresets(),
  defaultTransition: DEFAULT_TRANSITION,
  tfiles: {},
  outputs: [],
  onAir: [],
  takeTransition: null,
  transitionsOpen: false,
  doc: emptyDoc(),
  bg: null,
  assets: {},
  fonts: [],
  sel: [],
  bgPicked: false,
  inspectGroup: null,
  editing: null,
  tool: 'select',
  zoom: null,
  screenEdit: null,
  checker: true,
  resultOpen: false,
  playhead: 0,
  playing: false,
  animStart: null,
  animLoop: false,
  groupReplay: {},
  resetOpen: false,
  bracketOpen: false,
  tableOpen: false,
  adsOpen: false,
  fxOpen: false,
  itemsEdit: null,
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
    if (sameIds(sel, s.sel) && !s.bgPicked) return s
    return { sel, bgPicked: false, inspectGroup: null, editing: s.editing && sel.length === 1 && sel[0] === s.editing ? s.editing : null }
  }),
  pickBackground: add => set(s => (add ? { bgPicked: !s.bgPicked, inspectGroup: null, editing: null } : { bgPicked: true, sel: [], inspectGroup: null, editing: null })),
  toggleSelect: ids => set(s => ({
    inspectGroup: null,
    sel: ids.every(id => s.sel.includes(id)) ? s.sel.filter(id => !ids.includes(id)) : [...s.sel, ...ids.filter(id => !s.sel.includes(id))],
    editing: null,
  })),
  setEditing: id => set({ editing: id }),
  setTool: tool => set({ tool }),
  setZoom: zoom => set({ zoom }),
  setScreenEdit: screenEdit => set({ screenEdit }),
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
  addShapeLayer: patch => {
    const s = get()
    const l = newShapeLayer(patch ?? {}, s.doc.layers.length)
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
  insertLayers: (layers, groups, fx = {}, parents = {}) => {
    set(s => ({ doc: tidyGroups({ ...s.doc, layers: [...layers, ...s.doc.layers], groups: { ...s.doc.groups, ...groups }, groupFx: { ...s.doc.groupFx, ...fx }, groupParent: { ...s.doc.groupParent, ...parents } }), sel: layers.map(l => l.id), editing: null, tool: 'select' }))
    get().commit()
  },
  addAsset: asset => set(s => ({ assets: { ...s.assets, [asset.id]: asset } })),
  removeLayers: ids => {
    // a generator's icon and number go together: removing one removes its partner
    const links = new Set(get().doc.layers.filter(l => ids.includes(l.id) && l.link).map(l => l.link))
    if (links.size) ids = [...ids, ...get().doc.layers.filter(l => l.link && links.has(l.link)).map(l => l.id)]
    // a carousel's texts go with it
    const gone = ids
    ids = [...ids, ...get().doc.layers.filter(l => l.kind === 'text' && l.car && gone.includes(l.car.id)).map(l => l.id)]
    set(s => ({ doc: tidyGroups({ ...s.doc, layers: s.doc.layers.filter(l => !ids.includes(l.id)) }), sel: s.sel.filter(id => !ids.includes(id)), editing: null }))
    get().commit()
  },
  duplicateLayers: ids => {
    const s = get()
    const { width: W, height: H } = s.doc
    // a carousel is copied with its texts
    const asked = ids
    ids = [...ids, ...s.doc.layers.filter(l => l.kind === 'text' && l.car && asked.includes(l.car.id) && !asked.includes(l.id)).map(l => l.id)]
    const picked = s.doc.layers.filter(l => ids.includes(l.id))
    if (!picked.length) return
    // a whole group copied gets a group of its own (sub-groups too, nested the same way); the copies
    // stay in the group that holds all the originals (a lone copy stays in its group)
    const whole = new Set(Object.keys(s.doc.groups).filter(g => memberIds(s.doc, g).every(id => ids.includes(id))))
    const newGroup = new Map([...whole].map(g => [g, uid('G')]))
    const home = commonGroup(s.doc, picked)
    const groups = { ...s.doc.groups }
    const groupFx = { ...s.doc.groupFx }
    const groupParent = { ...s.doc.groupParent }
    for (const [g, n] of newGroup) {
      // only the outer copied groups get " copy"
      const up = parentOf(s.doc, g)
      groups[n] = up && newGroup.has(up) ? s.doc.groups[g] : `${s.doc.groups[g]} copy`
      if (s.doc.groupFx[g]) groupFx[n] = s.doc.groupFx[g]
      const parent = up && newGroup.has(up) ? newGroup.get(up)! : home && home !== g ? home : null
      if (parent) groupParent[n] = parent
    }
    // a copied generator (icon and number together) gets a link of its own; a lone copied half becomes a plain layer
    const relink = new Map<string, string | undefined>()
    for (const l of picked) if (l.link && !relink.has(l.link)) {
      const both = s.doc.layers.filter(x => x.link === l.link).every(x => ids.includes(x.id))
      relink.set(l.link, both ? uid('K') : undefined)
    }
    // a copied split bracket (both halves) gets a split of its own; a lone copied half is a bracket of its own
    const resplit = new Map<string, string>()
    for (const l of picked) if (l.kind === 'bracket' && l.split && !resplit.has(l.split)) {
      const both = s.doc.layers.filter(x => x.kind === 'bracket' && x.split === l.split).every(x => ids.includes(x.id))
      resplit.set(l.split, both ? uid('S') : '')
    }
    const copies = picked.map(l => cloneLayer(l, {
      ...(l.kind === 'bracket' && l.split ? { split: resplit.get(l.split) ?? '' } : {}),
      link: l.link ? relink.get(l.link) : undefined,
      name: picked.length === 1 ? `${l.name} copy` : l.name, x: layerX(l, W) + 24, y: layerY(l, H) + 24, locked: false,
      group: (l.group && newGroup.get(l.group)) || home,
    }))
    // a copied carousel's texts go with the copy (a text copied alone stays with its carousel's picture)
    const copyOf = new Map(picked.map((l, n) => [l.id, copies[n].id]))
    copies.forEach((c, n) => { if (c.kind === 'text' && c.car && copyOf.has(c.car.id)) copies[n] = { ...c, car: { ...c.car, id: copyOf.get(c.car.id)! } } })
    // copies go right above the top-most original's part of the group holding them all (a lone copy right above it)
    const at = s.doc.layers.findIndex(l => ids.includes(l.id))
    const layers = [...s.doc.layers]
    layers.splice(picked.length === 1 ? at : unitsIn(s.doc, layers, home).find(([a, b]) => at >= a && at < b)?.[0] ?? at, 0, ...copies)
    set({ doc: tidyGroups({ ...s.doc, layers, groups, groupFx, groupParent }), sel: copies.map(c => c.id), editing: null })
    get().commit()
  },
  moveLayer: (id, dir) => {
    const s = get()
    const layers = s.doc.layers
    const i = layers.findIndex(l => l.id === id)
    if (i < 0) return
    // it stays in its group, jumping over a whole sub-group block next to it
    const next = swapUnit(s.doc, i, dir, layers[i].group)
    if (next === layers) return
    set({ doc: { ...s.doc, layers: next } })
    get().commit()
  },
  moveGroup: (group, dir) => {
    const s = get()
    // among the parts of the group it sits in (or the top level)
    const i = s.doc.layers.findIndex(l => inGroup(s.doc, l, group))
    const next = i < 0 ? s.doc.layers : swapUnit(s.doc, i, dir, parentOf(s.doc, group))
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
    // the overlay picked too: it becomes a layer first (looking just the same), then joins the group
    let doc = s.doc
    if (s.bgPicked && s.bg && !doc.layers.some(isBaseLayer)) {
      const made = overlayToLayer(doc)
      doc = made.doc
      ids = [...ids, made.id]
    }
    const made = groupDoc(doc, ids, name, selectedGroup({ doc, sel: ids, inspectGroup: s.inspectGroup }))
    if (!made) return null
    set({ doc: made.doc, sel: memberIds(made.doc, made.group), bgPicked: false, inspectGroup: made.group })
    get().commit()
    return made.group
  },
  ungroup: group => {
    set(s => {
      // its layers and sub-groups move up into the group around it (or the top level)
      const up = parentOf(s.doc, group)
      const groupParent = { ...s.doc.groupParent }
      for (const [g, p] of Object.entries(groupParent)) if (p === group) { if (up) groupParent[g] = up; else delete groupParent[g] }
      delete groupParent[group]
      const groups = { ...s.doc.groups }
      delete groups[group]
      return { doc: tidyGroups({ ...mapLayers(s.doc, l => (l.group === group ? { ...l, group: up } : l)), groups, groupParent }), inspectGroup: null }
    })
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
      bg, doc: bg ? fitBgLayers({ ...s.doc, width: bg.width, height: bg.height }, s.doc) : s.doc, zoom: null,
      playhead: 0, playing: isAnimated(bg), exportFormat: isAnimated(bg) ? (s.exportFormat === 'png' ? 'mp4' : s.exportFormat) : 'png',
    }))
    get().commit()
  },
  setFonts: fonts => set({ fonts }),
  replaceProject: (doc, bg, fonts, assets) => {
    const slide = parkedSlide(doc, bg)
    get().replaceDeck({ name: doc.name, slides: [slide], slideId: slide.id, transitions: defaultPresets(), defaultTransition: DEFAULT_TRANSITION, tfiles: {}, outputs: [], onAir: [] }, fonts, assets)
  },
  showToast: msg => set({ toast: { msg, id: Date.now() } }),

  setDeckName: deckName => set({ deckName }),
  switchSlide: id => {
    const s = get()
    if (id === s.slideId || !s.slides.some(x => x.id === id)) return
    s.commit()
    const cur = get()
    if (cur.bg?.kind === 'video') cur.bg.video.pause()
    const slides = currentSlides(cur)
    const next = slides.find(x => x.id === id)!
    set({
      slides, slideId: id, doc: next.doc, bg: next.bg, past: next.past, future: next.future, lastSnap: next.lastSnap, committedDoc: next.committedDoc,
      sel: [], bgPicked: false, editing: null, inspectGroup: null, zoom: null, tool: 'select', playhead: 0, playing: isAnimated(next.bg), animStart: null, groupReplay: {},
      exportFormat: isAnimated(next.bg) ? (cur.exportFormat === 'png' ? 'mp4' : cur.exportFormat) : 'png',
    })
  },
  addSlide: slide => {
    const s = get()
    const slides = currentSlides(s)
    const at = slides.findIndex(x => x.id === s.slideId)
    // designed transitions are kept after the slides
    const pos = slide.role === 'transition' ? slides.length : Math.min(at + 1, slides.filter(x => x.role === 'slide').length)
    const next = [...slides.slice(0, pos), slide, ...slides.slice(pos)]
    set({ slides: next, outputs: usedOutputs(s.outputs, next) })
    get().switchSlide(slide.id)
  },
  removeSlide: id => {
    const s = get()
    const slides = currentSlides(s)
    const target = slides.find(x => x.id === id)
    // a deck always keeps at least one slide that can go on air
    if (!target || (target.role === 'slide' && slides.filter(x => x.role === 'slide').length <= 1)) return
    if (id === s.slideId) {
      const i = slides.findIndex(x => x.id === id)
      get().switchSlide((slides[i + 1] ?? slides[i - 1]).id)
    }
    const after = get()
    const gone = after.slides.find(x => x.id === id)
    if (gone?.bg) disposeBackground(gone.bg)
    const slidesLeft = after.slides.filter(x => x.id !== id)
    set({
      slides: slidesLeft,
      transitions: after.transitions.map(t => (t.slide === id ? { ...t, slide: null } : t)),
      onAir: after.onAir.includes(id) ? after.onAir.filter(x => x !== id) : after.onAir,
      outputs: usedOutputs(after.outputs, slidesLeft),
    })
  },
  moveSlide: (id, dir) => {
    const slides = currentSlides(get())
    const i = slides.findIndex(x => x.id === id), j = i + dir
    if (i < 0 || j < 0 || j >= slides.length || slides[j].role !== slides[i].role) return
    const next = [...slides];
    [next[i], next[j]] = [next[j], next[i]]
    set({ slides: next })
  },
  setSlideMeta: (id, patch) => set(s => ({ slides: s.slides.map(x => (x.id === id ? { ...x, ...patch } : x)) })),
  setSlideOutput: (id, output) => set(s => {
    const target = s.slides.find(x => x.id === id)
    if (!target || target.role !== 'slide' || target.output === output) return {}
    const slides = s.slides.map(x => (x.id === id ? { ...x, output } : x))
    return { slides, outputs: usedOutputs(s.outputs, slides), onAir: s.onAir.filter(x => x !== id) }
  }),
  addOutput: () => {
    const names = new Set(get().outputs.map(o => o.name))
    let n = 2
    while (names.has(`Link ${n}`)) n++
    const o = { id: uid('O'), name: `Link ${n}` }
    set(s => ({ outputs: [...s.outputs, o] }))
    return o.id
  },
  renameSlide: (id, name) => {
    if (id === get().slideId) return get().setDocName(name)
    set(s => ({ slides: s.slides.map(x => (x.id === id ? { ...x, doc: { ...x.doc, name }, committedDoc: { ...x.committedDoc, name } } : x)) }))
  },
  setTransitions: transitions => set(s => ({
    transitions,
    defaultTransition: transitions.some(t => t.id === s.defaultTransition) ? s.defaultTransition : transitions[0]?.id ?? DEFAULT_TRANSITION,
    takeTransition: s.takeTransition && transitions.some(t => t.id === s.takeTransition) ? s.takeTransition : null,
    // a deleted preset no longer sits on any slide
    slides: s.slides.map(x => ({ ...x, transIn: x.transIn && transitions.some(t => t.id === x.transIn) ? x.transIn : null, transOut: x.transOut && transitions.some(t => t.id === x.transOut) ? x.transOut : null })),
  })),
  updateTransition: (id, patch) => set(s => ({ transitions: s.transitions.map(t => (t.id === id ? { ...t, ...patch, id } : t)) })),
  setDefaultTransition: defaultTransition => set({ defaultTransition }),
  addTFile: f => set(s => ({ tfiles: { ...s.tfiles, [f.id]: f } })),
  setOnAir: id => set(s => {
    const slide = s.slides.find(x => x.id === id)
    if (!slide || s.onAir.includes(id)) return {}
    const others = s.onAir.filter(x => s.slides.find(y => y.id === x)?.output !== slide.output)
    return { onAir: [...others, id] }
  }),
  setTakeTransition: takeTransition => set({ takeTransition }),
  setTransitionsOpen: transitionsOpen => set({ transitionsOpen, editing: null }),
  replaceDeck: (deck, fonts, assets) => {
    const prev = get()
    for (const x of currentSlides(prev)) if (x.bg && !deck.slides.some(n => n.bg === x.bg)) disposeBackground(x.bg)
    for (const a of Object.values(prev.assets)) if (assets[a.id] !== a) disposeAsset(a)
    for (const f of Object.values(prev.tfiles)) if (deck.tfiles[f.id] !== f) URL.revokeObjectURL(f.url)
    const open = deck.slides.find(x => x.id === deck.slideId) ?? deck.slides[0]
    set({
      deckName: deck.name, slides: deck.slides, slideId: open.id, transitions: deck.transitions, defaultTransition: deck.defaultTransition,
      tfiles: deck.tfiles, outputs: usedOutputs(deck.outputs, deck.slides), onAir: oneOnAirPerLink(deck.onAir, deck.slides), takeTransition: null,
      doc: open.doc, bg: open.bg, fonts, assets, sel: [], bgPicked: false, editing: null, inspectGroup: null, zoom: null, tool: 'select', playhead: 0,
      playing: isAnimated(open.bg), animStart: null, groupReplay: {}, exportFormat: isAnimated(open.bg) ? 'mp4' : 'png',
    })
    get().resetHistory()
  },
}))

type SlideFields = Pick<State, 'slides' | 'slideId' | 'doc' | 'bg' | 'past' | 'future' | 'lastSnap' | 'committedDoc'>

/** All slides with the edited one brought up to date (its doc, background and history). */
export function currentSlides(s: SlideFields): ParkedSlide[] {
  return s.slides.map(x => (x.id === s.slideId ? { ...x, doc: s.doc, bg: s.bg, past: s.past, future: s.future, lastSnap: s.lastSnap, committedDoc: s.committedDoc } : x))
}

/** All slides, the edited one up to date (React; recomputed only when they change). */
export function useAllSlides(): ParkedSlide[] {
  const slides = useStore(s => s.slides)
  const slideId = useStore(s => s.slideId)
  const doc = useStore(s => s.doc)
  const bg = useStore(s => s.bg)
  return useMemo(() => slides.map(x => (x.id === slideId ? { ...x, doc, bg } : x)), [slides, slideId, doc, bg])
}

/** The whole deck as it is right now. */
export function deckOf(s: State): DeckData {
  return { name: s.deckName, slides: currentSlides(s), slideId: s.slideId, transitions: s.transitions, defaultTransition: s.defaultTransition, tfiles: s.tfiles, outputs: s.outputs, onAir: s.onAir }
}

/** the links still holding a slide (a slide on a link that is gone is on the main one) */
function usedOutputs(outputs: LiveOutput[], slides: Pick<ParkedSlide, 'output'>[]) {
  const kept = outputs.filter(o => slides.some(x => x.output === o.id))
  return kept.length === outputs.length ? outputs : kept
}

/** the slides on air that still exist, at most one per link */
function oneOnAirPerLink(onAir: string[], slides: Pick<ParkedSlide, 'id' | 'output' | 'role'>[]) {
  const seen = new Set<string>()
  return onAir.filter(id => {
    const x = slides.find(y => y.id === id)
    if (!x || x.role !== 'slide' || seen.has(x.output)) return false
    seen.add(x.output)
    return true
  })
}

/** a live link's name ('' = the project's main link) */
export const outputName = (outputs: LiveOutput[], id: string) => (id ? outputs.find(o => o.id === id)?.name ?? 'Main link' : 'Main link')

/** the link a slide is shown on: its own, or the main one when that link is gone */
export const outputOf = (outputs: LiveOutput[], slide: Pick<ParkedSlide, 'output'>) => (slide.output && outputs.some(o => o.id === slide.output) ? slide.output : '')

/** the selected layer when exactly one is selected */
export const selectedLayer = (s: Pick<State, 'doc' | 'sel'>) => (s.sel.length === 1 ? s.doc.layers.find(l => l.id === s.sel[0]) ?? null : null)

/** ids of a whole group (its sub-groups included) */
export const groupMembers = (doc: Doc, group: string) => memberIds(doc, group)

/**
 * A new overlay of another size resizes the canvas; the overlay's own layer keeps its place relative to
 * the canvas (one that covered the old canvas covers the new one), so it shows the new file the same way.
 */
function fitBgLayers(doc: Doc, prev: Doc): Doc {
  const kx = doc.width / prev.width, ky = doc.height / prev.height
  if (kx === 1 && ky === 1) return doc
  return mapLayers(doc, l => (l.kind === 'image' && isBgLayer(l) ? { ...l, x: Math.round(layerX(l, prev.width) * kx), y: Math.round(layerY(l, prev.height) * ky), w: Math.max(1, Math.round(l.w * kx)), h: Math.max(1, Math.round(l.h * ky)) } : l))
}

/**
 * The group that is selected as a whole, if the selection is exactly one group. A group holding only
 * one sub-group has the same layers as it: the one picked in the Layers panel, else the outer one.
 */
export function selectedGroup(s: Pick<State, 'doc' | 'sel'> & { inspectGroup?: string | null }): string | null {
  const first = s.doc.layers.find(l => l.id === s.sel[0])
  if (!first) return null
  const whole = layerChain(s.doc, first).filter(g => sameIds(s.sel, groupMembers(s.doc, g)))
  if (!whole.length) return null
  return s.inspectGroup && whole.includes(s.inspectGroup) ? s.inspectGroup : whole[whole.length - 1]
}
