import { useStore } from '../store'
import type { Doc, Layer, TextLayer } from '../types'
import { newFrameLayer, newTextLayer, uid } from './layers'
import generatorUrl from '../assets/generator.png'
import { loadAsset } from './media'

/**
 * Generator counters: a round generator icon (a frame) and a count (a text layer), linked by a
 * shared `link` id but placed anywhere independently. The count lives in the text itself (its last
 * number), so the text can be styled, worded ("GEN 5") and animated like any other text.
 */

/** the bundled generator picture, shared by every generator (and uploaded once for live links) */
export const GENERATOR_ASSET = 'A_generator'
export const DEFAULT_COUNT = 5

const toast = (m: string) => useStore.getState().showToast(m)

/** the last number in the text */
const LAST_NUMBER = /(\d+)(?![\s\S]*\d)/
export const countOf = (t: TextLayer): number | null => { const m = t.text.match(LAST_NUMBER); return m ? Number(m[1]) : null }
const withCount = (t: TextLayer, n: number) => (LAST_NUMBER.test(t.text) ? t.text.replace(LAST_NUMBER, String(n)) : String(n))

export const linkedLayers = (doc: Doc, link: string) => doc.layers.filter(l => l.link === link)
export const counterText = (doc: Doc, link: string) => doc.layers.find((l): l is TextLayer => l.link === link && l.kind === 'text')
export const counterIcon = (doc: Doc, link: string) => doc.layers.find(l => l.link === link && l.kind === 'frame')

/** every generator in the project, top-most first */
export function generators(doc: Doc) {
  const links: string[] = []
  for (const l of doc.layers) if (l.link && !links.includes(l.link)) links.push(l.link)
  return links
}

async function ensureGeneratorAsset() {
  const s = useStore.getState()
  if (s.assets[GENERATOR_ASSET]) return
  const blob = await (await fetch(generatorUrl)).blob()
  s.addAsset(await loadAsset(blob, 'generator.png', GENERATOR_ASSET))
}

/** Add a generator: the round icon and its count (5), side by side, selected together. */
export async function addGenerator() {
  const s = useStore.getState()
  if (!s.bg) return
  try {
    await ensureGeneratorAsset()
  } catch {
    return toast('The generator picture could not be loaded.')
  }
  const { width: W, height: H } = useStore.getState().doc
  const n = generators(useStore.getState().doc).length + 1
  const side = Math.round(Math.min(W, H) / 8)
  const margin = Math.round(Math.min(W, H) * 0.06)
  // new generators line up in rows so they do not land on top of each other
  const x = margin + ((n - 1) % 5) * Math.round(side * 2.4)
  const y = margin + (Math.floor((n - 1) / 5) % 4) * Math.round(side * 1.4)
  const link = uid('K')
  const size = Math.round(side * 0.82)
  const icon = newFrameLayer({
    name: `Generator ${n}`, shape: 'circle', w: side, h: side, x, y, assetId: GENERATOR_ASSET, link,
    border: true, borderC: '#7a0d12', borderW: Math.max(2, Math.round(side * 0.05)),
  }, s.doc.layers.length)
  const text = newTextLayer({
    name: `Generator ${n} count`, text: String(DEFAULT_COUNT), countFrom: DEFAULT_COUNT, link,
    font: 'Bebas Neue', size, w: Math.round(side * 1.1), align: 'left',
    x: x + side + Math.round(side * 0.18), y: y + Math.round((side - size * 1.1) / 2),
    stroke: true, strokeC: '#000000', strokeW: Math.max(2, Math.round(size * 0.05)),
  }, s.doc.layers.length + 1)
  useStore.getState().insertLayers([text, icon], {})
  // select just the icon: dragging it then moves only the icon (the number stays where it is)
  useStore.getState().select(icon.id)
  toast('Generator added. Double-click its icon (or press −) to count down; move the icon and the number anywhere.')
}

/** Count a generator down (-1) or up (+1), between 0 and 999. */
export function stepCounter(link: string, delta: number) {
  const s = useStore.getState()
  const t = counterText(s.doc, link)
  if (!t) return toast('This generator has no number any more. Add a new generator.')
  const now = countOf(t) ?? t.countFrom ?? DEFAULT_COUNT
  const next = Math.max(0, Math.min(999, now + delta))
  if (next === now) return toast(now === 0 ? 'Already at 0.' : 'That is the maximum.')
  s.setLayer(t.id, { text: withCount(t, next) })
  s.commit()
  if (next === 0) toast('Generator done (0).')
}

/** Back to its starting count. */
export function resetCounter(link: string) {
  const s = useStore.getState()
  const t = counterText(s.doc, link)
  if (!t) return
  s.setLayer(t.id, { text: withCount(t, t.countFrom ?? DEFAULT_COUNT) })
  s.commit()
}

/** Set the starting count (and show it). */
export function setCounterStart(link: string, from: number) {
  const s = useStore.getState()
  const t = counterText(s.doc, link)
  if (!t) return
  const n = Math.max(0, Math.min(999, Math.round(from)))
  s.setLayer(t.id, { countFrom: n, text: withCount(t, n) })
}

/** the generator a selection belongs to (one linked layer, or the linked pair) */
export function selectedGenerator(doc: Doc, sel: string[]): string | null {
  const picked = doc.layers.filter(l => sel.includes(l.id))
  const link = picked[0]?.link
  return link && picked.every((l: Layer) => l.link === link) ? link : null
}
