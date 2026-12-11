import type { Doc, SlideRole, TransitionPreset } from '../types'

/**
 * A live scene: everything the OBS page needs to draw the overlay itself.
 * Binaries are stored once in Supabase Storage by content hash; the scene only references them.
 */
export interface SceneFile {
  /** path inside the renders bucket: <owner>/blobs/<sha256>.<ext> */
  path: string
  name: string
}

/** v1: a single overlay (links published before slides existed) */
export interface Scene {
  v: 1
  doc: Doc
  bg: SceneFile | null
  /** keyed by assetId, as referenced by image layers and frames */
  assets: Record<string, SceneFile>
  fonts: (SceneFile & { family: string })[]
  /** bumped by "Replay animations": the OBS page restarts its animation clock when it changes */
  replay?: number
  /** per group/template: bumped by its Replay button; the OBS page restarts that group's clock */
  groupReplay?: Record<string, number>
}

/** One slide of a deck scene. */
export interface SlideScene {
  id: string
  role: SlideRole
  /** transition played when this slide starts (null = none of its own) */
  transIn: string | null
  /** transition played when this slide ends (null = none of its own; older scenes leave it out) */
  transOut?: string | null
  doc: Doc
  bg: SceneFile | null
  assets: Record<string, SceneFile>
  fonts: (SceneFile & { family: string })[]
  groupReplay?: Record<string, number>
}

/** v2: several slides on one link; which one is on air is the link's `take`, not part of the scene. */
export interface DeckScene {
  v: 2
  name: string
  slides: SlideScene[]
  transitions: TransitionPreset[]
  defaultTransition: string
  /** transition files (stinger videos, wipe pictures, sounds), keyed by file id */
  files: Record<string, SceneFile & { type: string }>
  /** bumped by "Replay animations": the slide on air restarts its animations */
  replay?: number
}

export type AnyScene = Scene | DeckScene

/** What is on air: written by take_slide(); `seq` grows with every take. */
export interface Take {
  slide: string
  transition: string | null
  seq: number
  by?: string | null
  at?: string
}

/** A v1 scene as a deck with one slide. */
export function asDeck(s: AnyScene): DeckScene {
  if (s.v === 2) return s
  return {
    v: 2, name: s.doc.name, transitions: [], defaultTransition: 'cut', files: {}, replay: s.replay,
    slides: [{ id: 'single', role: 'slide', transIn: null, doc: s.doc, bg: s.bg, assets: s.assets, fonts: s.fonts, groupReplay: s.groupReplay }],
  }
}

/** Slides that can go on air. */
export const airSlides = (d: DeckScene) => d.slides.filter(x => x.role === 'slide')

/**
 * Pick a slide by id, by 1-based number among the on-air slides, or by name (case-insensitive).
 * Used by ?slide= on the OBS page and by the Stream Deck endpoint.
 */
export function findSlide(d: DeckScene, ref: string | null | undefined) {
  if (!ref) return undefined
  const list = airSlides(d)
  const r = ref.trim()
  return list.find(x => x.id === r) ?? (/^\d+$/.test(r) ? list[Number(r) - 1] : undefined) ?? list.find(x => x.doc.name.trim().toLowerCase() === r.toLowerCase())
}
