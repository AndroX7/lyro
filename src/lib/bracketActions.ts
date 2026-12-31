import { useStore } from '../store'
import type { BracketDesign, BracketLayer, BracketOrient, BracketResult, Doc, MatchInfo, ParkedSlide } from '../types'
import { BROADCAST_STYLE, DEFAULT_STYLE, ESPORTS_STYLE, EMPTY_INFO, MAX_PLAYERS, NEON_STYLE, resolve, setResult } from './bracket'
import { bracketHeightFor, layoutOf, onNameFontLoaded } from './bracketDraw'
import { newBracketLayer, tidyGroups, uid } from './layers'
import { addBlankSlide } from './slides'
import { layerX as layerXOf, layerY as layerYOf } from './geometry'
import { PLAIN_IMAGE_TYPES, pickFile, toPng } from './files'
import { VIDEO_TYPES, sniffType } from './background'
import { loadAsset } from './media'

/**
 * Creating and running brackets: every change is one undo step, and the layer's height follows its
 * layout (more players / rounds make it taller) while its width stays where the user put it.
 */

const toast = (m: string) => useStore.getState().showToast(m)

/** one name per line, blank lines and extra spaces dropped */
export const parsePlayers = (text: string) => text.split('\n').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, MAX_PLAYERS)

const sized = (l: BracketLayer): BracketLayer => ({ ...l, h: bracketHeightFor(l, l.w) })

export interface NewBracket {
  title: string
  format: BracketLayer['format']
  players: string[]
  third: boolean
  reset: boolean
  design: BracketDesign
  orient: BracketOrient
}

/**
 * The look that goes with a design. Classic and esports change the colours (fonts and fill kept, as
 * before); broadcast and neon are templates, so their fonts, card fill and line widths come along too,
 * and leaving one of them goes back to plain cards.
 */
function designStyle(l: Pick<BracketLayer, 'style' | 'design'>, design: BracketDesign): BracketLayer['style'] {
  if (design === 'broadcast') return { ...l.style, ...BROADCAST_STYLE }
  if (design === 'neon') return { ...l.style, ...NEON_STYLE }
  const fromTemplate = l.design === 'broadcast' || l.design === 'neon'
  const base = fromTemplate
    ? { ...l.style, font: DEFAULT_STYLE.font, nameFont: DEFAULT_STYLE.nameFont, cardFill: DEFAULT_STYLE.cardFill, card2: DEFAULT_STYLE.card2, cardAngle: DEFAULT_STYLE.cardAngle, lineW: DEFAULT_STYLE.lineW, pathW: DEFAULT_STYLE.pathW }
    : l.style
  return design === 'esports' ? { ...base, ...ESPORTS_STYLE }
    : { ...base, card: DEFAULT_STYLE.card, text: DEFAULT_STYLE.text, muted: DEFAULT_STYLE.muted, accent: DEFAULT_STYLE.accent, line: DEFAULT_STYLE.line, lose: DEFAULT_STYLE.lose }
}

/** A small finished-looking bracket in a design, for the design pickers' previews (never added to the doc). */
export function sampleBracket(design: BracketDesign): BracketLayer {
  const base = newBracketLayer({
    players: ['Nova', 'Eclipse', 'Titan', 'Vortex'], format: 'single', design, orient: 'horizontal',
    title: design === 'broadcast' ? 'Finals' : '', tag: design === 'broadcast' ? 'Season 4' : '', dates: design === 'broadcast' ? 'Oct 15 - 18' : '',
    results: { 'W1-0': { s1: 2, s2: 1, win: 1 }, 'W1-1': { s1: 0, s2: 2, win: 2 } },
  }, 0)
  return sized({ ...base, w: 600, style: designStyle({ ...base, design: 'classic' }, design) })
}

/** as wide as it may be (`maxW`), but no taller than the canvas allows */
function fitted(l: BracketLayer, maxW: number, maxH: number): BracketLayer {
  let next = sized({ ...l, w: Math.round(maxW) })
  if (next.h > maxH) next = sized({ ...next, w: Math.max(200, Math.round(next.w * maxH / next.h)) })
  return next
}

/** Add a bracket, as wide as fits the canvas (and short enough to fit too), centred. */
export function createBracket(o: NewBracket) {
  const s = useStore.getState()
  if (o.players.length < 2) return toast('A bracket needs at least 2 players.')
  const { width: W, height: H } = s.doc
  // new brackets: cards as wide as their names need
  const base = newBracketLayer({ ...o, fitNames: true }, s.doc.layers.length)
  const l = fitted({ ...base, style: designStyle({ ...base, design: 'classic' }, o.design) }, W * 0.9, H * 0.9)
  s.insertLayers([l], {})
  toast(`Bracket added: ${o.players.length} players, ${o.format === 'double' ? 'double' : 'single'} elimination. Set results in the inspector, or double-click a player on the canvas.`)
}

const current = (id: string) => useStore.getState().doc.layers.find((l): l is BracketLayer => l.id === id && l.kind === 'bracket')

/* ---------- split brackets ----------
 * A double-elimination bracket can be split into two elements, its upper and its lower half. Each is moved,
 * sized, stretched, turned and animated on its own, with its own card and text size; everything else (who
 * plays, the results, the schedule, the logos, the look, the replay) is one bracket's data, kept the same in both.
 */

/** what the two halves of a split bracket share */
const SHARED = ['title', 'format', 'players', 'results', 'third', 'reset', 'style', 'design', 'logos', 'info', 'bestOf', 'loop', 'loopHold', 'tag', 'dates', 'note', 'eventLogo', 'nameLook', 'travel', 'travelImage', 'travelSize', 'travelSpeed', 'upperLabel', 'lowerLabel', 'pathC', 'pathGlow', 'pathLook'] as const

/* ---------- split halves on other slides ----------
 * One half of a split bracket can be sent to another slide (e.g. the lower bracket on a slide of its own). Only
 * the slide being edited can change, so it is the one that is right: whenever its doc changes, a split half
 * whose shared data differs from its other half on another slide brings that one up to date (results entered,
 * the look changed, an undo…). Those slides take it as they are (no undo step of their own).
 */

/** the halves of split bracket `key` on the slides not being edited, and their slides */
export function splitElsewhere(key: string): { slide: ParkedSlide; layer: BracketLayer }[] {
  const s = useStore.getState()
  if (!key) return []
  const out: { slide: ParkedSlide; layer: BracketLayer }[] = []
  for (const slide of s.slides) {
    if (slide.id === s.slideId) continue
    for (const x of slide.doc.layers) if (x.kind === 'bracket' && x.split === key) out.push({ slide, layer: x })
  }
  return out
}

/** change a slide that is not being edited: its doc, taken as is (its history starts from there) */
function patchParked(slideId: string, fn: (doc: Doc) => Doc) {
  useStore.setState(s => ({
    slides: s.slides.map(x => {
      if (x.id !== slideId || x.id === s.slideId) return x
      const doc = fn(x.doc)
      return doc === x.doc ? x : { ...x, doc, committedDoc: doc, lastSnap: JSON.stringify(doc) }
    }),
  }))
}

/** bring the halves on other slides up to date with the split halves of the slide being edited */
function syncElsewhere(doc: Doc) {
  for (const l of doc.layers) {
    if (l.kind !== 'bracket' || !l.split) continue
    for (const { slide, layer } of splitElsewhere(l.split)) {
      if (SHARED.every(k => layer[k] === l[k])) continue
      const widens = WIDENS.some(k => layer[k] !== l[k])
      patchParked(slide.id, d => ({ ...d, layers: d.layers.map(x => (x.id === layer.id && x.kind === 'bracket' ? synced(x, l, widens) : x)) }))
    }
  }
}

useStore.subscribe((s, p) => {
  // (switching slides: the one opened is in sync already)
  if (s.doc !== p.doc && s.slideId === p.slideId) syncElsewhere(s.doc)
})

/** remove the halves of split bracket `key` from the other slides */
function removeElsewhere(key: string) {
  for (const { slide, layer } of splitElsewhere(key)) patchParked(slide.id, d => ({ ...d, layers: d.layers.filter(x => x.id !== layer.id) }))
}

/**
 * Send one half of a split bracket to another slide (`slideId`, or a new slide when null), where it is
 * moved and sized on its own and still stays in sync with its other half. That slide is opened, the half
 * selected. Its place on the canvas stays (fitted when that slide is smaller). The move is not an undo
 * step on either slide (undoing it would lose the half, or show it twice).
 */
export async function sendHalfToSlide(id: string, slideId: string | null) {
  const s = useStore.getState()
  const l = current(id)
  if (!l || !l.split) return
  const from = s.slideId
  let target = slideId
  if (!target) {
    const slide = await addBlankSlide('slide', { w: s.doc.width, h: s.doc.height }, s.slides.find(x => x.id === from)?.output ?? '')
    if (!slide) return
    target = slide.id
  }
  const slide = useStore.getState().slides.find(x => x.id === target)
  if (!slide || slide.role !== 'slide' || target === from) return
  // open the target: the slide it was on is put aside, and loses it there
  useStore.getState().switchSlide(target)
  patchParked(from, d => tidyGroups({ ...d, layers: d.layers.filter(x => x.id !== id) }))
  const t = useStore.getState()
  const { width: W, height: H } = t.doc
  let moved: BracketLayer = { ...l, group: null }
  if (moved.w > W * 0.98 || moved.h > H * 0.98) moved = fitted(moved, Math.min(moved.w, W * 0.95), H * 0.95)
  if (moved.x != null) moved.x = Math.max(0, Math.min(moved.x, W - moved.w))
  if (moved.y != null) moved.y = Math.max(0, Math.min(moved.y, H - moved.h))
  const doc = { ...t.doc, layers: [moved, ...t.doc.layers] }
  useStore.setState({ doc, committedDoc: doc, lastSnap: JSON.stringify(doc), sel: [moved.id], editing: null, tool: 'select' })
  toast(`The ${l.view === 'lower' ? 'lower' : 'upper'} bracket is now on "${doc.name}". Results, players and the look stay in sync with the other half.`)
}

/** the other half (halves) of a split bracket */
export const splitPartners = (l: BracketLayer) =>
  l.split ? useStore.getState().doc.layers.filter((x): x is BracketLayer => x.kind === 'bracket' && x.split === l.split && x.id !== l.id) : []

/** the shared data of `from`, given to `to` (its height follows its new layout; its width and place stay) */
function synced(to: BracketLayer, from: BracketLayer, keep = false): BracketLayer {
  const next = { ...to } as BracketLayer & Record<string, unknown>
  for (const k of SHARED) next[k] = from[k] as never
  return keep ? keptScale(to, next) : sized(next)
}

/** changes that make the cards wider or narrower (the names, their style, the logos, the card and text size) */
const WIDENS = ['players', 'fitNames', 'nameLook', 'logos', 'textScale', 'cardW', 'cardH'] as const

/**
 * The cards got wider or narrower: the bracket keeps its scale (the element grows or shrinks with them, so
 * the text stays the size it was) instead of its width; it is only scaled down when it would leave the canvas.
 */
function keptScale(prev: BracketLayer, next: BracketLayer): BracketLayer {
  // the scale it is drawn at (fitted in its box)
  const lay = layoutOf(prev), k = Math.min(prev.w / lay.w, prev.h / lay.h)
  const w = Math.max(200, Math.round(layoutOf(next).w * k))
  const { width: W, height: H } = useStore.getState().doc
  const out = sized({ ...next, w })
  return out.w > W * 0.98 || (out.h > H * 0.98 && prev.h <= H * 0.98) ? fitted(out, Math.min(out.w, W * 0.95), H * 0.95) : out
}

/**
 * The view switched on one element: the one left keeps its size (width, stretch, place, card and text size)
 * for when it comes back, and the one coming back gets its own again, exactly (its cards changed meanwhile: at
 * the same scale, so its text keeps its size). A view shown for the first time starts as the bracket is now.
 */
function switchedView(prev: BracketLayer, next: BracketLayer): BracketLayer {
  const viewSize = {
    ...prev.viewSize,
    [prev.view]: { w: prev.w, sx: prev.sx, sy: prev.sy, lw: layoutOf(prev).w, x: prev.x, y: prev.y, textScale: prev.textScale, cardW: prev.cardW, cardH: prev.cardH, fitNames: prev.fitNames },
  }
  const kept = prev.viewSize[next.view]
  if (!kept) {
    // as wide as it is now; shrunk to fit only if it would leave the canvas
    const out = sized({ ...next, viewSize }), H = useStore.getState().doc.height
    return out.h > H * 0.98 && prev.h <= H * 0.98 ? fitted(out, out.w, H * 0.95) : out
  }
  // (kept before these were: the element's own, as they are)
  const own = {
    ...(kept.x !== undefined ? { x: kept.x } : {}), ...(kept.y !== undefined ? { y: kept.y } : {}),
    ...(kept.textScale != null ? { textScale: kept.textScale } : {}), ...(kept.cardW != null ? { cardW: kept.cardW } : {}),
    ...(kept.cardH != null ? { cardH: kept.cardH } : {}), ...(kept.fitNames != null ? { fitNames: kept.fitNames } : {}),
  }
  const at = { ...next, ...own, viewSize, sx: kept.sx, sy: kept.sy }
  const lw = layoutOf(at).w
  return sized({ ...at, w: Math.abs(lw - kept.lw) < 0.5 ? kept.w : Math.max(200, Math.round(kept.w * lw / kept.lw)) })
}

/**
 * Change a bracket's settings. Anything that changes which matches exist or who meets whom (the
 * format, the players' number or order, the extra matches) clears the results; renaming, the title,
 * the view and the style keep them.
 */
export function updateBracket(id: string, patch: Partial<BracketLayer>, commit = true) {
  const s = useStore.getState()
  const l = current(id)
  if (!l) return
  let next = { ...l, ...patch } as BracketLayer
  const reshaped = next.format !== l.format || next.third !== l.third || next.reset !== l.reset || next.players.length !== l.players.length
  if (reshaped && Object.keys(l.results).length && !patch.results) next = { ...next, results: {} }
  const partners = splitPartners(l)
  // single elimination has no halves: a split bracket becomes one element again
  const unsplit = !!next.split && next.format !== 'double'
  if (unsplit) next = { ...next, split: '', view: 'all', name: next.name.replace(/ · (upper|lower)$/, '') }
  const widens = WIDENS.some(k => k in patch)
  // another view (Both / Upper only / Lower only) on one element: each keeps its own size
  const switched = 'view' in patch && next.view !== l.view && !next.split
  if (switched) next = switchedView(l, next)
  else if (widens) next = keptScale(l, next)
  else {
    next = sized(next)
    // grown past the canvas (a banner, a note, more players): shrunk back to fit, once, as it crosses the edge
    const H = s.doc.height
    if (next.h > H * 0.98 && l.h <= H * 0.98) next = fitted(next, next.w, H * 0.95)
  }
  s.setLayer(id, next)
  // only a change to the shared data reaches the other half: moving, sizing or stretching this one never does
  if (next.split && SHARED.some(k => k in patch)) for (const p of partners) s.setLayer(p.id, synced(p, next, widens))
  if (unsplit) removeElsewhere(l.split)
  if (unsplit && partners.length) {
    // (removing commits: the whole change is one undo step)
    s.removeLayers(partners.map(p => p.id))
    toast('Single elimination has no lower bracket: the two parts are one element again.')
    return
  }
  if (commit) s.commit()
}

/**
 * A name font finished loading after a bracket fitted to its names was laid out with the fallback font:
 * its height follows the corrected layout (its width stays), so the box fits the bracket again.
 */
onNameFontLoaded(() => {
  const s = useStore.getState()
  for (const l of s.doc.layers) {
    if (l.kind !== 'bracket' || !l.fitNames) continue
    const h = bracketHeightFor(l, l.w)
    if (Math.abs(h - l.h) > 1) s.setLayer(l.id, { h })
  }
})

/** Set (or clear) one match's result; results further on that no longer fit are dropped. */
export function setMatchResult(id: string, matchId: string, r: BracketResult) {
  const l = current(id)
  if (!l) return
  updateBracket(id, { results: setResult(l, matchId, r) })
}

/** Pick (or un-pick) the winner of a match from its row (1 = top, 2 = bottom), keeping the scores. */
export function pickWinner(id: string, matchId: string, row: 1 | 2) {
  const l = current(id)
  if (!l) return
  const m = resolve(l).find(x => x.id === matchId)
  if (!m) return
  if (typeof m.p1 !== 'number' || typeof m.p2 !== 'number' || m.unused) return toast(m.walkover ? 'That one is decided by a bye.' : 'Both players of that match are not known yet.')
  const r = l.results[matchId] ?? { s1: null, s2: null, win: null }
  setMatchResult(id, matchId, { ...r, win: r.win === row ? null : row })
}

/** Shuffle the seeds (clears the results). */
export function shufflePlayers(id: string) {
  const l = current(id)
  if (!l) return
  const p = [...l.players]
  for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]] }
  updateBracket(id, { players: p, results: {} })
  toast('Seeds shuffled. Results cleared.')
}

export function clearResults(id: string) {
  updateBracket(id, { results: {} })
  toast('Results cleared.')
}

export const openBracketDialog = () => useStore.getState().setBracketOpen(true)

/**
 * Switch the design (its colours come along) or the orientation. The shape changes, so the bracket
 * is refitted: same width, unless it would then be taller than the canvas.
 */
export function setBracketLayout(id: string, patch: { design?: BracketDesign; orient?: BracketOrient }) {
  const s = useStore.getState()
  const l = current(id)
  if (!l) return
  let next: BracketLayer = { ...l, ...patch }
  if (patch.design && patch.design !== l.design) next = { ...next, style: designStyle(l, patch.design) }
  const { width: W, height: H } = s.doc
  next = fitted(next, Math.min(l.w, W * 0.95), H * 0.95)
  s.setLayer(id, next)
  // the design is shared by a split bracket's halves; the direction is each one's own
  if (patch.design) for (const p of splitPartners(l)) s.setLayer(p.id, fitted(synced(p, next), Math.min(p.w, W * 0.95), H * 0.95))
  s.commit()
}

/**
 * Split a double-elimination bracket into two elements: this one keeps the upper bracket (and the grand
 * final), a new one right under it gets the lower bracket. Same width, each fitted to the canvas.
 */
export function splitBracket(id: string) {
  const s = useStore.getState()
  const l = current(id)
  if (!l || l.format !== 'double' || l.split) return
  const key = uid('S')
  const { width: W, height: H } = s.doc
  const GAP = 24
  let up = sized({ ...l, split: key, view: 'upper' }), low = sized({ ...l, split: key, view: 'lower' })
  // both on the canvas, the lower one right under the upper one: narrower if together they are too tall
  const room = H * 0.95 - GAP
  if (up.h + low.h > room) {
    const w = Math.max(200, Math.round(l.w * room / (up.h + low.h)))
    up = sized({ ...up, w }); low = sized({ ...low, w })
  }
  const x = layerXOf(l, W), y = Math.max(0, Math.min(layerYOf(l, H), H - up.h - GAP - low.h))
  s.setLayer(id, { ...up, name: `${l.name} · upper`, x, y })
  s.insertLayers([{ ...low, id: uid(), name: `${l.name} · lower`, x, y: y + up.h + GAP }], {})
  toast('Split in two: move, resize and set the card size of the upper and lower brackets on their own. Results, players and the look stay in sync.')
}

/** Put a split bracket back together: this element shows the whole bracket again, the other half goes. */
export function joinBracket(id: string) {
  const s = useStore.getState()
  const l = current(id)
  if (!l || !l.split) return
  const partners = splitPartners(l)
  const { height: H } = s.doc
  removeElsewhere(l.split)
  s.setLayer(id, fitted({ ...l, split: '', view: 'all', name: l.name.replace(/ · (upper|lower)$/, '') }, l.w, H * 0.95))
  if (partners.length) s.removeLayers(partners.map(p => p.id))
  else s.commit()
  toast('Joined: one bracket element again.')
}

/** Date, time or best-of of one match. */
export function setMatchInfo(id: string, matchId: string, patch: Partial<MatchInfo>, commit = true) {
  const l = current(id)
  if (!l) return
  const info = { ...l.info }
  const next = { ...(info[matchId] ?? EMPTY_INFO), ...patch }
  if (!next.date && !next.time && next.bo == null) delete info[matchId]
  else info[matchId] = next
  updateBracket(id, { info }, commit)
}

/** Import (or replace) a team's logo: any picture, GIF or video. */
/** the longest side a converted logo gets (logos show small; enough for a big esports card) */
const LOGO_PX = 512

/** A logo the live storage and OBS can take: SVG, AVIF, BMP… become a PNG; common formats pass through. */
async function logoFile(f: File): Promise<{ blob: Blob; name: string }> {
  const type = sniffType(f, f.name)
  if (PLAIN_IMAGE_TYPES.includes(type) || VIDEO_TYPES.includes(type)) return { blob: f, name: f.name }
  return toPng(f, type, f.name, LOGO_PX)
}

export async function pickTeamLogo(id: string, team: string) {
  const f = await pickFile('image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif,image/bmp,video/mp4,video/webm,.png,.jpg,.jpeg,.jfif,.jpe,.webp,.gif,.svg,.avif,.bmp,.webm,.mp4')
  if (!f) return
  try {
    const { blob, name } = await logoFile(f)
    const asset = await loadAsset(blob, name, uid('A'))
    const l = current(id)
    if (!l) return
    useStore.getState().addAsset(asset)
    updateBracket(id, { logos: { ...l.logos, [team.trim()]: asset.id } })
    toast(`Logo set for ${team}.`)
  } catch (e) {
    toast(e instanceof Error ? e.message : 'That picture could not be read.')
  }
}

/** The event's logo in a broadcast banner (also shown on slots still to be decided). */
export async function pickEventLogo(id: string) {
  const f = await pickFile('image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif,image/bmp,video/mp4,video/webm,.png,.jpg,.jpeg,.jfif,.jpe,.webp,.gif,.svg,.avif,.bmp,.webm,.mp4')
  if (!f) return
  try {
    const { blob, name } = await logoFile(f)
    const asset = await loadAsset(blob, name, uid('A'))
    if (!current(id)) return
    useStore.getState().addAsset(asset)
    updateBracket(id, { eventLogo: asset.id })
    toast('Event logo set.')
  } catch (e) {
    toast(e instanceof Error ? e.message : 'That picture could not be read.')
  }
}

/** The picture a winner travels as (to the next match, dragging sparks). */
export async function pickTravelImage(id: string) {
  const f = await pickFile('image/png,image/webp,image/gif,image/jpeg,image/svg+xml,image/avif,.png,.webp,.gif,.jpg,.jpeg,.svg,.avif')
  if (!f) return
  try {
    const { blob, name } = await logoFile(f)
    const asset = await loadAsset(blob, name, uid('A'))
    if (!current(id)) return
    useStore.getState().addAsset(asset)
    updateBracket(id, { travel: 'image', travelImage: asset.id })
    toast('Winners now travel as this picture. A transparent PNG looks best.')
  } catch (e) {
    toast(e instanceof Error ? e.message : 'That picture could not be read.')
  }
}

export function removeTeamLogo(id: string, team: string) {
  const l = current(id)
  if (!l) return
  const logos = { ...l.logos }
  delete logos[team.trim()]
  updateBracket(id, { logos })
}

/** Renaming players keeps their logos (matched by position in the list). */
export function renamedLogos(l: BracketLayer, players: string[]): Record<string, string> {
  if (players.length !== l.players.length) return Object.fromEntries(Object.entries(l.logos).filter(([n]) => players.some(p => p.trim() === n)))
  const logos: Record<string, string> = {}
  l.players.forEach((old, i) => { const a = l.logos[old.trim()]; if (a && players[i]) logos[players[i].trim()] = a })
  return logos
}
