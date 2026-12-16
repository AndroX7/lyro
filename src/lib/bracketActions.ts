import { useStore } from '../store'
import type { BracketDesign, BracketLayer, BracketOrient, BracketResult, MatchInfo } from '../types'
import { BROADCAST_STYLE, DEFAULT_STYLE, ESPORTS_STYLE, EMPTY_INFO, MAX_PLAYERS, NEON_STYLE, resolve, setResult } from './bracket'
import { bracketHeightFor } from './bracketDraw'
import { newBracketLayer, uid } from './layers'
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
  const base = newBracketLayer(o, s.doc.layers.length)
  const l = fitted({ ...base, style: designStyle({ ...base, design: 'classic' }, o.design) }, W * 0.9, H * 0.9)
  s.insertLayers([l], {})
  toast(`Bracket added: ${o.players.length} players, ${o.format === 'double' ? 'double' : 'single'} elimination. Set results in the inspector, or double-click a player on the canvas.`)
}

const current = (id: string) => useStore.getState().doc.layers.find((l): l is BracketLayer => l.id === id && l.kind === 'bracket')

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
  next = sized(next)
  // grown past the canvas (a banner, a note, more players): shrunk back to fit, once, as it crosses the edge
  const H = s.doc.height
  if (next.h > H * 0.98 && l.h <= H * 0.98) next = fitted(next, next.w, H * 0.95)
  s.setLayer(id, next)
  if (commit) s.commit()
}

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
  s.commit()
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
