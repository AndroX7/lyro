/**
 * File I/O lives here so the browser implementation can be swapped for
 * native dialogs (e.g. Tauri's dialog/fs plugins) without touching the UI.
 */

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
}

export const slug = (s: string, fallback: string) =>
  s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || fallback

export function loadImage(blob: Blob): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => resolve({ img, url })
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That image could not be read.')) }
    img.src = url
  })
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality = 0.95): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not encode the image.'))), type, quality),
  )
}

/** image formats browsers, OBS and the live storage all take as they are */
export const PLAIN_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/**
 * Draw a picture in another format (SVG, AVIF, BMP…) once into a PNG, its longest side `maxSide` px at most
 * (an SVG with no size of its own gets exactly that). `name` gets the .png extension.
 */
export async function toPng(blob: Blob, type: string, name: string, maxSide: number): Promise<{ blob: Blob; name: string }> {
  const { img, url } = await loadImage(new Blob([await blob.arrayBuffer()], { type }))
  try {
    const w0 = img.naturalWidth || maxSide, h0 = img.naturalHeight || maxSide
    const k = type === 'image/svg+xml' ? maxSide / Math.max(w0, h0) : Math.min(1, maxSide / Math.max(w0, h0))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(w0 * k))
    c.height = Math.max(1, Math.round(h0 * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return { blob: await canvasToBlob(c, 'image/png'), name: name.replace(/\.[^.]*$/, '') + '.png' }
  } finally {
    URL.revokeObjectURL(url)
  }
}
