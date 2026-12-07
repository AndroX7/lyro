export type Align = 'left' | 'center' | 'right'
export type Fill = 'solid' | 'gradient'
export type Tool = 'select' | 'text'
export type ExportFormat = 'png' | 'gif' | 'mp4'
export type ResetMode = 'keep-overlay' | 'blank'

interface LayerBase {
  id: string
  name: string
  /** null = auto-centred horizontally */
  x: number | null
  /** null = auto-centred vertically */
  y: number | null
  w: number
  visible: boolean
  locked: boolean
  dot: string
  /** id of the group this layer belongs to (members are kept next to each other in the list) */
  group: string | null
}

export interface TextLayer extends LayerBase {
  kind: 'text'
  text: string
  font: string
  weight: number
  size: number
  lh: number
  track: number
  align: Align
  fill: Fill
  c1: string
  c2: string
  glow: boolean
  glowC: string
  glowB: number
  stroke: boolean
  strokeC: string
  strokeW: number
}

/** A decorative image placed on top of the background (logo, badge, frame piece…). */
export interface ImageLayer extends LayerBase {
  kind: 'image'
  /** key into the asset library; the binary lives outside the (undoable) doc */
  assetId: string
  h: number
  /** 0..1 */
  opacity: number
  lockAspect: boolean
}

export type FrameShape = 'circle' | 'rounded' | 'rect' | 'hexagon' | 'diamond'

/** A shaped placeholder: a dropped image is scaled to cover the shape and clipped to it. */
export interface FrameLayer extends LayerBase {
  kind: 'frame'
  h: number
  shape: FrameShape
  /** corner radius for 'rounded', in px */
  radius: number
  /** '' = empty frame (shows a placeholder in the editor only) */
  assetId: string
  /** 1 = the image just covers the frame */
  zoom: number
  /** -1..1: which part of the image shows when it overflows (0 = centre) */
  panX: number
  panY: number
  opacity: number
  lockAspect: boolean
  border: boolean
  borderC: string
  borderW: number
}

export type Layer = TextLayer | ImageLayer | FrameLayer

/** Fields that can be patched on any layer (all kinds share x/y/w/name/…). */
export type LayerPatch = Partial<Omit<TextLayer, 'id' | 'kind'> & Omit<ImageLayer, 'id' | 'kind'> & Omit<FrameLayer, 'id' | 'kind'>>

export interface Doc {
  name: string
  width: number
  height: number
  /** index 0 is the top-most layer */
  layers: Layer[]
  /** group id → group name */
  groups: Record<string, string>
}

export interface Asset {
  id: string
  name: string
  blob: Blob
  url: string
  img: HTMLImageElement
}

export interface CustomFont {
  family: string
  fileName: string
  data: ArrayBuffer
}

export type { Background } from './lib/background'
