import type { Asset, Doc } from '../types'
import { loadImage } from './files'
import { VIDEO_TYPES, ownCopy, sniffType } from './background'
import { keyAssetIds, layerAssetIds } from './layers'
import { offByAds } from './ads'

/**
 * Assets placed on top of the overlay (image layers and frames) can be still pictures, videos
 * (MP4 / WebM / MOV) or animated GIF / WebP. Every asset keeps a still `img` (the picture itself, or
 * the first frame) for sizes, thumbnails and colour sampling; moving ones also carry `media`:
 *  - video: one muted, looping <video> that plays while it is being drawn (editor and OBS draw its
 *    current frame) and is paused once nothing has drawn it for a moment: a video on another slide,
 *    hidden, removed or in an ad that is off costs no decoding (several videos used to all keep playing)
 *  - anim:  every frame decoded up front into bitmaps, so any time can be drawn synchronously
 */

export interface VideoMedia { kind: 'video'; video: HTMLVideoElement; src: string; duration: number }
export interface AnimMedia { kind: 'anim'; frames: ImageBitmap[]; starts: number[]; duration: number }
export type Media = VideoMedia | AnimMedia

export const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', ...VIDEO_TYPES]
export const MEDIA_ACCEPT = [...MEDIA_TYPES, '.gif', '.mp4', '.webm', '.mov'].join(',')

const MAX_SIDE = 16384
/** decoded GIF frames are kept in memory; above this many pixels in total they are stored smaller */
const MAX_ANIM_PIXELS = 60_000_000

function tooLarge(w: number, h: number) {
  if (!w || !h || w > MAX_SIDE || h > MAX_SIDE) throw new Error(`File is too large (${w}×${h}). Max ${MAX_SIDE}px per side.`)
}

function playVideo(src: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, preload: 'auto', crossOrigin: 'anonymous' })
    v.onloadeddata = () => resolve(v)
    v.onerror = () => reject(new Error('This video could not be played. Use an H.264 MP4 or a WebM file.'))
    v.src = src
  })
}

/** A still copy of the current frame, as an image (for thumbnails, sizes and colour sampling). */
async function poster(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d')!.drawImage(src, 0, 0, w, h)
  const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'))
  if (!blob) throw new Error('That file could not be read.')
  return loadImage(blob)
}

async function decodeAnim(blob: Blob, type: string): Promise<AnimMedia | null> {
  if (typeof ImageDecoder === 'undefined' || !(await ImageDecoder.isTypeSupported(type).catch(() => false))) return null
  const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type })
  try {
    await decoder.tracks.ready
    await decoder.completed
    const track = decoder.tracks.selectedTrack
    if (!track || track.frameCount <= 1) return null
    const frames: ImageBitmap[] = [], starts: number[] = []
    let t = 0, k = 1
    for (let i = 0; i < track.frameCount; i++) {
      const { image } = await decoder.decode({ frameIndex: i })
      if (i === 0) {
        tooLarge(image.displayWidth, image.displayHeight)
        k = Math.min(1, Math.sqrt(MAX_ANIM_PIXELS / (image.displayWidth * image.displayHeight * track.frameCount)))
      }
      const opts: ImageBitmapOptions = k < 1 ? { resizeWidth: Math.max(1, Math.round(image.displayWidth * k)), resizeHeight: Math.max(1, Math.round(image.displayHeight * k)), resizeQuality: 'high' } : {}
      frames.push(await createImageBitmap(image, opts))
      // browsers play 0/10 ms GIF delays at 100 ms, so match that
      const d = image.duration && image.duration > 10_000 ? image.duration / 1e6 : 0.1
      image.close()
      starts.push(t)
      t += d
    }
    return { kind: 'anim', frames, starts, duration: t }
  } finally {
    decoder.close()
  }
}

/** Load an image, GIF / WebP animation or video as an asset. */
export async function loadAsset(file: Blob, name: string, id: string): Promise<Asset> {
  const type = sniffType(file, name)
  // an in-memory copy that keeps working when the original file goes away, with the type set
  // (saved projects and live uploads rely on it; .mov / .webm often come without one)
  const blob = await ownCopy(file, type)
  if (VIDEO_TYPES.includes(type)) {
    const src = URL.createObjectURL(blob)
    try {
      const video = await playVideo(src)
      tooLarge(video.videoWidth, video.videoHeight)
      if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('This video has no readable duration.')
      const { img, url } = await poster(video, video.videoWidth, video.videoHeight)
      // (it starts playing when something first draws it)
      return { id, name, blob, url, img, media: { kind: 'video', video, src, duration: video.duration } }
    } catch (e) {
      URL.revokeObjectURL(src)
      throw e
    }
  }
  const { img, url } = await loadImage(blob)
  try {
    tooLarge(img.naturalWidth, img.naturalHeight)
    const anim = type === 'image/gif' || type === 'image/webp' ? await decodeAnim(blob, type) : null
    return anim ? { id, name, blob, url, img, media: anim } : { id, name, blob, url, img }
  } catch (e) {
    URL.revokeObjectURL(url)
    throw e
  }
}

export function disposeAsset(a: Asset) {
  URL.revokeObjectURL(a.url)
  if (a.media?.kind === 'video') {
    a.media.video.pause()
    a.media.video.removeAttribute('src')
    a.media.video.load()
    URL.revokeObjectURL(a.media.src)
  }
  if (a.media?.kind === 'anim') a.media.frames.forEach(f => f.close())
}

/* ---------- videos play only while on screen ---------- */

/** when each playing video was last drawn */
const drawnAt = new Map<HTMLVideoElement, number>()
let sweeper: ReturnType<typeof setInterval> | 0 = 0
/** not drawn for this long: paused (longer than any gap between redraws while it shows) */
const IDLE_MS = 600

/** A video is being drawn (or is about to be): it plays, and stays playing while this keeps being called. */
export function touchVideo(v: HTMLVideoElement) {
  drawnAt.set(v, performance.now())
  if (v.paused && !v.ended) void v.play().catch(() => {})
  sweeper ||= setInterval(sweep, 250)
}

function sweep() {
  const now = performance.now()
  for (const [v, at] of drawnAt) {
    if (now - at < IDLE_MS) continue
    if (!v.paused) v.pause()
    drawnAt.delete(v)
  }
  if (!drawnAt.size && sweeper) { clearInterval(sweeper); sweeper = 0 }
}

const animIndex = (m: AnimMedia, t: number) => {
  const tt = ((t % m.duration) + m.duration) % m.duration
  let lo = 0, hi = m.starts.length - 1
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (m.starts[mid] <= tt) lo = mid; else hi = mid - 1 }
  return lo
}

/**
 * What to draw for an asset right now: the picture, the video's current frame, or the animation
 * frame at `t` seconds (default: the wall clock, so it simply keeps looping).
 */
export function assetFrame(a: Asset, t?: number): CanvasImageSource {
  const m = a.media
  if (!m) return a.img
  if (m.kind === 'video') { touchVideo(m.video); return m.video.readyState >= 2 ? m.video : a.img }
  return m.frames[animIndex(m, t ?? performance.now() / 1000)]
}

/** Assets of visible layers that move on their own. */
export function movingAssets(doc: Doc, assets: Record<string, Asset>): Asset[] {
  const out = new Map<string, Asset>()
  for (const l of doc.layers) {
    // (ad blocks while the break is off, and other ads' media, are not drawn)
    if (!l.visible || offByAds(doc, l)) continue
    for (const id of layerAssetIds(l)) {
      const a = assets[id]
      if (a?.media) out.set(a.id, a)
    }
  }
  // videos / GIFs on the background's green screens
  for (const id of keyAssetIds(doc.bgKey)) { const a = assets[id]; if (a?.media) out.set(a.id, a) }
  // a looping eliminated effect on screen
  const fx = doc.elimFx && doc.elimFx.loop && doc.layers.some(l => l.dead) ? assets[doc.elimFx.assetId] : undefined
  if (fx?.media) out.set(fx.id, fx)
  return [...out.values()]
}

/** Longest video / animation on the overlay, in seconds (0 if none). */
export const mediaDuration = (doc: Doc, assets: Record<string, Asset>) =>
  movingAssets(doc, assets).reduce((m, a) => Math.max(m, a.media!.duration), 0)

/**
 * Frame-exact media for exports: each video gets its own element that is seeked to every frame's
 * time (the playing one is left alone), animations are looked up by time.
 */
export function createMediaClock(doc: Doc, assets: Record<string, Asset>) {
  const videos = new Map<string, { el: HTMLVideoElement; ready: Promise<void>; duration: number }>()
  const moving = movingAssets(doc, assets)
  for (const a of moving) {
    if (a.media?.kind !== 'video') continue
    const el = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', src: a.media.src })
    const ready = new Promise<void>((res, rej) => {
      el.onloadeddata = () => res()
      el.onerror = () => rej(new Error(`The video "${a.name}" could not be read for export.`))
    })
    videos.set(a.id, { el, ready, duration: a.media.duration })
  }
  return {
    /** sources to draw at `t` seconds, keyed by asset id */
    async at(t: number): Promise<Record<string, CanvasImageSource>> {
      const out: Record<string, CanvasImageSource> = {}
      for (const a of moving) {
        const v = videos.get(a.id)
        if (!v) { out[a.id] = assetFrame(a, t); continue }
        await v.ready
        const target = Math.min(t % v.duration, Math.max(0, v.duration - 0.001))
        if (Math.abs(v.el.currentTime - target) > 0.0005) {
          await new Promise<void>(res => {
            const done = () => { v.el.removeEventListener('seeked', done); res() }
            v.el.addEventListener('seeked', done)
            v.el.currentTime = target
            setTimeout(done, 3000) // never hang on a stuck seek
          })
        }
        out[a.id] = v.el
      }
      return out
    },
    dispose() { for (const v of videos.values()) { v.el.removeAttribute('src'); v.el.load() } },
  }
}

/** 'Image', 'Video' or 'Animation', for labels */
export const assetLabel = (a: Asset | undefined) => (a?.media?.kind === 'video' ? 'Video' : a?.media ? 'Animation' : 'Image')
