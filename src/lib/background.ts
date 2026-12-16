import { loadImage } from './files'

/**
 * The overlay (bottom-most) can be:
 *  - image: PNG / JPG / WebP / single-frame GIF      → exports as PNG
 *  - video: MP4 / WebM / MOV                          → exports as GIF or MP4
 *  - anim:  animated GIF / animated WebP              → exports as GIF or MP4
 */

interface BgBase { blob: Blob; name: string; url: string; width: number; height: number }
export interface ImageBg extends BgBase { kind: 'image'; img: HTMLImageElement }
export interface VideoBg extends BgBase { kind: 'video'; video: HTMLVideoElement; duration: number }
export interface AnimBg extends BgBase {
  kind: 'anim'
  decoder: ImageDecoder
  /** start time and length of every frame, in seconds */
  frames: { t: number; d: number }[]
  duration: number
}
export type Background = ImageBg | VideoBg | AnimBg

export const isAnimated = (bg: Background | null): bg is VideoBg | AnimBg => !!bg && bg.kind !== 'image'

export const STATIC_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']
export const BACKGROUND_TYPES = [...STATIC_TYPES, 'image/gif', ...VIDEO_TYPES]
export const BACKGROUND_ACCEPT = [...BACKGROUND_TYPES, '.mp4', '.webm', '.mov', '.gif'].join(',')

const MAX_SIDE = 16384
const MAX_PIXELS = 268_000_000

function checkSize(w: number, h: number) {
  if (!w || !h || w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) {
    throw new Error(`File is too large (${w}×${h}). Max ${MAX_SIDE}px per side.`)
  }
}

/** Guess a MIME type from the extension when the OS gives none (common for .mov/.webm). */
export function sniffType(file: Blob, name = (file as File).name ?? ''): string {
  if (file.type) return file.type
  const ext = name.split('.').pop()?.toLowerCase()
  return ({ mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', gif: 'image/gif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', jpe: 'image/jpeg', pjpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp' } as Record<string, string>)[ext ?? ''] ?? ''
}

/**
 * A picked or dropped File is only a reference to the file on disk: once it is moved, deleted or
 * Safari drops access, reading it fails ("The object can not be found here."), which broke live
 * uploads and saving later on. Copy the bytes into memory right away, with the type set.
 */
export async function ownCopy(file: Blob, type: string): Promise<Blob> {
  try {
    return new Blob([await file.arrayBuffer()], { type: type || file.type })
  } catch {
    throw new Error('That file could not be read. Copy it to a normal folder (not a cloud or temporary one) and try again.')
  }
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video')
    v.muted = true
    v.loop = true
    v.playsInline = true
    v.preload = 'auto'
    v.crossOrigin = 'anonymous'
    v.onloadeddata = () => resolve(v)
    v.onerror = () => reject(new Error('This video could not be played. Use an H.264 MP4 or a WebM file.'))
    v.src = url
  })
}

async function loadAnimated(blob: Blob, type: string): Promise<Omit<AnimBg, keyof BgBase | 'kind'> & { width: number; height: number } | null> {
  if (typeof ImageDecoder === 'undefined' || !(await ImageDecoder.isTypeSupported(type))) return null
  const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type })
  await decoder.tracks.ready
  await decoder.completed
  const track = decoder.tracks.selectedTrack
  if (!track || track.frameCount <= 1) { decoder.close(); return null }
  const frames: { t: number; d: number }[] = []
  let t = 0, width = 0, height = 0
  for (let i = 0; i < track.frameCount; i++) {
    const { image } = await decoder.decode({ frameIndex: i })
    // Browsers play 0/10ms GIF delays at 100ms, so match that.
    const d = image.duration && image.duration > 10_000 ? image.duration / 1e6 : 0.1
    if (i === 0) { width = image.displayWidth; height = image.displayHeight }
    image.close()
    frames.push({ t, d })
    t += d
  }
  return { decoder, frames, duration: t, width, height }
}

export async function loadBackground(file: Blob, name: string): Promise<Background> {
  const type = sniffType(file, name)
  const blob = await ownCopy(file, type)
  const url = URL.createObjectURL(blob)
  try {
    if (VIDEO_TYPES.includes(type)) {
      const video = await loadVideo(url)
      checkSize(video.videoWidth, video.videoHeight)
      if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('This video has no readable duration.')
      return { kind: 'video', blob, name, url, video, width: video.videoWidth, height: video.videoHeight, duration: video.duration }
    }
    if (type === 'image/gif' || type === 'image/webp') {
      const anim = await loadAnimated(blob, type)
      if (anim) {
        checkSize(anim.width, anim.height)
        return { kind: 'anim', blob, name, url, ...anim }
      }
    }
    URL.revokeObjectURL(url)
    const { img, url: imgUrl } = await loadImage(blob)
    try { checkSize(img.naturalWidth, img.naturalHeight) } catch (e) { URL.revokeObjectURL(imgUrl); throw e }
    return { kind: 'image', blob, name, url: imgUrl, img, width: img.naturalWidth, height: img.naturalHeight }
  } catch (e) {
    URL.revokeObjectURL(url)
    throw e
  }
}

export function disposeBackground(bg: Background) {
  if (bg.kind === 'video') { bg.video.pause(); bg.video.removeAttribute('src'); bg.video.load() }
  if (bg.kind === 'anim') bg.decoder.close()
  URL.revokeObjectURL(bg.url)
}

/**
 * Reads background frames by time. Each consumer (editor, exporter) gets its
 * own reader so seeking in one never disturbs the other.
 */
export interface FrameReader {
  get(t: number): Promise<CanvasImageSource>
  dispose(): void
}

export function createFrameReader(bg: Background, opts: { shareVideo?: boolean } = {}): FrameReader {
  if (bg.kind === 'image') return { get: async () => bg.img, dispose: () => {} }

  if (bg.kind === 'video') {
    const video = opts.shareVideo ? bg.video : Object.assign(document.createElement('video'), { muted: true, preload: 'auto', src: bg.url })
    const ready = opts.shareVideo ? Promise.resolve() : new Promise<void>((res, rej) => {
      video.onloadeddata = () => res()
      video.onerror = () => rej(new Error('The video could not be read for export.'))
    })
    return {
      async get(t) {
        await ready
        const target = Math.min(Math.max(0, t), Math.max(0, bg.duration - 0.001))
        if (Math.abs(video.currentTime - target) > 0.0005) {
          await new Promise<void>(res => {
            const done = () => { video.removeEventListener('seeked', done); res() }
            video.addEventListener('seeked', done)
            video.currentTime = target
            setTimeout(done, 3000) // never hang on a stuck seek
          })
        }
        return video
      },
      dispose() { if (!opts.shareVideo) { video.removeAttribute('src'); video.load() } },
    }
  }

  // animated image
  let cached: { index: number; frame: VideoFrame } | null = null
  const indexAt = (t: number) => {
    const tt = ((t % bg.duration) + bg.duration) % bg.duration
    let lo = 0, hi = bg.frames.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bg.frames[mid].t <= tt) lo = mid; else hi = mid - 1 }
    return lo
  }
  return {
    async get(t) {
      const index = indexAt(t)
      if (cached?.index === index) return cached.frame
      const { image } = await bg.decoder.decode({ frameIndex: index })
      cached?.frame.close()
      cached = { index, frame: image }
      return image
    },
    dispose() { cached?.frame.close(); cached = null },
  }
}

export const formatTime = (s: number) => {
  const m = Math.floor(s / 60)
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`
}
