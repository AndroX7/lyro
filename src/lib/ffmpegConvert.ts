import { FFmpeg } from '@ffmpeg/ffmpeg'
import { fetchFile, toBlobURL } from '@ffmpeg/util'

/**
 * Converting stingers the browser itself can't decode (Apple ProRes .mov from After Effects /
 * Premiere, …) into WebM VP8 with transparency + Opus, which OBS's Browser Source plays.
 * VP8, not VP9: libvpx-vp9 crashes in ffmpeg.wasm (memory access out of bounds), VP8 alpha converts a
 * 2-second 1080p ProRes 4444 in about 8 s. Uses
 * ffmpeg compiled to WebAssembly; its core (~30 MB) is downloaded from a CDN the first time a file
 * needs it, and cached by the browser. Nothing here is loaded unless such a file is uploaded.
 */

const CORE = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm'

let ff: FFmpeg | null = null
let loading: Promise<FFmpeg> | null = null

function load(onStatus?: (s: string) => void): Promise<FFmpeg> {
  if (ff?.loaded) return Promise.resolve(ff)
  if (loading) return loading
  const p = (async () => {
    onStatus?.('Downloading the converter (once)…')
    const f = new FFmpeg()
    await f.load({
      coreURL: await toBlobURL(`${CORE}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${CORE}/ffmpeg-core.wasm`, 'application/wasm'),
    })
    ff = f
    return f
  })()
  loading = p
  void p.catch(() => {}).finally(() => { if (loading === p) loading = null })
  return p
}

export class ConvertCancelled extends Error { constructor() { super('Cancelled.') } }

export interface ConvertOptions {
  width: number
  height: number
  alpha: boolean
  audio: boolean
  videoBps: number
  audioBps: number
  signal?: AbortSignal
  /** 0..1 */
  onProgress?: (k: number) => void
  onStatus?: (s: string) => void
}

/** Convert `file` to WebM (VP8, with alpha when it has it; Opus sound) at width × height. */
export async function convertStinger(file: Blob, o: ConvertOptions): Promise<Blob> {
  if (o.signal?.aborted) throw new ConvertCancelled()
  const f = await load(o.onStatus)
  const onAbort = () => { f.terminate(); ff = null }
  o.signal?.addEventListener('abort', onAbort)
  const progress = ({ progress }: { progress: number }) => o.onProgress?.(Math.min(1, Math.max(0, progress)))
  f.on('progress', progress)
  try {
    o.onStatus?.('Converting…')
    await f.writeFile('in', await fetchFile(file))
    const args = [
      '-i', 'in',
      '-vf', `scale=${o.width}:${o.height}:flags=lanczos`,
      '-c:v', 'libvpx', '-pix_fmt', o.alpha ? 'yuva420p' : 'yuv420p',
      // VP8 needs a bit more than the VP9 budget for the same look
      '-b:v', String(Math.round(o.videoBps * 1.3)),
      // alpha needs alt-ref frames off; realtime speed keeps the in-browser encode quick
      '-auto-alt-ref', '0', '-deadline', 'realtime', '-cpu-used', '6',
      ...(o.audio ? ['-c:a', 'libopus', '-b:a', String(o.audioBps)] : ['-an']),
      'out.webm',
    ]
    const code = await f.exec(args)
    if (o.signal?.aborted) throw new ConvertCancelled()
    if (code !== 0) throw new Error('The converter could not convert this video.')
    const data = await f.readFile('out.webm')
    await f.deleteFile('in').catch(() => {})
    await f.deleteFile('out.webm').catch(() => {})
    return new Blob([data as Uint8Array<ArrayBuffer>], { type: 'video/webm' })
  } catch (e) {
    if (o.signal?.aborted) throw new ConvertCancelled()
    throw e
  } finally {
    o.signal?.removeEventListener('abort', onAbort)
    ff?.off('progress', progress)
  }
}
