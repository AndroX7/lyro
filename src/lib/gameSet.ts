import { useStore } from '../store'
import type { Doc, Layer, ShapeLayer, TextLayer } from '../types'
import { DEFAULT_GEN_FX, newFrameLayer, newShapeLayer, newTextLayer, tidyGroups, uid } from './layers'
import { DEFAULT_COUNT, GENERATOR_ASSET, counterLayers, ensureGeneratorAsset } from './generator'
import { groupDoc } from './grouping'
import { memberIds } from './groups'
import { AD_DEFAULTS, adBreakOf } from './ads'
import { BLOCKS, blockRects, replayAds, withAds } from './adContent'
import { loadAsset } from './media'
import { pickFile } from './files'

/**
 * Two one-click widgets, each groups inside a group so they can be laid out freely:
 *
 *  - Game set (Scoreboard): a generator, the killer's name tag (picture + name) and four survivors'
 *    hook counters; every picture / number / name inside moves on its own, like any hook counter.
 *  - Ads (ad break): eleven blocks, each with a background of its own, shown only during a break.
 *    Show ads shrinks everything else on the slide (the background too) into the top-right corner and
 *    uncovers the blocks in the space it leaves; Hide ads grows it all back.
 *      ├─ Side panel: hero art, name + role, "why this pick", three titles with their reasons
 *      ├─ Combo: title, two heroes with names and "+", synergy title and explanation
 *      ├─ Counter pick: a hero with its name, title and explanation, and a mascot picture
 *      └─ Picture frame: the line around the shrunk picture
 * The blocks are laid out for the break's default size: a column on the left and a band along the
 * bottom, around the picture shrunk into the top-right corner.
 */

const toast = (m: string) => useStore.getState().showToast(m)

const GOLD: [string, string] = ['#fff1c1', '#c99a3e']

/** Layer makers on a 1920 × 1080 design, fitted to the canvas. */
function makers(doc: Doc) {
  const { width: W, height: H } = doc
  const sx = W / 1920, sy = H / 1080, u = Math.min(sx, sy)
  const X = (v: number) => Math.round(v * sx), Y = (v: number) => Math.round(v * sy), U = (v: number) => Math.max(1, Math.round(v * u))
  let n = doc.layers.length
  const next = () => n++
  return {
    X, Y, U, next,
    text: (name: string, t: string, x: number, y: number, w: number, size: number, more: Partial<TextLayer> = {}) =>
      newTextLayer({ name, text: t, x: X(x), y: Y(y), w: X(w), size: U(size), font: 'Montserrat', weight: 700, align: 'center', lh: 1.15, ...more }, next()),
    box: (name: string, x: number, y: number, w: number, h: number, more: Partial<ShapeLayer> = {}) =>
      newShapeLayer({ name, form: 'rect', x: X(x), y: Y(y), w: X(w), h: Y(h), radius: 0, paint: 'solid', c1: '#101218', c2: '#101218', ...more }, next()),
    // round portraits keep their shape on any canvas; boxes follow the layout
    frame: (name: string, x: number, y: number, w: number, h: number, shape: 'circle' | 'rect') =>
      newFrameLayer({ name, x: X(x), y: Y(y), w: shape === 'circle' ? U(w) : X(w), h: shape === 'circle' ? U(h) : Y(h), shape, border: shape === 'circle', borderC: '#d9b36a', borderW: U(4) }, next()),
  }
}

/** Put new layers on top and group them: each part, then all of them under `outer`. */
function insertGrouped(doc: Doc, parts: { name: string; layers: Layer[] }[], nest: { name: string; parts: string[] }[], outer: string) {
  let d: Doc = { ...doc, layers: [...parts.flatMap(p => p.layers), ...doc.layers] }
  const groupOf = (layers: Layer[], name: string) => {
    const made = groupDoc(d, layers.map(l => l.id), name)!
    d = made.doc
    return made.group
  }
  const of = (names: string[]) => parts.filter(p => names.includes(p.name)).flatMap(p => p.layers)
  for (const p of parts) groupOf(p.layers, p.name)
  for (const g of nest) groupOf(of(g.parts), g.name)
  const group = groupOf(parts.flatMap(p => p.layers), outer)
  return { doc: d, group }
}

/** Game set: a generator, the killer's name tag and four survivors' hook counters, in a Scoreboard group. */
export async function addGameSet() {
  if (!useStore.getState().bg) return toast('Import an overlay (or make a blank canvas) first.')
  try { await ensureGeneratorAsset() } catch { return toast('The generator picture could not be loaded.') }
  const s = useStore.getState()
  const m = makers(s.doc)
  const { X, Y, U, next, text } = m
  const side = U(110)
  const gen = counterLayers(
    { name: 'Generator', assetId: GENERATOR_ASSET, borderC: '#7a0d12' },
    { name: 'Generator count', text: String(DEFAULT_COUNT), countFrom: DEFAULT_COUNT, genFx: { ...DEFAULT_GEN_FX } },
    { side, x: X(60), y: Y(60) }, next(),
  )
  const killer = [
    text('Killer name', 'KILLER', 1560, 232, 320, 44, { font: 'Bebas Neue', weight: 400, stroke: true, strokeC: '#000000', strokeW: U(3) }),
    newFrameLayer({ name: 'Killer picture', x: X(1640), y: Y(50), w: U(160), h: U(170), shape: 'rect', border: true, borderC: '#a3000f', borderW: U(4) }, next()),
  ]
  // four survivors stacked bottom-left, each a picture, its hook claws and a name
  const survivors = [0, 1, 2, 3].map(i => counterLayers(
    { name: `Survivor ${i + 1}`, assetId: '', shape: 'rect', border: false },
    { name: `Survivor ${i + 1} hooks`, text: '', countFrom: 0, countMode: 'roman', clawC: '#a3000f' },
    { side, x: X(60), y: Y(330 + i * 175) }, next(), `Player ${i + 1}`,
  ))
  const parts = [{ name: 'Generator', layers: gen }, { name: 'Killer', layers: killer }, ...survivors.map((layers, i) => ({ name: `Survivor ${i + 1}`, layers }))]
  const made = insertGrouped(s.doc, parts, [], 'Scoreboard')
  useStore.setState({ doc: made.doc, sel: [], editing: null, tool: 'select' })
  useStore.getState().commit()
  toast('Game set added. Drop pictures on the frames; double-click to go into a group and move any piece on its own.')
}

/**
 * Ads: the ad break's blocks (ice blue to begin with), with Show ads / Hide ads, and `count` ads to
 * switch between. One per slide. `layout` 'template': eleven blocks filled with their texts and picture
 * frames; 'custom': `blockCount` plain blocks (Block 1…N; 0 = none yet, drawn by hand), each ad laid out with texts and media of its
 * own in the Ads popup.
 */
export function addAdBreak(count = 1, layout: 'template' | 'custom' = 'template', blockCount: number = BLOCKS.default) {
  const s = useStore.getState()
  if (!s.bg) return toast('Import an overlay (or make a blank canvas) first.')
  if (adBreakOf(s.doc)) return toast('This slide already has ads: Show ads on the canvas toolbar, or remove them in the Ad break card (Replace tab).')
  const { U, text, box, frame } = makers(s.doc)
  const scale = AD_DEFAULTS.scale
  const colW = 1920 * (1 - scale), top = 1080 * scale, bandH = 1080 - top
  // the left column's blocks, top to bottom, in proportion to the reference (210 px wide there)
  const heights = [320, 58, 62, 28, 70, 28, 66, 32, 72]
  const unit = 1080 / heights.reduce((a, b) => a + b, 0)
  const ys = heights.reduce<number[]>((acc, h) => [...acc, acc[acc.length - 1] + h * unit], [0])
  const pad = 14
  // a block: its background (ice blue gradient to begin with, or a picture: Ad break card) under its content
  const block = (name: string, x: number, y: number, w: number, h: number, light: boolean, content: Layer[]) => {
    const bgL = box(`${name} background`, x, y, w, h, light
      ? { paint: 'linear', c1: '#3a9bd9', c2: '#8fdcff', angle: 0, block: name }
      : { paint: 'linear', c1: '#0e2f52', c2: '#2c7fb8', angle: 90, block: name })
    return { name, layers: [...content.reverse(), bgL] }
  }
  const at = (i: number) => [0, ys[i], colW, ys[i + 1] - ys[i]] as const
  const reasons = [0, 1, 2].flatMap(i => {
    const [tx, ty, tw, th] = at(3 + i * 2), [, by, , bh] = at(4 + i * 2)
    return [
      block(`Reason ${i + 1} title`, tx, ty, tw, th, true, [text(`Reason ${i + 1} title`, `REASON ${i + 1}`, tx, ty + (th - 30 * 1.15) / 2, tw, 30, { font: 'Oswald', weight: 600 })]),
      block(`Reason ${i + 1} text`, tx, by, tw, bh, false, [text(`Reason ${i + 1} text`, 'Write a short reason\nfor this pick here,\nin two or three lines.', pad, by + 12, colW - pad * 2, 20, { weight: 400, align: 'left' })]),
    ]
  })
  const [, y2, , h2] = at(1), [, y3, , h3] = at(2)
  const column = [
    block('Hero art', ...at(0), false, [frame('Hero art', 0, 0, colW, ys[1], 'rect')]),
    block('Name', 0, y2, colW, h2, false, [
      text('Hero name', 'HERO NAME', 0, y2 + 10, colW, 38, { weight: 800 }),
      text('Role', 'ROLE', 0, y2 + 54, colW, 21, { weight: 400, c1: '#cfe9ff' }),
    ]),
    block('Why this pick', 0, y3, colW, h3, false, [text('Why this pick', 'WHY THIS PICK?', 0, y3 + (h3 - 50 * 1.15) / 2, colW, 50, { font: 'Anton', weight: 400, fill: 'gradient', c1: GOLD[0], c2: GOLD[1] })]),
    ...reasons,
  ]
  const bandW = 1920 - colW
  const cL = colW, cW = bandW * 610 / 1074
  const combo = block('Combo', cL, top, cW, bandH, false, [
    text('Combo title', 'COMBO\nIDENTIFICATION', cL + 22, top + 26, 270, 48, { font: 'Anton', weight: 400, align: 'left', lh: 0.95 }),
    frame('Combo hero 1', cL + 310, top + 12, 112, 112, 'circle'),
    text('Combo hero 1 name', 'HERO 1', cL + 291, top + 132, 150, 20),
    text('Combo plus', '+', cL + 428, top + 34, 40, 56, { weight: 400 }),
    frame('Combo hero 2', cL + 474, top + 12, 112, 112, 'circle'),
    text('Combo hero 2 name', 'HERO 2', cL + 455, top + 132, 150, 20),
    text('Combo subtitle', 'TACTICAL SYNERGY COMBO', cL + 610, top + 20, 290, 18, { align: 'left', fill: 'gradient', c1: GOLD[0], c2: GOLD[1] }),
    text('Combo text', 'Why these two heroes\nwork well together:\nrotations, skills, timing.', cL + 610, top + 54, 290, 17, { weight: 400, align: 'left' }),
  ])
  const kL = cL + cW, kW = 1920 - kL
  const counter = block('Counter pick', kL, top, kW, bandH, false, [
    frame('Counter hero', kL + 26, top + 12, 112, 112, 'circle'),
    text('Counter hero name', 'HERO', kL + 7, top + 132, 150, 20),
    text('Counter title', 'COUNTER PICK HERO', kL + 160, top + 16, 370, 36, { font: 'Oswald', weight: 600, align: 'left', fill: 'gradient', c1: GOLD[0], c2: GOLD[1] }),
    text('Counter text', 'How this hero breaks the\nenemy draft and when to\npick it, in a few lines.', kL + 160, top + 66, 360, 17, { weight: 400, align: 'left' }),
    frame('Mascot', kL + kW - 160, top + 6, 150, bandH - 12, 'rect'),
  ])
  const frameLine = { name: 'Picture frame', layers: [box('Picture frame', colW, 0, 1920 - colW, top, { paint: 'none', stroke: true, strokeC: '#8fdcff', strokeW: U(4) })] }
  if (layout === 'custom') {
    // plain blocks: eleven in the template's places (Block 1…9 down the column, 10 and 11 along the
    // bottom), any other number laid out evenly in the same space
    const rects = blockCount <= 0 ? [] : blockCount === BLOCKS.default
      ? [...ys.slice(0, -1).map((_, i) => at(i)), [cL, top, cW, bandH] as const, [kL, top, kW, bandH] as const]
      : blockRects(1920, 1080, scale, blockCount)
    const light = blockCount === BLOCKS.default ? [3, 5, 7] : []
    const blocks = rects.map(([x, y, w, h], i) => box(`Block ${i + 1}`, x, y, w, h, light.includes(i)
      ? { paint: 'linear', c1: '#3a9bd9', c2: '#8fdcff', angle: 0, block: `Block ${i + 1}` }
      : { paint: 'linear', c1: '#0e2f52', c2: '#2c7fb8', angle: 90, block: `Block ${i + 1}` }))
    // none (Draw my own): they are drawn in the Ads popup, so only the frame goes in for now
    const made = insertGrouped(s.doc, blocks.length ? [frameLine, { name: 'Blocks', layers: blocks.reverse() }] : [frameLine], [], 'Ads')
    useStore.setState({ doc: withAds({ ...made.doc, ads: { group: made.group, on: false, ...AD_DEFAULTS, layout: 'custom' } }, count), sel: [], editing: null, tool: 'select' })
    useStore.getState().commit()
    toast(blocks.length ? 'Custom ads added. Lay each one out in the Ads popup: add texts, pictures and videos anywhere in the blocks.' : 'Custom ads added. Draw the blocks in the Ads popup (Blocks), then add texts, pictures and videos to each ad.')
    return
  }
  // on top of everything: the blocks only ever show outside the shrunk picture anyway
  const parts = [frameLine, ...column, combo, counter]
  const made = insertGrouped(s.doc, parts, [{ name: 'Side panel', parts: column.map(b => b.name) }], 'Ads')
  useStore.setState({ doc: withAds({ ...made.doc, ads: { group: made.group, on: false, ...AD_DEFAULTS } }, count), sel: [], editing: null, tool: 'select' })
  useStore.getState().commit()
  toast(count > 1 ? `${count} ads added. Fill each one in the Ads popup; switch between them on the canvas toolbar.` : 'Ads added. Fill it in the Ads popup; Show ads on the canvas toolbar.')
}

/** Remove the ad break: its blocks go, and the slide stays full size. One undo step. */
export function removeAdBreak() {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  if (!ads) return
  const ids = new Set(memberIds(s.doc, ads.group))
  useStore.setState({ doc: tidyGroups({ ...s.doc, layers: s.doc.layers.filter(l => !ids.has(l.id)), ads: null }), sel: [], editing: null })
  s.commit()
  toast('Ads removed. Ctrl+Z brings them back.')
}

/** Show or hide the ad break (one undo step); OBS follows when live. */
export function setAdBreak(on: boolean) {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  if (!ads || ads.on === on) return
  // picked layers that go off the stage for editing are let go
  useStore.setState({ doc: { ...s.doc, ads: { ...ads, on } }, sel: [], editing: null })
  s.commit()
  // the ad's texts / media come in with their own animations
  if (on) replayAds()
}

/** Change how fast the break slides (no commit while dragging the slider). */
export function setAdSpeed(duration: number, commit = false) {
  const s = useStore.getState()
  const ads = adBreakOf(s.doc)
  if (!ads) return
  useStore.setState({ doc: { ...s.doc, ads: { ...ads, duration } } })
  if (commit) s.commit()
}

/** Fill a shape with a picture (an ad block's background, or any shape set to Image); several shapes (ad blocks) share the one picture, each cropped to cover itself. */
export async function pickShapeImage(id: string | string[]) {
  const ids = new Set(typeof id === 'string' ? [id] : id)
  const f = await pickFile('image/png,image/jpeg,image/webp,image/gif,image/avif,.png,.jpg,.jpeg,.webp,.gif,.avif')
  if (!f) return
  try {
    const asset = await loadAsset(f, f.name, uid('A'))
    const s = useStore.getState()
    const shapes = s.doc.layers.filter((l): l is ShapeLayer => ids.has(l.id) && l.kind === 'shape')
    if (!shapes.length) return
    s.addAsset(asset)
    s.putLayers(shapes.map(l => ({ ...l, paint: 'image' as const, img: asset.id })))
    s.commit()
  } catch (e) {
    toast(e instanceof Error ? e.message : 'That picture could not be read.')
  }
}
