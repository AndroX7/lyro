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

export type Layer = TextLayer | ImageLayer

/** Fields that can be patched on any layer (both kinds share x/y/w/name/…). */
export type LayerPatch = Partial<Omit<TextLayer, 'id' | 'kind'> & Omit<ImageLayer, 'id' | 'kind'>>

export interface Doc {
  name: string
  width: number
  height: number
  /** index 0 is the top-most layer */
  layers: Layer[]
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
