import { useStore } from '../store'
import type { Doc, Layer, ShapeLayer, TextLayer } from '../types'
import { DEFAULT_GEN_FX, newFrameLayer, newShapeLayer, newTextLayer } from './layers'
import { DEFAULT_COUNT, GENERATOR_ASSET, counterLayers, ensureGeneratorAsset } from './generator'
import { groupDoc } from './grouping'
import { AD_DEFAULTS, adBreakOf } from './ads'

/**
 * Game set: one click adds a whole match's components, each its own group so it can be laid out
 * freely (and every picture / number / name inside it on its own, like any hook counter):
 *
 *   Game set
 *   ├─ Scoreboard: a generator, the killer's name tag (picture + name), four survivors' hook counters
 *   └─ Ads: the ad break panels, shown only during a break (Show ads / Hide ads)
 *       ├─ Side panel: hero art, name + role, "why this pick", three titled explanations
 *       ├─ Combo: title, two heroes with names and "+", synergy title and explanation
 *       └─ Counter pick: a hero with its name, title and explanation, and a mascot picture
 *
 * The ad panels are laid out for the break's default size: a column on the left and a band along the
 * bottom, around the main picture shrunk into the top-right corner.
 */

const toast = (m: string) => useStore.getState().showToast(m)

const GOLD: [string, string] = ['#fff1c1', '#c99a3e']

export async function addGameSet() {
  const s0 = useStore.getState()
  if (!s0.bg) return toast('Import an overlay (or make a blank canvas) first.')
  try { await ensureGeneratorAsset() } catch { return toast('The generator picture could not be loaded.') }
  const s = useStore.getState()
  const { width: W, height: H } = s.doc
  // designed on 1920 × 1080, fitted to this canvas
  const sx = W / 1920, sy = H / 1080, u = Math.min(sx, sy)
  const X = (v: number) => Math.round(v * sx), Y = (v: number) => Math.round(v * sy), U = (v: number) => Math.max(1, Math.round(v * u))
  let n = s.doc.layers.length
  const next = () => n++

  const text = (name: string, t: string, x: number, y: number, w: number, size: number, more: Partial<TextLayer> = {}) =>
    newTextLayer({ name, text: t, x: X(x), y: Y(y), w: X(w), size: U(size), font: 'Montserrat', weight: 700, align: 'center', lh: 1.15, ...more }, next())
  const box = (name: string, x: number, y: number, w: number, h: number, more: Partial<ShapeLayer> = {}) =>
    newShapeLayer({ name, form: 'rect', x: X(x), y: Y(y), w: X(w), h: Y(h), radius: 0, paint: 'solid', c1: '#101218', c2: '#101218', ...more }, next())
  const frame = (name: string, x: number, y: number, w: number, h: number, shape: 'circle' | 'rect') =>
    // round portraits keep their shape on any canvas; boxes follow the layout
    newFrameLayer({ name, x: X(x), y: Y(y), w: shape === 'circle' ? U(w) : X(w), h: shape === 'circle' ? U(h) : Y(h), shape, border: shape === 'circle', borderC: '#d9b36a', borderW: U(4) }, next())

  /* ---------- scoreboard ---------- */
  const side = U(110)
  const gen = counterLayers(
    { name: 'Generator', assetId: GENERATOR_ASSET, borderC: '#7a0d12' },
    { name: 'Generator count', text: String(DEFAULT_COUNT), countFrom: DEFAULT_COUNT, genFx: { ...DEFAULT_GEN_FX } },
    { side, x: X(60), y: Y(60) }, next(),
  )
  n += 2
  const killer = [
    text('Killer name', 'KILLER', 1560, 232, 320, 44, { font: 'Bebas Neue', weight: 400, stroke: true, strokeC: '#000000', strokeW: U(3) }),
    newFrameLayer({ name: 'Killer picture', x: X(1640), y: Y(50), w: U(160), h: U(170), shape: 'rect', border: true, borderC: '#a3000f', borderW: U(4) }, next()),
  ]
  // four survivors stacked bottom-left, each a picture, its hook claws and a name
  const survivors = [0, 1, 2, 3].map(i => counterLayers(
    { name: `Survivor ${i + 1}`, assetId: '', shape: 'rect', border: false },
    { name: `Survivor ${i + 1} hooks`, text: '', countFrom: 0, countMode: 'roman', clawC: '#a3000f' },
    { side, x: X(60), y: Y(330 + i * 175) }, (n += 3) - 3, `Player ${i + 1}`,
  ))

  /* ---------- ads ---------- */
  const scale = AD_DEFAULTS.scale
  const colW = 1920 * (1 - scale), top = 1080 * scale, bandH = 1080 - top
  const pad = 14
  const side1 = [
    box('Side panel backdrop', 0, 0, colW, 1080),
    frame('Hero art', 0, 0, colW, 470, 'rect'),
    box('Name band', 0, 470, colW, 92, { c1: '#1c1d22', c2: '#1c1d22' }),
    text('Hero name', 'HERO NAME', 0, 480, colW, 40),
    text('Role', 'ROLE', 0, 526, colW, 22, { weight: 400, c1: '#b9b9b9' }),
    text('Why this pick', 'WHY THIS PICK?', 0, 576, colW, 50, { font: 'Anton', weight: 400, fill: 'gradient', c1: GOLD[0], c2: GOLD[1] }),
  ]
  const bars = ['#2f86b6', '#3d8c78', '#b8923f'].flatMap((c, i) => {
    const y = 655 + i * 140
    return [
      box(`Reason ${i + 1} bar`, 6, y, colW - 12, 44, { c1: c, c2: c }),
      text(`Reason ${i + 1} title`, `REASON ${i + 1}`, 6, y + 5, colW - 12, 30, { font: 'Oswald', weight: 600 }),
      text(`Reason ${i + 1} text`, 'Write a short reason\nfor this pick here,\nin two or three lines.', pad, y + 54, colW - pad * 2, 20, { weight: 400, align: 'left' }),
    ]
  })
  const frameLine = box('Picture frame', colW, 0, 1920 - colW, top, { paint: 'none', stroke: true, strokeC: '#c99a3e', strokeW: U(4) })
  const comboL = colW, comboW = 830
  const combo = [
    box('Combo backdrop', comboL, top, comboW, bandH),
    text('Combo title', 'COMBO\nIDENTIFICATION', comboL + 22, top + 26, 270, 48, { font: 'Anton', weight: 400, align: 'left', lh: 0.95 }),
    frame('Combo hero 1', comboL + 300, top + 12, 112, 112, 'circle'),
    text('Combo hero 1 name', 'HERO 1', comboL + 281, top + 132, 150, 20),
    text('Combo plus', '+', comboL + 418, top + 34, 40, 56, { weight: 400 }),
    frame('Combo hero 2', comboL + 464, top + 12, 112, 112, 'circle'),
    text('Combo hero 2 name', 'HERO 2', comboL + 445, top + 132, 150, 20),
    text('Combo subtitle', 'TACTICAL SYNERGY COMBO', comboL + 590, top + 20, 236, 16, { align: 'left', fill: 'gradient', c1: GOLD[0], c2: GOLD[1] }),
    text('Combo text', 'Why these two heroes\nwork well together:\nrotations, skills, timing.', comboL + 590, top + 52, 236, 17, { weight: 400, align: 'left' }),
  ]
  const ctrL = comboL + comboW, ctrW = 1920 - ctrL
  const counter = [
    box('Counter backdrop', ctrL, top, ctrW, bandH, { paint: 'linear', c1: '#0c1630', c2: '#1d3a7a', angle: 0 }),
    frame('Counter hero', ctrL + 26, top + 12, 112, 112, 'circle'),
    text('Counter hero name', 'HERO', ctrL + 7, top + 132, 150, 20),
    text('Counter title', 'COUNTER PICK HERO', ctrL + 160, top + 14, 440, 44, { font: 'Oswald', weight: 600, align: 'left', fill: 'gradient', c1: GOLD[0], c2: GOLD[1] }),
    text('Counter text', 'How this hero breaks the enemy draft,\nwhat it shuts down and when to\npick it. Two or three short lines.', ctrL + 160, top + 70, 430, 18, { weight: 400, align: 'left' }),
    frame('Mascot', ctrL + ctrW - 160, top + 6, 150, bandH - 12, 'rect'),
  ]
  // a break is one per slide: a second set comes without ads
  const withAds = !adBreakOf(s.doc)

  // top first: the ads over the scoreboard, so their backdrops never cover it while they slide in
  const parts: { name: string; layers: Layer[] }[] = [
    ...(withAds ? [{ name: 'Side panel', layers: [...[...side1, ...bars].reverse()] }, { name: 'Combo', layers: combo.reverse() }, { name: 'Counter pick', layers: counter.reverse() }, { name: 'Picture frame', layers: [frameLine] }] : []),
    { name: 'Generator', layers: gen },
    { name: 'Killer', layers: killer },
    ...survivors.map((layers, i) => ({ name: `Survivor ${i + 1}`, layers })),
  ]
  let doc: Doc = { ...s.doc, layers: [...parts.flatMap(p => p.layers), ...s.doc.layers] }
  const groupOf = (layers: Layer[], name: string) => {
    const made = groupDoc(doc, layers.map(l => l.id), name)!
    doc = made.doc
    return made.group
  }
  for (const p of parts) groupOf(p.layers, p.name)
  const all = (from: { layers: Layer[] }[]) => from.flatMap(p => p.layers)
  groupOf(all(parts.slice(withAds ? 4 : 0)), 'Scoreboard')
  const adsGroup = withAds ? groupOf(all(parts.slice(0, 4)), 'Ads') : null
  groupOf(all(parts), 'Game set')
  if (adsGroup) doc = { ...doc, ads: { group: adsGroup, on: false, ...AD_DEFAULTS } }
  useStore.setState({ doc, sel: [], editing: null, tool: 'select' })
  useStore.getState().commit()
  toast(withAds
    ? 'Game set added. Drop pictures on the frames; double-click to go into a group. Show ads from the Replace tab.'
    : 'Game set added (without ads: this slide already has an ad break).')
}

/** Show or hide the ad break (one undo step); OBS follows when live. */
export function setAdBreak(on: boolean) {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  if (!ads || ads.on === on) return
  // picked layers that go off the stage for editing are let go
  useStore.setState({ doc: { ...s.doc, ads: { ...ads, on } }, sel: [], editing: null })
  s.commit()
}

/** Change how fast the break slides (no commit while dragging the slider). */
export function setAdSpeed(duration: number, commit = false) {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  if (!ads) return
  useStore.setState({ doc: { ...s.doc, ads: { ...ads, duration } } })
  if (commit) s.commit()
}
