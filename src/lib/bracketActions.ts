import { useStore } from '../store'
import type { BracketLayer, BracketResult } from '../types'
import { MAX_PLAYERS, resolve, setResult } from './bracket'
import { bracketHeightFor } from './bracketDraw'
import { newBracketLayer } from './layers'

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
}

/** Add a bracket, as wide as fits the canvas (and short enough to fit too), centred. */
export function createBracket(o: NewBracket) {
  const s = useStore.getState()
  if (o.players.length < 2) return toast('A bracket needs at least 2 players.')
  const { width: W, height: H } = s.doc
  let l = newBracketLayer({ ...o, w: Math.round(W * 0.9) }, s.doc.layers.length)
  l = sized(l)
  if (l.h > H * 0.9) l = sized({ ...l, w: Math.max(200, Math.round(l.w * (H * 0.9) / l.h)) })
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
  s.setLayer(id, sized(next))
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
