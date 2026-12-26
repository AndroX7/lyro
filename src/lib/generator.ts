import { useStore } from '../store'
import type { Doc, GenFx, Layer, TextLayer } from '../types'
import { DEFAULT_GEN_FX, newFrameLayer, newTextLayer, uid } from './layers'
import generatorUrl from '../assets/generator.png'
import { MEDIA_ACCEPT, loadAsset } from './media'
import { pickFile } from './files'

/**
 * Linked counters: a round icon (a frame) and a count (a text layer) that share a `link` id but are
 * placed anywhere independently. The count lives in the text itself, so it can be styled, worded and
 * animated like any other text.
 *
 *  - generator: the bundled generator icon, a number counting down from 5 to 0
 *  - hook counter (`countMode: 'roman'`): your own picture, a Roman numeral counting up from empty
 *    through I, II to III. It is drawn as 3D claw marks (fxart.ts): white at I and II, bloody at III,
 *    when the picture also gets the eliminated look (grey, skull).
 */

/** the bundled generator picture, shared by every generator (and uploaded once for live links) */
export const GENERATOR_ASSET = 'A_generator'
export const DEFAULT_COUNT = 5
export const HOOK_MAX = 3

const toast = (m: string) => useStore.getState().showToast(m)

/* ---------- reading / writing the count in the text ---------- */

/** the last number in the text */
const LAST_NUMBER = /(\d+)(?![\s\S]*\d)/
/** the last standalone Roman numeral I, II or III (other words with an I in them are left alone) */
const LAST_ROMAN = /(?<![A-Za-z])(III|II|I)(?![A-Za-z])(?![\s\S]*(?<![A-Za-z])(?:III|II|I)(?![A-Za-z]))/
const ROMAN = ['', 'I', 'II', 'III'] // 0 = no hook yet: empty

export const isHook = (t: TextLayer | undefined) => t?.countMode === 'roman'
export const toRoman = (n: number) => ROMAN[Math.max(0, Math.min(HOOK_MAX, n))]

export function countOf(t: TextLayer): number | null {
  if (isHook(t)) { const m = t.text.match(LAST_ROMAN); return m ? m[1].length : 0 }
  const m = t.text.match(LAST_NUMBER)
  return m ? Number(m[1]) : null
}

function withCount(t: TextLayer, n: number) {
  if (isHook(t)) {
    const v = toRoman(n)
    // the numeral is replaced in place; with none yet (count 0) it goes after any wording ("HOOK " + "I")
    if (LAST_ROMAN.test(t.text)) return t.text.replace(LAST_ROMAN, v).replace(/\s+$/, n ? '' : ' ').replace(/^\s+$/, '')
    return t.text.trim() ? `${t.text.trimEnd()} ${v}`.trimEnd() : v
  }
  return LAST_NUMBER.test(t.text) ? t.text.replace(LAST_NUMBER, String(n)) : String(n)
}

/** lowest / highest / starting value */
const range = (t: TextLayer) => (isHook(t) ? { min: 0, max: HOOK_MAX } : { min: 0, max: 999 })
/** a hook counter always starts empty (older ones saved a start of I) */
const startOf = (t: TextLayer) => (isHook(t) ? 0 : t.countFrom ?? DEFAULT_COUNT)

/* ---------- finding counters ---------- */

export const linkedLayers = (doc: Doc, link: string) => doc.layers.filter(l => l.link === link)
/** the number: the linked text that carries a counter (a hook counter can also have a player-name text) */
const isCountText = (l: Layer): l is TextLayer => l.kind === 'text' && (l.countMode != null || l.countFrom != null)
export const counterText = (doc: Doc, link: string) =>
  doc.layers.find((l): l is TextLayer => l.link === link && isCountText(l))
  ?? doc.layers.find((l): l is TextLayer => l.link === link && l.kind === 'text') // older generators
/** a hook counter's player name: any other linked text. Counting, eliminating and resetting never touch it. */
export const counterName = (doc: Doc, link: string) => {
  const count = counterText(doc, link)
  return doc.layers.find((l): l is TextLayer => l.link === link && l.kind === 'text' && l !== count)
}
export const counterIcon = (doc: Doc, link: string) => doc.layers.find(l => l.link === link && l.kind === 'frame')

/** every counter (generators and hook counters) in the project, top-most first */
export function generators(doc: Doc) {
  const links: string[] = []
  for (const l of doc.layers) if (l.link && !links.includes(l.link)) links.push(l.link)
  return links
}

/** the counter a selection belongs to (one linked layer, or the linked pair) */
export function selectedGenerator(doc: Doc, sel: string[]): string | null {
  const picked = doc.layers.filter(l => sel.includes(l.id))
  const link = picked[0]?.link
  return link && picked.every((l: Layer) => l.link === link) ? link : null
}

/* ---------- adding ---------- */

export async function ensureGeneratorAsset() {
  const s = useStore.getState()
  if (s.assets[GENERATOR_ASSET]) return
  const blob = await (await fetch(generatorUrl)).blob()
  s.addAsset(await loadAsset(blob, 'generator.png', GENERATOR_ASSET))
}

/** where the n-th counter goes: in rows, so new ones do not land on top of each other */
function slot(n: number) {
  const { width: W, height: H } = useStore.getState().doc
  const side = Math.round(Math.min(W, H) / 8)
  const margin = Math.round(Math.min(W, H) * 0.06)
  return {
    side,
    x: margin + ((n - 1) % 5) * Math.round(side * 2.4),
    y: margin + (Math.floor((n - 1) / 5) % 4) * Math.round(side * 1.4),
  }
}

/**
 * A counter's layers (top first: its name, its number, its picture), placed at `x, y` with the picture
 * `side` px: the number to the right of the picture, the name (hook counters) under it, all linked.
 */
export function counterLayers(icon: Parameters<typeof newFrameLayer>[0], text: Parameters<typeof newTextLayer>[0], at: { side: number; x: number; y: number }, index: number, name?: string): Layer[] {
  const { side, x, y } = at
  const size = Math.round(side * 0.82)
  const link = uid('K')
  const iconL = newFrameLayer({ shape: 'circle', w: side, h: side, x, y, link, border: true, borderW: Math.max(2, Math.round(side * 0.05)), ...icon }, index)
  const textL = newTextLayer({
    link, font: 'Bebas Neue', size, w: Math.round(side * 1.1), align: 'left',
    x: x + (iconL.w ?? side) + Math.round(side * 0.18), y: y + Math.round(((iconL.h ?? side) - size * 1.1) / 2),
    stroke: true, strokeC: '#000000', strokeW: Math.max(2, Math.round(size * 0.05)), ...text,
  }, index + 1)
  // a player name under the picture (hook counters): linked like the rest, but counting leaves it alone
  const nameSize = Math.round(side * 0.3)
  const nameL = name == null ? null : newTextLayer({
    link, name: `${icon.name ?? 'Player'} name`, text: name, font: 'Bebas Neue', size: nameSize, align: 'left',
    w: Math.round(side * 2.4), x, y: y + (iconL.h ?? side) + Math.round(side * 0.1),
    stroke: true, strokeC: '#000000', strokeW: Math.max(2, Math.round(nameSize * 0.08)),
  }, index + 2)
  return nameL ? [nameL, textL, iconL] : [textL, iconL]
}

function placePair(icon: Parameters<typeof newFrameLayer>[0], text: Parameters<typeof newTextLayer>[0], n: number, name?: string) {
  const s = useStore.getState()
  const layers = counterLayers(icon, text, slot(n), s.doc.layers.length, name)
  s.insertLayers(layers, {})
  // select just the icon: dragging it then moves only the icon (the number stays where it is)
  useStore.getState().select(layers[layers.length - 1].id)
}

/** Add a generator: the round icon and its count (5), side by side. */
export async function addGenerator() {
  if (!useStore.getState().bg) return
  try {
    await ensureGeneratorAsset()
  } catch {
    return toast('The generator picture could not be loaded.')
  }
  const n = generators(useStore.getState().doc).length + 1
  placePair(
    { name: `Generator ${n}`, assetId: GENERATOR_ASSET, borderC: '#7a0d12' },
    { name: `Generator ${n} count`, text: String(DEFAULT_COUNT), countFrom: DEFAULT_COUNT, genFx: { ...DEFAULT_GEN_FX } },
    n,
  )
  toast('Generator added. Double-click its icon (or press −) to count down; move the icon and the number anywhere.')
}

/** Add a hook counter: pick a picture for the round icon; its count starts at I. */
export async function addHookCounter() {
  if (!useStore.getState().bg) return
  const file = await pickFile(MEDIA_ACCEPT)
  if (!file) return
  let assetId: string
  try {
    const asset = await loadAsset(file, file.name, uid('A'))
    useStore.getState().addAsset(asset)
    assetId = asset.id
  } catch (e) {
    return toast(e instanceof Error ? e.message : 'That file could not be read.')
  }
  const doc = useStore.getState().doc
  const n = generators(doc).length + 1
  const k = doc.layers.filter(l => l.kind === 'text' && l.countMode === 'roman').length + 1
  // the picture as it is: its own proportions, no round crop, no border
  const img = useStore.getState().assets[assetId].img
  const { side } = slot(n)
  const ar = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1
  placePair(
    { name: `Survivor ${k}`, assetId, shape: 'rect', border: false, w: Math.round(ar >= 1 ? side : side * ar), h: Math.round(ar >= 1 ? side / ar : side) },
    { name: `Survivor ${k} hooks`, text: '', countFrom: 0, countMode: 'roman', clawC: '#a3000f' },
    n,
    `Player ${k}`,
  )
  toast('Hook counter added (no hooks yet). Each +1 adds a claw mark; at III they turn bloody and the picture is eliminated.')
}

/* ---------- counting ---------- */

/**
 * Set a counter's value. For a hook counter, III turns the numeral into claw marks and puts the eliminated
 * look on its picture; anything below clears both. One undo step.
 */
function setCount(link: string, n: number) {
  const s = useStore.getState()
  const t = counterText(s.doc, link)
  if (!t) return
  const changed: Layer[] = [{ ...t, text: withCount(t, n), ...(isHook(t) ? { claw: n >= HOOK_MAX } : {}) }]
  const icon = counterIcon(s.doc, link)
  if (isHook(t) && icon && !!icon.dead !== n >= HOOK_MAX) {
    const { dead: _dead, ...rest } = icon
    changed.push(n >= HOOK_MAX ? { ...rest, dead: true } as Layer : rest as Layer)
  }
  s.putLayers(changed)
  s.commit()
}

/** Count by `delta` within the counter's range (generator 0…999, hook counter I…III). */
export function stepCounter(link: string, delta: number) {
  const t = counterText(useStore.getState().doc, link)
  if (!t) return toast('This counter has no number any more. Add a new one.')
  const { min, max } = range(t)
  const now = countOf(t) ?? startOf(t)
  const next = Math.max(min, Math.min(max, now + delta))
  if (next === now) return toast(isHook(t) ? (now >= max ? 'Already at III.' : 'No hooks yet.') : now === 0 ? 'Already at 0.' : 'That is the maximum.')
  setCount(link, next)
  if (isHook(t) && next >= max) toast('Eliminated (III).')
  else if (!isHook(t) && t.genFx && next === t.genFx.fixAt) toast('Generator fixed!')
  else if (!isHook(t) && next === 0) toast('Generator done (0).')
}

/** The counter's natural "next": a generator counts down, a hook counter counts up. */
export const advanceCounter = (link: string) => {
  const t = counterText(useStore.getState().doc, link)
  stepCounter(link, isHook(t) ? 1 : -1)
}

/** Hook counter: straight to III, claw marks, picture eliminated. */
export function eliminateNow(link: string) {
  const t = counterText(useStore.getState().doc, link)
  if (!t || !isHook(t)) return
  if (countOf(t) === HOOK_MAX && t.claw) return toast('Already eliminated.')
  setCount(link, HOOK_MAX)
  toast('Eliminated.')
}

/** Back to its starting count (generator: Start from; hook counter: empty, claws and mark cleared). */
export function resetCounter(link: string) {
  const t = counterText(useStore.getState().doc, link)
  if (!t) return
  setCount(link, startOf(t))
}

/** Set a hook counter's player name (adds the name text if this counter has none yet). */
export function setPlayerName(link: string, text: string, commit = false) {
  const s = useStore.getState()
  const name = counterName(s.doc, link)
  if (name) s.setLayer(name.id, { text })
  if (commit) s.commit()
}

/** Older hook counters had no name text: add one under the picture. */
export function addPlayerName(link: string) {
  const s = useStore.getState()
  const icon = counterIcon(s.doc, link)
  if (!icon || counterName(s.doc, link)) return
  const { side } = slot(1)
  const size = Math.round(side * 0.3)
  const l = newTextLayer({
    link, name: `${icon.name} name`, text: 'Player', font: 'Bebas Neue', size, align: 'left',
    w: Math.round(side * 2.4), x: icon.x ?? 0, y: (icon.y ?? 0) + (icon.kind === 'frame' ? icon.h : side) + Math.round(side * 0.1),
    stroke: true, strokeC: '#000000', strokeW: Math.max(2, Math.round(size * 0.08)),
  }, s.doc.layers.length)
  s.insertLayers([l], {})
  useStore.getState().select(icon.id)
}

/** Generator: switch its repair effects on (fixed at 0, or at the start when it counts up from 0) or off. */
export function toggleGenFx(link: string) {
  const s = useStore.getState()
  const t = counterText(s.doc, link)
  if (!t || isHook(t)) return
  s.setLayer(t.id, { genFx: t.genFx ? null : { ...DEFAULT_GEN_FX, fixAt: (t.countFrom ?? DEFAULT_COUNT) === 0 ? DEFAULT_COUNT : 0 } })
  s.commit()
}

/** Generator: change its repair effects' settings. */
export function setGenFx(link: string, patch: Partial<GenFx>, commit = false) {
  const s = useStore.getState()
  const t = counterText(s.doc, link)
  if (!t?.genFx) return
  s.setLayer(t.id, { genFx: { ...t.genFx, ...patch } })
  if (commit) s.commit()
}

/** Generator: set the starting count (and show it). */
export function setCounterStart(link: string, from: number) {
  const s = useStore.getState()
  const t = counterText(s.doc, link)
  if (!t || isHook(t)) return
  const n = Math.max(0, Math.min(999, Math.round(from)))
  s.setLayer(t.id, { countFrom: n, text: withCount(t, n) })
}
