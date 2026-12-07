import { create } from 'zustand'
import type { Asset, Background, CustomFont, Doc, ExportFormat, ImageLayer, Layer, LayerPatch, TextLayer, Tool } from './types'
import { cloneLayer, newImageLayer, newTextLayer } from './lib/layers'
import { layerX, layerY } from './lib/geometry'
import { disposeBackground, isAnimated } from './lib/background'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export const emptyDoc = (): Doc => ({ name: 'Untitled overlay', width: 1920, height: 1080, layers: [] })

interface State {
  doc: Doc
  bg: Background | null
  /** image binaries for image layers, keyed by assetId (not part of undo history) */
  assets: Record<string, Asset>
  fonts: CustomFont[]
  sel: string | null
  editing: string | null
  tool: Tool
  zoom: number | null
  checker: boolean
  resultOpen: boolean
  /** playhead for animated overlays, in seconds */
  playhead: number
  playing: boolean
  resetOpen: boolean
  exportFormat: ExportFormat
  /** colour semi-transparent edges are blended with when exporting GIF */
  gifMatte: string
  hydrated: boolean
  save: SaveState
  toast: { msg: string; id: number } | null

  past: string[]
  future: string[]
  lastSnap: string

  setLayer: (id: string, patch: LayerPatch) => void
  setDocName: (name: string) => void
  commit: () => void
  undo: () => void
  redo: () => void
  resetHistory: () => void

  select: (id: string | null) => void
  setEditing: (id: string | null) => void
  setTool: (t: Tool) => void
  setZoom: (z: number | null) => void
  toggleChecker: () => void
  setResultOpen: (open: boolean) => void
  setPlayhead: (t: number) => void
  setPlaying: (p: boolean) => void
  setResetOpen: (open: boolean) => void
  /** remove every text and image layer but keep the overlay (undoable) */
  clearLayers: () => void
  setExportFormat: (f: ExportFormat) => void
  setGifMatte: (c: string) => void

  addTextLayer: (patch?: Partial<TextLayer>) => TextLayer
  /** `center`: drop point the image should be centred on */
  addImageLayer: (asset: Asset, center?: { x: number; y: number }) => ImageLayer
  addAsset: (asset: Asset) => void
  removeLayer: (id: string) => void
  duplicateLayer: (id: string) => void
  moveLayer: (id: string, dir: -1 | 1) => void
  nudge: (id: string, dx: number, dy: number) => void

  setBackground: (bg: Background | null) => void
  setFonts: (fonts: CustomFont[]) => void
  replaceProject: (doc: Doc, bg: Background | null, fonts: CustomFont[], assets: Record<string, Asset>) => void
  showToast: (msg: string) => void
}

const snap = (d: Doc) => JSON.stringify(d)
const mapLayers = (doc: Doc, fn: (l: Layer) => Layer): Doc => ({ ...doc, layers: doc.layers.map(fn) })

export const useStore = create<State>((set, get) => ({
  doc: emptyDoc(),
  bg: null,
  assets: {},
  fonts: [],
  sel: null,
  editing: null,
  tool: 'select',
  zoom: null,
  checker: true,
  resultOpen: false,
  playhead: 0,
  playing: false,
  resetOpen: false,
  exportFormat: 'png',
  gifMatte: '#000000',
  hydrated: false,
  save: 'idle',
  toast: null,
  past: [],
  future: [],
  lastSnap: snap(emptyDoc()),

  setLayer: (id, patch) => set(s => ({ doc: mapLayers(s.doc, l => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) })),
  setDocName: name => set(s => ({ doc: { ...s.doc, name } })),

  commit: () => {
    const s = get()
    const now = snap(s.doc)
    if (now === s.lastSnap) return
    set({ past: [...s.past, s.lastSnap].slice(-200), future: [], lastSnap: now })
  },
  undo: () => {
    get().commit()
    const s = get()
    const prev = s.past.at(-1)
    if (!prev) return
    const doc: Doc = JSON.parse(prev)
    set({
      doc, past: s.past.slice(0, -1), future: [s.lastSnap, ...s.future], lastSnap: prev, editing: null,
      sel: doc.layers.some(l => l.id === s.sel) ? s.sel : null,
    })
  },
  redo: () => {
    const s = get()
    const next = s.future[0]
    if (!next) return
    const doc: Doc = JSON.parse(next)
    set({
      doc, past: [...s.past, s.lastSnap], future: s.future.slice(1), lastSnap: next, editing: null,
      sel: doc.layers.some(l => l.id === s.sel) ? s.sel : null,
    })
  },
  resetHistory: () => set(s => ({ past: [], future: [], lastSnap: snap(s.doc) })),

  select: id => set(s => (s.sel === id ? s : { sel: id, editing: s.editing === id ? s.editing : null })),
  setEditing: id => set({ editing: id }),
  setTool: tool => set({ tool }),
  setZoom: zoom => set({ zoom }),
  toggleChecker: () => set(s => ({ checker: !s.checker })),
  setResultOpen: resultOpen => set(s => ({ resultOpen, editing: null, playing: resultOpen ? false : s.playing })),
  setPlayhead: playhead => set({ playhead }),
  setPlaying: playing => set({ playing }),
  setResetOpen: resetOpen => set({ resetOpen, editing: null }),
  clearLayers: () => {
    set(s => ({ doc: { ...s.doc, layers: [] }, sel: null, editing: null, tool: 'select' }))
    get().commit()
  },
  setExportFormat: exportFormat => set({ exportFormat }),
  setGifMatte: gifMatte => set({ gifMatte }),

  addTextLayer: patch => {
    const s = get()
    const l = newTextLayer(patch ?? {}, s.doc.layers.length)
    set({ doc: { ...s.doc, layers: [l, ...s.doc.layers] }, sel: l.id })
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
    set({ doc: { ...s.doc, layers: [l, ...s.doc.layers] }, sel: l.id, tool: 'select' })
    get().commit()
    return l
  },
  addAsset: asset => set(s => ({ assets: { ...s.assets, [asset.id]: asset } })),
  removeLayer: id => {
    set(s => ({ doc: { ...s.doc, layers: s.doc.layers.filter(l => l.id !== id) }, sel: s.sel === id ? null : s.sel, editing: null }))
    get().commit()
  },
  duplicateLayer: id => {
    const s = get()
    const i = s.doc.layers.findIndex(l => l.id === id)
    if (i < 0) return
    const l = s.doc.layers[i]
    const c = cloneLayer(l, { name: `${l.name} copy`, x: layerX(l, s.doc.width) + 24, y: layerY(l, s.doc.height) + 24, locked: false })
    const layers = [...s.doc.layers]
    layers.splice(i, 0, c)
    set({ doc: { ...s.doc, layers }, sel: c.id })
    get().commit()
  },
  moveLayer: (id, dir) => {
    const s = get()
    const i = s.doc.layers.findIndex(l => l.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= s.doc.layers.length) return
    const layers = [...s.doc.layers];
    [layers[i], layers[j]] = [layers[j], layers[i]]
    set({ doc: { ...s.doc, layers } })
    get().commit()
  },
  nudge: (id, dx, dy) => {
    const { doc } = get()
    set({ doc: mapLayers(doc, l => (l.id === id && !l.locked ? { ...l, x: layerX(l, doc.width) + dx, y: layerY(l, doc.height) + dy } : l)) })
  },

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
    for (const a of Object.values(prev.assets)) if (assets[a.id]?.url !== a.url) URL.revokeObjectURL(a.url)
    set({ doc, bg, fonts, assets, sel: null, editing: null, zoom: null, tool: 'select', playhead: 0, playing: isAnimated(bg), exportFormat: isAnimated(bg) ? 'mp4' : 'png' })
    get().resetHistory()
  },
  showToast: msg => set({ toast: { msg, id: Date.now() } }),
}))

export const selectedLayer = (s: State) => s.doc.layers.find(l => l.id === s.sel) ?? null
