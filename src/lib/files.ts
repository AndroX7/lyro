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

/** the file input of the picker that is open (kept referenced, see pickFile) */
let openPicker: HTMLInputElement | null = null

/**
 * Open the system file picker. The input is put in the page (hidden) and kept referenced until a file is
 * picked: Safari garbage-collects a detached input while its dialog is open, and then the chosen file
 * never arrives (the picker closed and nothing happened).
 */
export function pickFile(accept: string): Promise<File | null> {
  return pickFiles(accept, false).then(f => f[0] ?? null)
}

/** The system file picker, several files at once (`many`); resolves to the files picked (none when cancelled). */
export function pickFiles(accept: string, many = true): Promise<File[]> {
  return new Promise(resolve => {
    openPicker?.remove()
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = many
    input.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0'
    input.tabIndex = -1
    input.setAttribute('aria-hidden', 'true')
    openPicker = input
    let done = false
    const finish = (f: File[]) => {
      if (done) return
      done = true
      resolve(f)
      // removed a moment later: Safari reads the file list after the event
      setTimeout(() => { input.remove(); if (openPicker === input) openPicker = null }, 1000)
    }
    // Safari fires 'input' in some versions, 'change' in others
    input.addEventListener('change', () => finish([...input.files ?? []]))
    input.addEventListener('input', () => finish([...input.files ?? []]))
    input.addEventListener('cancel', () => finish([]))
    document.body.appendChild(input)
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
