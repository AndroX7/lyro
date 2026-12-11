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

/**
 * What a stinger is, read from its file's headers (no decoding): size, length, whether it may be
 * transparent or has sound, and whether this browser can decode its video (WebCodecs).
 * Null when it holds no video at all.
 */
export async function stingerMeta(file: Blob): Promise<{ width: number; height: number; duration: number; alpha: boolean; audio: boolean; decodable: boolean; codec: string | null } | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const v = await input.getPrimaryVideoTrack()
    if (!v) return null
    return {
      width: v.displayWidth, height: v.displayHeight, duration: await input.computeDuration(),
      alpha: await v.canBeTransparent().catch(() => false),
      audio: (await input.getAudioTracks()).length > 0,
      decodable: await v.canDecode().catch(() => false),
      codec: await Promise.resolve(v.codec).catch(() => null),
    }
  } catch {
    return null
  } finally {
    input.dispose?.()
  }
}

export class StingerCancelled extends Error { constructor() { super('Cancelled.') } }

/** Message for a video this browser can't read at all (ProRes / HEVC MOV, …). */
export const UNPLAYABLE = 'This video format can\'t play in browsers or OBS (often a ProRes or HEVC .mov). Export the stinger as WebM (VP9 with alpha) or MP4 (H.264, on a green screen) and upload that.'

type Attempt = { codec: 'vp9' | 'vp8'; alpha: 'keep' | 'discard' }

/** One conversion attempt; resolves to the WebM, or to why the video could not be encoded. */
async function convert(file: Blob, w: number, h: number, c: ReduceChoice, a: Attempt, o: { signal?: AbortSignal; onProgress?: (k: number) => void }): Promise<Blob | { reason: string }> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() })
  const conversion = await Conversion.init({
    input, output,
    video: { width: w, height: h, fit: 'fill', codec: a.codec, bitrate: stingerVideoBitrate(w, h, c), alpha: a.alpha, forceTranscode: true },
    audio: { codec: 'opus', bitrate: stingerAudioBitrate(c), forceTranscode: true },
    showWarnings: false,
  })
  // a dropped video track would leave a sound-only file that shows nothing: never accept that
  const lostVideo = conversion.discardedTracks.find(d => d.track.isVideoTrack())
  if (lostVideo) return { reason: lostVideo.reason }
  if (!conversion.isValid) return { reason: conversion.discardedTracks.map(d => d.reason).join(', ') || 'invalid' }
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
  if (!buf) return { reason: 'empty' }
  return new Blob([buf], { type: 'video/webm' })
}

/**
 * The result must really show a picture here: played at a few points, its pixels have to be visible
 * (and fully solid for a stinger that had no transparency). A video that "plays" but is all
 * transparent, or only sound, is rejected.
 */
export function verifyVisible(blob: Blob, solid: boolean): Promise<boolean> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(blob)
    const v = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', playsInline: true })
    const c = Object.assign(document.createElement('canvas'), { width: 64, height: 36 })
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    let done = false
    const end = (ok: boolean) => { if (done) return; done = true; clearTimeout(timer); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); resolve(ok) }
    const timer = setTimeout(() => end(false), 10000)
    const seek = (t: number) => new Promise<void>(r => { v.onseeked = () => r(); v.currentTime = t })
    v.onerror = () => end(false)
    v.onloadeddata = async () => {
      if (!v.videoWidth || !v.videoHeight) return end(false)
      const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1
      let seen = 0, total = 0, sum = 0
      for (const k of [0.3, 0.5, 0.7]) {
        await seek(d * k)
        ctx.clearRect(0, 0, 64, 36)
        ctx.drawImage(v, 0, 0, 64, 36)
        const px = ctx.getImageData(0, 0, 64, 36).data
        for (let i = 3; i < px.length; i += 4) { total++; sum += px[i]; if (px[i] > 16) seen++ }
      }
      end(solid ? sum / total > 200 : seen > 0)
    }
    v.src = url
  })
}

/**
 * Re-encode a stinger at `w` × `h` with the choice's bitrates, keeping transparency and sound.
 * Transparent stingers: VP9 with alpha, then VP8 with alpha (some systems can't encode VP9 alpha).
 * Solid ones (green screen): VP9, then VP8, without alpha. The result is checked to really show a picture.
 * `onProgress` gets 0..1.
 */
export async function reduceStinger(file: Blob, w: number, h: number, c: ReduceChoice, hasAlpha: boolean, o: { signal?: AbortSignal; onProgress?: (k: number) => void } = {}): Promise<Blob> {
  // transparency only when the stinger has it: "keeping" alpha that isn't there makes the whole video see-through
  const attempts: Attempt[] = hasAlpha
    ? [{ codec: 'vp9', alpha: 'keep' }, { codec: 'vp8', alpha: 'keep' }]
    : [{ codec: 'vp9', alpha: 'discard' }, { codec: 'vp8', alpha: 'discard' }]
  let reason = ''
  for (const a of attempts) {
    const r = await convert(file, w, h, c, a, o)
    if (r instanceof Blob) {
      if (await verifyVisible(r, !hasAlpha)) return r
      reason = 'no visible picture'
      continue
    }
    reason = r.reason
    // the source itself can't be read: other codecs won't help
    if (reason === 'undecodable_source_codec' || reason === 'unknown_source_codec') throw new Error(UNPLAYABLE)
  }
  throw new Error(`This browser couldn't re-encode this stinger (${reason}). Use the original instead.`)
}
