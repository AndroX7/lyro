import type { Align } from '../types'

/**
 * Text alignment shared by every text the overlay draws (text boxes, tables, chat). Left, centre and
 * right are the canvas's own; justify spreads a line's words so it fills its box from edge to edge.
 */

export const ALIGNS: Align[] = ['left', 'center', 'right', 'justify']

/** the canvas alignment a line is laid out with (a justified line starts at the left edge) */
export const canvasAlign = (a: Align): CanvasTextAlign => (a === 'justify' ? 'left' : a)

/** where a line `w` wide starts in a box [x, x + boxW] */
export const lineStart = (a: Align, x: number, boxW: number, w: number) => (a === 'right' ? x + boxW - w : a === 'center' ? x + (boxW - w) / 2 : x)

/** the anchor x for ctx.fillText with canvasAlign(a) */
export const anchorX = (a: Align, x: number, boxW: number) => (a === 'right' ? x + boxW : a === 'center' ? x + boxW / 2 : x)

/**
 * Which lines of a justified text are spread: all but the last one (like a paragraph), and none that
 * ends a paragraph (followed by an empty line). A text of a single line is spread too, so a title or
 * a table cell can be set from edge to edge.
 */
export function spreads(align: Align, lines: readonly string[], i: number) {
  if (align !== 'justify') return false
  const n = lines.length
  if (n > 1 && (i === n - 1 || !lines[i + 1].trim())) return false
  return /\S\s+\S/.test(lines[i])
}

export interface Word { t: string; x: number; at: number }

/**
 * The words of `line` spread over `w`: each with its offset from the line's start and its index in the
 * line. Null when there is nothing to spread (one word) or the words alone are wider than `w`.
 */
export function spreadWords(line: string, w: number, measure: (t: string) => number): Word[] | null {
  const found = [...line.matchAll(/\S+/g)]
  if (found.length < 2) return null
  const widths = found.map(m => measure(m[0]))
  const gap = (w - widths.reduce((a, b) => a + b, 0)) / (found.length - 1)
  if (gap <= 0) return null
  let x = 0
  return found.map((m, i) => { const word = { t: m[0], x, at: m.index }; x += widths[i] + gap; return word })
}

/** Fill one line of text in the box [x, x + w] by `align`; `spread` false keeps a justified line at the left. */
export function fillAligned(ctx: CanvasRenderingContext2D, text: string, x: number, w: number, y: number, align: Align, spread = align === 'justify') {
  const prev = ctx.textAlign
  const words = align === 'justify' && spread ? spreadWords(text, w, t => ctx.measureText(t).width) : null
  if (words) {
    ctx.textAlign = 'left'
    for (const wd of words) ctx.fillText(wd.t, x + wd.x, y)
  } else {
    ctx.textAlign = canvasAlign(align)
    ctx.fillText(text, anchorX(align, x, w), y)
  }
  ctx.textAlign = prev
}
