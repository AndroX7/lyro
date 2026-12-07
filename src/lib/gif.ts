import { applyPalette, quantize, type Palette } from 'gifenc'

export interface GifFrame {
  index: Uint8Array
  palette: Palette
  /** -1 when the frame has no transparent pixels */
  transparentIndex: number
}

/**
 * Turn RGBA pixels into one indexed GIF frame. GIF allows max 256 colours and
 * fully on/off transparency, so semi-transparent edges (anti-aliasing, glows) are
 * flattened onto `matte` first. Otherwise they'd become bright fringes once forced opaque.
 */
export function prepareGifFrame(img: ImageData, matte = '#000000', threshold = 96): GifFrame {
  const src = img.data
  const mr = parseInt(matte.slice(1, 3), 16), mg = parseInt(matte.slice(3, 5), 16), mb = parseInt(matte.slice(5, 7), 16)
  const data = new Uint8ClampedArray(src.length)
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3]
    if (a < threshold) continue // stays 0,0,0,0 = transparent
    const k = a / 255
    data[i] = src[i] * k + mr * (1 - k)
    data[i + 1] = src[i + 1] * k + mg * (1 - k)
    data[i + 2] = src[i + 2] * k + mb * (1 - k)
    data[i + 3] = 255
  }
  const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true })
  const index = applyPalette(data, palette, 'rgba4444')
  return { index, palette, transparentIndex: palette.findIndex(c => c[3] === 0) }
}
