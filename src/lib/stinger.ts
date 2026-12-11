import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Output, WebMOutputFormat } from 'mediabunny'
import type { ReduceChoice, Strength } from './reduce'

/**
 * Shrinking stinger videos. Unlike overlay videos (re-encoded as silent MP4), a stinger needs its
 * transparency and its sound, so it is re-encoded as WebM: VP9 with the alpha channel kept, and the
 * audio as Opus. Uses WebCodecs through mediabunny; loaded only when a stinger is reduced.
 */

const FPS = 30
/** VP9 bits per pixel per frame (VP9 needs less than H.264 for the same look) */
const BPP: Record<Strength | 'resize', number> = { resize: 0.06, light: 0.05, medium: 0.032, strong: 0.018 }
const AUDIO: Record<Strength | 'resize', number> = { resize: 128_000, light: 128_000, medium: 96_000, strong: 64_000 }

const level = (c: ReduceChoice) => (c.mode === 'resize' ? 'resize' : c.strength)

export const stingerVideoBitrate = (w: number, h: number, c: ReduceChoice) => Math.round(Math.max(400_000, w * h * FPS * BPP[level(c)]))
export const stingerAudioBitrate = (c: ReduceChoice) => AUDIO[level(c)]

/** Whether the stinger has a sound track (read from its headers only). */
export async function stingerHasAudio(file: Blob): Promise<boolean> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    return (await input.getAudioTracks()).length > 0
  } catch {
    return false
  } finally {
    input.dispose?.()
  }
}

export class StingerCancelled extends Error { constructor() { super('Cancelled.') } }

/**
 * Re-encode a stinger at `w` × `h` with the choice's bitrates, keeping transparency and sound.
 * `onProgress` gets 0..1.
 */
export async function reduceStinger(file: Blob, w: number, h: number, c: ReduceChoice, o: { signal?: AbortSignal; onProgress?: (k: number) => void } = {}): Promise<Blob> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() })
  const conversion = await Conversion.init({
    input, output,
    video: { width: w, height: h, fit: 'fill', codec: 'vp9', bitrate: stingerVideoBitrate(w, h, c), alpha: 'keep', forceTranscode: true },
    audio: { codec: 'opus', bitrate: stingerAudioBitrate(c), forceTranscode: true },
    showWarnings: false,
  })
  if (!conversion.isValid) {
    const why = conversion.discardedTracks.map(d => d.reason).join(', ')
    throw new Error(`This browser can't re-encode this stinger${why ? ` (${why})` : ''}. Keep the original instead.`)
  }
  conversion.onProgress = k => o.onProgress?.(k)
  const abort = () => void conversion.cancel()
  o.signal?.addEventListener('abort', abort)
  try {
    await conversion.execute()
  } catch (e) {
    if (o.signal?.aborted) throw new StingerCancelled()
    throw e
  } finally {
    o.signal?.removeEventListener('abort', abort)
  }
  const buf = output.target.buffer
  if (!buf) throw new Error('The stinger could not be encoded.')
  return new Blob([buf], { type: 'video/webm' })
}
