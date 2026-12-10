import type { Doc } from '../types'
import { docHasFx, fxLength } from './textfx'
import { SNOW_LOOP, hasSnow } from './snow'
import { docHasImageFx, imageFxLength } from './imagefx'

/**
 * Things that keep moving on their own, forever (besides video / GIF media): looping text and
 * picture effects, and snow. The editor and OBS keep redrawing them (at 30 fps), and exports cover one full loop.
 */
export const hasEndlessLoops = (doc: Doc) => docHasFx(doc) || docHasImageFx(doc) || hasSnow(doc)

/** Seconds an export needs to show every endless loop at least once (0 if none). */
export const endlessLoopLength = (doc: Doc) => Math.max(fxLength(doc), imageFxLength(doc), hasSnow(doc) ? SNOW_LOOP : 0)
