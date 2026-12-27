import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { VIDEO_TYPES, sniffType } from './background'
import { canvasToBlob, loadImage } from './files'
import { pickAvcConfig } from './exportAnim'

/**
 * Shrinking big files before they are imported (overlay, image elements, frames). A heavy 4K PNG,
 * GIF or video makes the editor, saved projects and live uploads slow, so above a size the import
 * first asks: keep the original, scale it down, or re-encode it smaller.
 *  - still images: scaled on a canvas; compressed as WebP (keeps transparency)
 *  - GIF / animated WebP: every frame re-encoded as GIF (fewer colours, or half the frames)
 *  - video: re-encoded as H.264 MP4 at a lower bitrate (MP4 has no transparency and no sound here)
 */

export interface Probe {
  kind: 'image' | 'anim' | 'video'
  type: string
  size: number
  width: number
  height: number
  /** anim: frame count */
  frames: number
  /** video: length in seconds */
  duration: number
  /** video: frames per second, measured (absent when it could not be) */
  fps?: number
  /** video: the first frame has transparent pixels (lost in MP4) */
  alpha: boolean
  /** stinger: it has a sound track (kept when reduced) */
  audio?: boolean
  /** stinger in a format browsers / OBS can't play (Apple ProRes…): must be converted, the original can't be kept */
  convert?: boolean
  /** convert with ffmpeg (WebAssembly) because this browser can't decode it at all */
  ffmpeg?: boolean
  /** its video codec, for the message (e.g. "prores") */
  codec?: string | null
}

export type ReduceMode = 'original' | 'resize' | 'compress'
export type Strength = 'light' | 'medium' | 'strong'
export interface ReduceChoice { mode: ReduceMode; side: number; strength: Strength }

/** what is being imported: an overlay / element (default), or a transition stinger (keeps transparency and sound) */
export type ReduceTarget = 'media' | 'stinger'

export interface ReduceRequest {
  file: Blob
  name: string
  probe: Probe
  target?: ReduceTarget
  resolve: (r: { blob: Blob; name: string } | null) => void
}

export class ReduceCancelled extends Error { constructor() { super('Cancelled.') } }

const LONG_SIDE = 1920
const BIG_FILE = 3 * 1048576
const BIG_VIDEO = 15 * 1048576
const SIDES = [2560, 1920, 1280, 960, 720]
const FPS = 30

const WEBP_Q: Record<Strength, number> = { light: 0.85, medium: 0.72, strong: 0.55 }
const GIF_COLORS: Record<Strength, number> = { light: 192, medium: 128, strong: 64 }
/** how far a pixel may drift before a GIF frame rewrites it (per channel, 0–255) */
const GIF_TOL: Record<Strength, number> = { light: 10, medium: 14, strong: 20 }
/** H.264 bits per pixel per frame */
const VIDEO_BPP: Record<Strength | 'resize', number> = { resize: 0.08, light: 0.06, medium: 0.04, strong: 0.022 }

export const fmtBytes = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

const tick = () => new Promise(r => setTimeout(r, 0))
const longSide = (p: Probe) => Math.max(p.width, p.height)
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  return { c, ctx }
}

function openVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' })
    v.onloadeddata = () => resolve(v)
    v.onerror = () => reject(new Error('This video could not be read.'))
    v.src = url
  })
}

/**
 * A video's frame rate, from the frames it presents while playing muted for a moment (the browser has no
 * property for it). Undefined when it can't be measured (no requestVideoFrameCallback, autoplay refused).
 */
async function measureFps(v: HTMLVideoElement): Promise<number | undefined> {
  if (!('requestVideoFrameCallback' in v)) return undefined
  return new Promise(resolve => {
    const times: number[] = []
    const stop = (fps?: number) => { clearTimeout(timer); v.pause(); resolve(fps) }
    const timer = setTimeout(() => stop(undefined), 1500)
    const onFrame = (_: number, m: VideoFrameCallbackMetadata) => {
      times.push(m.mediaTime)
      if (times.length < 12) { v.requestVideoFrameCallback(onFrame); return }
      // the smallest step between presented frames is one frame (a slow machine may skip some)
      const steps = times.slice(1).map((t, i) => t - times[i]).filter(d => d > 0.001).sort((a, b) => a - b)
      stop(steps.length ? Math.round(1 / steps[0]) : undefined)
    }
    v.requestVideoFrameCallback(onFrame)
    v.play().catch(() => stop(undefined))
  })
}

/** Frame rate above which a video is worth re-encoding for smooth playback (50 / 60 fps sources) */
export const SMOOTH_FPS = 31
/** a video that plays heavy or unevenly as it is: 4K, or more than 30 frames a second */
export const heavyVideo = (p: Probe) => p.kind === 'video' && (longSide(p) > LONG_SIDE || (p.fps ?? 0) > SMOOTH_FPS)

const seek = (v: HTMLVideoElement, t: number) => new Promise<void>(resolve => {
  if (!v.seeking && Math.abs(v.currentTime - t) < 1e-6) return resolve()
  v.onseeked = () => resolve()
  v.currentTime = t
})

function hasAlpha(src: CanvasImageSource, w: number, h: number) {
  const { ctx } = canvas(Math.min(w, 256), Math.min(h, 256))
  const cw = ctx.canvas.width, ch = ctx.canvas.height
  ctx.drawImage(src, 0, 0, cw, ch)
  const d = ctx.getImageData(0, 0, cw, ch).data
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true
  return false
}

/** Size, kind and length of a picked file, or null when it can't be read (the normal importer then reports why). */
export async function probeMedia(file: Blob, name: string): Promise<Probe | null> {
  const type = sniffType(file, name)
  const base = { type, size: file.size, frames: 1, duration: 0, alpha: false }
  try {
    if (VIDEO_TYPES.includes(type)) {
      const url = URL.createObjectURL(file)
      try {
        const v = await openVideo(url)
        // a video the browser can't show (only its sound loads: 0 × 0) counts as unreadable
        if (!v.videoWidth || !v.videoHeight) { v.removeAttribute('src'); v.load(); return null }
        const p: Probe = { ...base, kind: 'video', width: v.videoWidth, height: v.videoHeight, duration: v.duration }
        p.fps = await measureFps(v)
        // only WebM / MOV can carry an alpha channel
        if (type !== 'video/mp4') p.alpha = hasAlpha(v, v.videoWidth, v.videoHeight)
        v.removeAttribute('src')
        v.load()
        return Number.isFinite(p.duration) && p.duration > 0 ? p : null
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    if ((type === 'image/gif' || type === 'image/webp') && typeof ImageDecoder !== 'undefined' && await ImageDecoder.isTypeSupported(type).catch(() => false)) {
      const dec = new ImageDecoder({ data: await file.arrayBuffer(), type })
      try {
        await dec.tracks.ready
        await dec.completed
        const n = dec.tracks.selectedTrack?.frameCount ?? 1
        if (n > 1) {
          const { image } = await dec.decode({ frameIndex: 0 })
          const p: Probe = { ...base, kind: 'anim', width: image.displayWidth, height: image.displayHeight, frames: n }
          image.close()
          return p
        }
      } finally {
        dec.close()
      }
    }
    const { img, url } = await loadImage(file)
    URL.revokeObjectURL(url)
    return { ...base, kind: 'image', width: img.naturalWidth, height: img.naturalHeight }
  } catch {
    return null
  }
}

/** Big enough to be worth asking about, and something this browser can re-encode. */
export function shouldOffer(p: Probe) {
  if (p.kind === 'video' && typeof VideoEncoder === 'undefined') return false
  return longSide(p) > LONG_SIDE || p.size > (p.kind === 'video' ? BIG_VIDEO : BIG_FILE) || heavyVideo(p)
}

/** Longest-side targets to offer for "Resize", largest first. */
export function resizeSides(p: Probe) {
  const long = longSide(p)
  const s = SIDES.filter(x => x < long).slice(0, 3)
  return s.length ? s : [Math.round(long * 0.75), Math.round(long * 0.5)]
}

export const defaultSide = (p: Probe) => {
  const s = resizeSides(p)
  return s.includes(LONG_SIDE) ? LONG_SIDE : s[0]
}

export function outSize(p: Probe, c: ReduceChoice): [number, number] {
  const k = c.mode === 'resize' ? Math.min(1, c.side / longSide(p)) : 1
  const w = Math.max(1, Math.round(p.width * k)), h = Math.max(1, Math.round(p.height * k))
  return p.kind === 'video' && c.mode !== 'original' ? [even(w), even(h)] : [w, h]
}

const extFor: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/webm': '.webm' }
/** The original name with the extension of the reduced file's format. */
export const reducedName = (name: string, blob: Blob) => (extFor[blob.type] ? name.replace(/\.[^.]*$/, '') + extFor[blob.type] : name)

// ---- still images -------------------------------------------------------------------------------

/**
 * A picture on a coloured screen (green / blue, to be keyed out): most of its border is one strongly
 * coloured colour. Lossy WebP / JPEG keep colour at half resolution, which bleeds the screen colour into
 * thin light details (a logo's hairlines, small text), and the key then removes them with the screen.
 */
function onScreen(src: CanvasImageSource): boolean {
  const n = 64
  const { ctx } = canvas(n, n)
  ctx.drawImage(src, 0, 0, n, n)
  const d = ctx.getImageData(0, 0, n, n).data
  const bins = new Map<number, number>()
  let all = 0
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (x > 1 && x < n - 2 && y > 1 && y < n - 2) continue
    all++
    const i = (y * n + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2]
    if (d[i + 3] < 200 || Math.max(r, g, b) - Math.min(r, g, b) < 60) continue
    const key = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5)
    bins.set(key, (bins.get(key) ?? 0) + 1)
  }
  return Math.max(0, ...bins.values()) >= all * 0.5
}

/** the smaller of PNG and lossless WebP (Chrome writes WebP at quality 1 losslessly; elsewhere it is PNG) */
async function lossless(cv: HTMLCanvasElement): Promise<Blob> {
  const [png, webp] = await Promise.all([canvasToBlob(cv, 'image/png'), canvasToBlob(cv, 'image/webp', 1).catch(() => null)])
  return webp?.type === 'image/webp' && webp.size < png.size ? webp : png
}

async function reduceImage(file: Blob, p: Probe, c: ReduceChoice): Promise<Blob> {
  const { img, url } = await loadImage(file)
  try {
    const [w, h] = outSize(p, c)
    const { c: cv, ctx } = canvas(w, h)
    ctx.drawImage(img, 0, 0, w, h)
    if (onScreen(img)) {
      // kept exact, so keying it keeps every detail; not bigger than the original when the size stays
      const out = await lossless(cv)
      return c.mode !== 'resize' && out.size >= file.size ? file : out
    }
    if (c.mode === 'resize') return canvasToBlob(cv, p.type, 0.92)
    const q = WEBP_Q[c.strength]
    const webp = await canvasToBlob(cv, 'image/webp', q)
    if (webp.type === 'image/webp') return webp
    // no WebP encoder (Safari): JPEG for opaque pictures, otherwise PNG at the new size
    return canvasToBlob(cv, p.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', q)
  } finally {
    URL.revokeObjectURL(url)
  }
}

// ---- GIF / animated WebP ------------------------------------------------------------------------

/** GIF transparency is on/off only: pixels under 50% alpha become fully transparent, the rest opaque. */
function cutAlpha(d: Uint8ClampedArray) {
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) { d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0 } else d[i + 3] = 255
  }
}

function indexFrame(data: Uint8ClampedArray, colors: number) {
  const palette = quantize(data, colors, { format: 'rgba4444', oneBitAlpha: true })
  return { index: applyPalette(data, palette, 'rgba4444'), palette, transparentIndex: palette.findIndex(x => x[3] === 0) }
}

interface RunOpts { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; /** stop after this many source frames (estimates) */ limit?: number }

/**
 * Frames are written as changes only (like the GIFs they come from): pixels that stay within
 * `tol` of what is already shown are left transparent so the previous frame shows through.
 * When a pixel turns transparent the previous frame has to be cleared instead, so that frame is
 * written whole. Writing every frame whole made resized GIFs bigger than the original.
 */
async function reduceAnim(file: Blob, p: Probe, c: ReduceChoice, o: RunOpts): Promise<{ blob: Blob; read: number }> {
  const dec = new ImageDecoder({ data: await file.arrayBuffer(), type: p.type })
  try {
    await dec.tracks.ready
    await dec.completed
    const n = Math.min(dec.tracks.selectedTrack?.frameCount ?? 1, o.limit ?? Infinity)
    const [w, h] = outSize(p, c)
    const { ctx } = canvas(w, h)
    const colors = c.mode === 'compress' ? GIF_COLORS[c.strength] : 256
    const tol = c.mode === 'compress' ? GIF_TOL[c.strength] : 8
    // strong compression keeps every other frame, each shown twice as long
    const step = c.mode === 'compress' && c.strength === 'strong' ? 2 : 1
    const gif = GIFEncoder()
    /** the colour the GIF shows at every pixel so far (palette colours, not the source's) */
    let base: Uint8ClampedArray | null = null
    let pending: (ReturnType<typeof indexFrame> & { delay: number; dispose: number }) | null = null
    const flush = () => {
      if (!pending) return
      gif.writeFrame(pending.index, w, h, {
        palette: pending.palette, delay: pending.delay, repeat: 0, dispose: pending.dispose,
        transparent: pending.transparentIndex >= 0, transparentIndex: Math.max(0, pending.transparentIndex),
      })
    }
    for (let i = 0; i < n; i++) {
      if (o.signal?.aborted) throw new ReduceCancelled()
      const { image } = await dec.decode({ frameIndex: i })
      // browsers play 0/10 ms GIF delays at 100 ms, so match that
      const delay = image.duration && image.duration > 10_000 ? image.duration / 1000 : 100
      if (i % step === 0) {
        ctx.clearRect(0, 0, w, h)
        ctx.drawImage(image, 0, 0, w, h)
        const cur = ctx.getImageData(0, 0, w, h).data
        cutAlpha(cur)
        let delta = !!base
        for (let k = 3; delta && k < cur.length; k += 4) if (cur[k] === 0 && base![k] !== 0) delta = false
        // 1 = keep this frame under the next one, 2 = clear it first; the last frame stays 2 for the loop
        if (pending) pending.dispose = delta ? 1 : 2
        flush()
        if (delta) {
          const b = base!
          for (let k = 0; k < cur.length; k += 4) {
            if (cur[k + 3] !== 0 && b[k + 3] !== 0 && Math.abs(cur[k] - b[k]) <= tol && Math.abs(cur[k + 1] - b[k + 1]) <= tol && Math.abs(cur[k + 2] - b[k + 2]) <= tol) {
              cur[k] = cur[k + 1] = cur[k + 2] = cur[k + 3] = 0
            }
          }
        } else base = new Uint8ClampedArray(cur.length)
        const f = indexFrame(cur, colors)
        // what is on screen once this frame is drawn
        const b = base!
        for (let px = 0, k = 0; px < f.index.length; px++, k += 4) {
          const ix = f.index[px]
          if (ix === f.transparentIndex) continue
          const col = f.palette[ix]
          b[k] = col[0]; b[k + 1] = col[1]; b[k + 2] = col[2]; b[k + 3] = 255
        }
        pending = { ...f, delay, dispose: 2 }
      } else if (pending) pending.delay += delay
      image.close()
      o.onProgress?.(i + 1, n)
      await tick()
    }
    flush()
    gif.finish()
    return { blob: new Blob([gif.bytes() as Uint8Array<ArrayBuffer>], { type: 'image/gif' }), read: n }
  } finally {
    dec.close()
  }
}

// ---- video --------------------------------------------------------------------------------------

const videoBitrate = (p: Probe, c: ReduceChoice) => {
  const [w, h] = outSize(p, c)
  return Math.round(Math.max(300_000, w * h * FPS * VIDEO_BPP[c.mode === 'resize' ? 'resize' : c.strength]))
}

/**
 * Play the video (sped up) and grab every frame it shows. Much faster than seeking to each frame.
 * Frames the browser skips under load simply show a little longer in the result.
 */
function capturePlaying(v: HTMLVideoElement, grab: (t: number) => void, encoder: VideoEncoder, signal: AbortSignal | undefined, failed: () => Error | null) {
  return new Promise<void>((resolve, reject) => {
    const stop = (e?: Error) => { v.pause(); v.onended = null; if (e) reject(e); else resolve() }
    let shown = -1
    const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
      if (signal?.aborted) return stop(new ReduceCancelled())
      const err = failed()
      if (err) return stop(err)
      grab(meta.mediaTime)
      // frames are being skipped at double speed: play at normal speed
      if (shown >= 0 && meta.presentedFrames - shown > 1) v.playbackRate = 1
      shown = meta.presentedFrames
      if (v.ended) return
      v.requestVideoFrameCallback(onFrame)
      // let the encoder catch up instead of dropping frames
      if (encoder.encodeQueueSize > 12) {
        v.pause()
        const wait = () => (encoder.encodeQueueSize > 4 ? setTimeout(wait, 4) : void v.play().catch(stop))
        wait()
      }
    }
    v.loop = false
    v.playbackRate = 2
    v.onended = () => stop()
    v.requestVideoFrameCallback(onFrame)
    v.play().catch(stop)
  })
}

async function reduceVideo(file: Blob, p: Probe, c: ReduceChoice, o: RunOpts): Promise<Blob> {
  const url = URL.createObjectURL(file)
  const v = await openVideo(url).catch(e => { URL.revokeObjectURL(url); throw e })
  try {
    const [w, h] = outSize(p, c)
    const { c: cv, ctx } = canvas(w, h)
    const config = await pickAvcConfig(w, h, FPS, videoBitrate(p, c))
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: w, height: h, frameRate: FPS }, fastStart: 'in-memory',
      // played frames rarely start exactly at 0
      firstTimestampBehavior: 'offset' })
    let failure: Error | null = null
    const encoder = new VideoEncoder({
      output: (chunk, meta) => { try { muxer.addVideoChunk(chunk, meta) } catch (e) { failure ??= e instanceof Error ? e : new Error(String(e)) } },
      error: e => { failure = e instanceof Error ? e : new Error(String(e)) },
    })
    encoder.configure(config)
    let last = -1, lastKey = -Infinity
    /** draw the video's current frame (at `t` seconds of the video) and encode it */
    const grab = (t: number) => {
      if (t <= last) return
      last = t
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(v, 0, 0, w, h)
      const keyFrame = t - lastKey >= 2
      if (keyFrame) lastKey = t
      // nominal length; the muxer uses the gap to the next frame instead
      const frame = new VideoFrame(cv, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / FPS) })
      encoder.encode(frame, { keyFrame })
      frame.close()
      o.onProgress?.(Math.min(p.duration, t) * 1000 | 0, p.duration * 1000 | 0)
    }
    try {
      if ('requestVideoFrameCallback' in v) await capturePlaying(v, grab, encoder, o.signal, () => failure)
      else {
        // no frame callbacks: seek frame by frame (slow, every seek decodes from the last keyframe)
        const total = Math.max(1, Math.floor(p.duration * FPS))
        for (let i = 0; i < total; i++) {
          if (o.signal?.aborted) throw new ReduceCancelled()
          if (failure) throw failure
          await seek(v, i / FPS)
          grab(i / FPS)
          while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 4))
        }
      }
      await encoder.flush()
      if (failure) throw failure
    } finally {
      if (encoder.state !== 'closed') encoder.close()
    }
    muxer.finalize()
    return new Blob([muxer.target.buffer], { type: 'video/mp4' })
  } finally {
    v.removeAttribute('src')
    v.load()
    URL.revokeObjectURL(url)
  }
}

// ---- public -------------------------------------------------------------------------------------

export interface Estimate {
  bytes: number
  /** the size of the real result (still images are simply encoded) rather than a projection */
  exact: boolean
  /** still images: the encoded result, reused when this choice is applied */
  blob?: Blob
}

/** How big the result of a choice will be. */
export async function estimate(file: Blob, p: Probe, c: ReduceChoice, target: ReduceTarget = 'media'): Promise<Estimate> {
  if (c.mode === 'original') return { bytes: file.size, exact: true }
  if (target === 'stinger' && p.kind === 'video') {
    const { stingerVideoBitrate, stingerAudioBitrate } = await import('./stinger')
    const [w, h] = outSize(p, c)
    // VP9 stores transparency as a second stream: about 45 % more for a transparent stinger (measured)
    const bps = stingerVideoBitrate(w, h, c) * (p.alpha ? 1.45 : 1) + (p.audio ? stingerAudioBitrate(c) : 0)
    return { bytes: Math.round(bps * p.duration / 8 * 1.03), exact: false }
  }
  if (p.kind === 'image') {
    const blob = await reduceImage(file, p, c)
    return { bytes: blob.size, exact: true, blob }
  }
  if (p.kind === 'video') return { bytes: Math.round(videoBitrate(p, c) * p.duration / 8 * 1.02), exact: false }
  // animations: encode the first few frames and scale up
  const { blob, read } = await reduceAnim(file, p, c, { limit: 8 })
  return { bytes: Math.round(blob.size * p.frames / read), exact: read >= p.frames }
}

/** Apply a choice. The result keeps the original name with the new format's extension. */
export async function reduceMedia(file: Blob, name: string, p: Probe, c: ReduceChoice, o: RunOpts = {}, target: ReduceTarget = 'media'): Promise<{ blob: Blob; name: string }> {
  if (c.mode === 'original') return { blob: file, name }
  if (target === 'stinger' && p.kind === 'video') {
    // WebM (VP9 with alpha + Opus): loaded only now, it is big
    const { reduceStinger, StingerCancelled, stingerVideoBitrate, stingerAudioBitrate, verifyVisible } = await import('./stinger')
    const [w, h] = outSize(p, c)
    if (p.ffmpeg) {
      // a format WebCodecs can't read (ProRes…): ffmpeg in WebAssembly, loaded only now
      const { convertStinger, ConvertCancelled } = await import('./ffmpegConvert')
      try {
        const blob = await convertStinger(file, {
          width: w, height: h, alpha: p.alpha, audio: !!p.audio, videoBps: stingerVideoBitrate(w, h, c), audioBps: stingerAudioBitrate(c),
          signal: o.signal, onProgress: k => o.onProgress?.(Math.round(k * 1000), 1000),
        })
        if (!(await verifyVisible(blob, !p.alpha))) throw new Error('The converted stinger shows no picture. Export it as WebM (VP9 with alpha) from your video app instead.')
        return { blob, name: reducedName(name, blob) }
      } catch (e) {
        if (e instanceof ConvertCancelled) throw new ReduceCancelled()
        throw e
      }
    }
    try {
      const blob = await reduceStinger(file, w, h, c, p.alpha, { signal: o.signal, onProgress: k => o.onProgress?.(Math.round(k * 1000), 1000) })
      return { blob, name: reducedName(name, blob) }
    } catch (e) {
      if (e instanceof StingerCancelled) throw new ReduceCancelled()
      throw e
    }
  }
  const blob = p.kind === 'image' ? await reduceImage(file, p, c)
    : p.kind === 'anim' ? (await reduceAnim(file, p, c, o)).blob
    : await reduceVideo(file, p, c, o)
  return { blob, name: reducedName(name, blob) }
}
