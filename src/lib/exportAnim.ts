import { GIFEncoder } from 'gifenc'
import { ensureFxAssets } from './gl3d'
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { useStore } from '../store'
import { createFrameReader, isAnimated, type Background } from './background'
import { timelineLength } from './anim'
import type { Asset, Doc } from '../types'
import { createMediaClock, mediaDuration } from './media'
import { endlessLoopLength } from './loops'
import { ensureFonts } from './fonts'
import { prepareGifFrame } from './gif'
import { drawScene } from './render'

export interface AnimExportOptions {
  format: 'gif' | 'mp4'
  fps: number
  /** output scale, e.g. 1 or 0.5 */
  scale: number
  /** GIF: colour soft edges are flattened onto. MP4: fill behind transparent areas (MP4 has no alpha). */
  matte: string
  signal: AbortSignal
  onProgress: (done: number, total: number) => void
}

export class ExportCancelled extends Error { constructor() { super('Export cancelled.') } }

const tick = () => new Promise(r => setTimeout(r, 0))

/** H.264 profiles to try, from most to least capable; picks the first the device can encode at this size. */
export async function pickAvcConfig(width: number, height: number, fps: number, bitrate = Math.round(Math.min(40e6, Math.max(2e6, width * height * fps * 0.12)))): Promise<VideoEncoderConfig> {
  if (typeof VideoEncoder === 'undefined') throw new Error('MP4 export needs a Chromium-based browser (Chrome or Edge).')
  for (const codec of ['avc1.640033', 'avc1.640028', 'avc1.4d0033', 'avc1.42003e', 'avc1.42001f']) {
    const cfg: VideoEncoderConfig = { codec, width, height, bitrate, framerate: fps, avc: { format: 'avc' } }
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg } catch { /* try next */ }
  }
  throw new Error(`This device can't encode H.264 MP4 at ${width}×${height}. Try a smaller size.`)
}

/** Length of a GIF/MP4 export: the animated overlay's length, or longer if the layer animations or a video / GIF element need it. */
export function exportDuration(bg: Background | null, doc: Doc, assets: Record<string, Asset>) {
  return Math.max(isAnimated(bg) ? bg.duration : 0, timelineLength(doc), mediaDuration(doc, assets), endlessLoopLength(doc))
}

/** Render every frame of the animated overlay / layer animations, and encode GIF or MP4. */
export async function exportAnimation(o: AnimExportOptions): Promise<Blob> {
  const { doc, bg, assets } = useStore.getState()
  const duration = exportDuration(bg, doc, assets)
  if (!bg || duration <= 0) throw new Error('Nothing is animated.')
  // a video / GIF overlay shorter than the layer animations loops underneath them
  const bgTime = (t: number) => (isAnimated(bg) ? t % bg.duration : 0)
  await ensureFonts(doc.layers)
  await ensureFxAssets()

  // H.264 needs even dimensions
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  const outW = o.format === 'mp4' ? even(doc.width * o.scale) : Math.max(1, Math.round(doc.width * o.scale))
  const outH = o.format === 'mp4' ? even(doc.height * o.scale) : Math.max(1, Math.round(doc.height * o.scale))

  const full = document.createElement('canvas')
  full.width = doc.width; full.height = doc.height
  const fctx = full.getContext('2d')!
  const out = document.createElement('canvas')
  out.width = outW; out.height = outH
  const octx = out.getContext('2d', { willReadFrequently: o.format === 'gif' })!
  octx.imageSmoothingQuality = 'high'

  const total = Math.max(1, Math.round(duration * o.fps))
  const reader = createFrameReader(bg)
  const media = createMediaClock(doc, assets)
  const frameMs = 1000 / o.fps

  try {
    if (o.format === 'gif') {
      const gif = GIFEncoder()
      for (let i = 0; i < total; i++) {
        if (o.signal.aborted) throw new ExportCancelled()
        const src = await reader.get(bgTime(i / o.fps))
        drawScene(fctx, doc, src, assets, { t: i / o.fps, clock: i / o.fps, frames: await media.at(i / o.fps), instantMarks: true })
        octx.clearRect(0, 0, outW, outH)
        octx.drawImage(full, 0, 0, outW, outH)
        const f = prepareGifFrame(octx.getImageData(0, 0, outW, outH), o.matte)
        gif.writeFrame(f.index, outW, outH, {
          palette: f.palette, delay: frameMs, repeat: 0,
          transparent: f.transparentIndex >= 0, transparentIndex: Math.max(0, f.transparentIndex),
          dispose: 2, // clear to transparent between frames, or old pixels show through
        })
        o.onProgress(i + 1, total)
        await tick()
      }
      gif.finish()
      return new Blob([gif.bytes() as Uint8Array<ArrayBuffer>], { type: 'image/gif' })
    }

    // MP4 (H.264) via WebCodecs
    const config = await pickAvcConfig(outW, outH, o.fps)
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: outW, height: outH, frameRate: o.fps }, fastStart: 'in-memory' })
    let failure: Error | null = null
    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: e => { failure = e instanceof Error ? e : new Error(String(e)) },
    })
    encoder.configure(config)
    try {
      for (let i = 0; i < total; i++) {
        if (o.signal.aborted) throw new ExportCancelled()
        if (failure) throw failure
        const src = await reader.get(bgTime(i / o.fps))
        drawScene(fctx, doc, src, assets, { matte: o.matte, t: i / o.fps, clock: i / o.fps, frames: await media.at(i / o.fps), instantMarks: true })
        octx.drawImage(full, 0, 0, outW, outH)
        const frame = new VideoFrame(out, { timestamp: Math.round(i * 1e6 / o.fps), duration: Math.round(1e6 / o.fps) })
        encoder.encode(frame, { keyFrame: i % (o.fps * 2) === 0 })
        frame.close()
        while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 4))
        o.onProgress(i + 1, total)
        await tick()
      }
      await encoder.flush()
      if (failure) throw failure
    } finally {
      if (encoder.state !== 'closed') encoder.close()
    }
    muxer.finalize()
    return new Blob([muxer.target.buffer], { type: 'video/mp4' })
  } finally {
    reader.dispose()
    media.dispose()
  }
}
