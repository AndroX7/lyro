import type { Doc } from '../types'

/**
 * A live scene: everything the OBS page needs to draw the overlay itself.
 * Binaries are stored once in Supabase Storage by content hash; the scene only references them.
 */
export interface SceneFile {
  /** path inside the renders bucket: <owner>/blobs/<sha256>.<ext> */
  path: string
  name: string
}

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
