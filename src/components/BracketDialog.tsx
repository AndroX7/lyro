import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { BracketDesign, BracketFormat, BracketOrient } from '../types'
import { MAX_PLAYERS, bracketSize, matchCount } from '../lib/bracket'
import { createBracket, parsePlayers } from '../lib/bracketActions'

const SAMPLE = ['Player 1', 'Player 2', 'Player 3', 'Player 4', 'Player 5', 'Player 6', 'Player 7', 'Player 8'].join('\n')

/** "Create bracket": a title, the format, the players (one per line, in seed order) and the extras. */
export function BracketDialog() {
  const open = useStore(s => s.bracketOpen)
  if (!open) return null
  return <BracketDialogInner />
}

function BracketDialogInner() {
  const close = () => useStore.getState().setBracketOpen(false)
  const [title, setTitle] = useState('')
  const [format, setFormat] = useState<BracketFormat>('double')
  const [text, setText] = useState(SAMPLE)
  const [shuffle, setShuffle] = useState(false)
  const [third, setThird] = useState(false)
  const [reset, setReset] = useState(true)
  const [design, setDesign] = useState<BracketDesign>('esports')
  const [orient, setOrient] = useState<BracketOrient>('horizontal')
  const titleRef = useRef<HTMLInputElement>(null)
  useEffect(() => { titleRef.current?.focus() }, [])

  const players = parsePlayers(text)
  const n = players.length
  const byes = n >= 2 ? bracketSize(n) - n : 0
  // the matches that are really played (not the byes; the reset final counted once, as it may happen)
  const matches = n >= 2 ? matchCount({ format, players, third }) : 0
  const tooMany = text.split('\n').filter(s => s.trim()).length > MAX_PLAYERS

  const create = () => {
    let p = players
    if (shuffle) {
      p = [...p]
      for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]] }
    }
    createBracket({ title: title.trim(), format, players: p, third, reset, design, orient })
    close()
  }

  const formats: { id: BracketFormat; title: string; desc: string }[] = [
    { id: 'single', title: 'Single elimination', desc: 'Lose once and you are out. Quick, one bracket.' },
    { id: 'double', title: 'Double elimination', desc: 'Lose once and you drop to the lower bracket; lose twice and you are out.' },
  ]

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="bracketTitle" onPointerDown={e => { if (e.target === e.currentTarget) close() }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <div className="dialog wide bk-dialog">
        <div className="dialog-head">
          <h3 id="bracketTitle">Create bracket</h3>
          <p>Players in seed order, one per line. Byes are added for you when the count is not a power of two.</p>
        </div>
        <div className="bk-grid">
          <div className="bk-col">
            <div className="lbl">Tournament name <span className="dim">optional</span></div>
            <input ref={titleRef} className="txt-in" value={title} maxLength={80} placeholder="e.g. Friday Night Cup" onChange={e => setTitle(e.target.value)} />
            <div className="lbl bk-gap">Format</div>
            <div className="rs-options bk-formats" role="radiogroup" aria-label="Format">
              {formats.map(f => (
                <button key={f.id} role="radio" aria-checked={format === f.id} className={'rs-card' + (format === f.id ? ' on' : '')} onClick={() => setFormat(f.id)}>
                  <FormatPreview format={f.id} />
                  <span className="rs-radio" />
                  <b>{f.title}</b>
                  <span className="rs-desc">{f.desc}</span>
                </button>
              ))}
            </div>
            <label className="check bk-gap">
              {format === 'single'
                ? <><input type="checkbox" checked={third} onChange={e => setThird(e.target.checked)} /> Match for 3rd place</>
                : <><input type="checkbox" checked={reset} onChange={e => setReset(e.target.checked)} /> Grand final reset</>}
            </label>
            {format === 'double' && <p className="help sub bk-sub">A second final when the lower-bracket player wins the first, so everyone needs two losses to go out.</p>}
            <label className="check">
              <input type="checkbox" checked={shuffle} onChange={e => setShuffle(e.target.checked)} /> Shuffle seeds
            </label>
            <div className="lbl bk-gap">Design</div>
            <div className="seg">
              <button className={design === 'esports' ? 'on' : ''} onClick={() => setDesign('esports')} title="Team logos, big names, a score box, match label and date">Esports</button>
              <button className={design === 'classic' ? 'on' : ''} onClick={() => setDesign('classic')} title="Compact cards">Classic</button>
            </div>
            <div className="lbl bk-gap">Direction</div>
            <div className="seg">
              <button className={orient === 'horizontal' ? 'on' : ''} onClick={() => setOrient('horizontal')}>Horizontal →</button>
              <button className={orient === 'vertical' ? 'on' : ''} onClick={() => setOrient('vertical')}>Vertical ↓</button>
            </div>
            <p className="help sub bk-sub">Logos, match dates and colours can be set after creating it, in the inspector.</p>
          </div>
          <div className="bk-col">
            <div className="lbl">Players <span className={n < 2 || tooMany ? 'bk-warn' : 'dim'}>{n} {n === 1 ? 'player' : 'players'}{tooMany ? ` · max ${MAX_PLAYERS}` : ''}</span></div>
            <textarea className="txt-in bk-players" value={text} spellCheck={false} onChange={e => setText(e.target.value)} aria-label="Players, one per line" />
            <p className="help note">{n >= 2 ? `${matches} matches${format === 'double' && reset ? ' (+1 if the final resets)' : ''}${byes ? ` · ${byes} ${byes === 1 ? 'bye' : 'byes'} for the top seeds` : ''}` : 'Add at least 2 players.'}</p>
          </div>
        </div>
        <div className="dialog-foot">
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" disabled={n < 2} onClick={create}>Create bracket</button>
        </div>
      </div>
    </div>
  )
}

/** a tiny sketch of the format */
function FormatPreview({ format }: { format: BracketFormat }) {
  const line = 'var(--faint)'
  const card = (x: number, y: number, k: number) => <rect key={`${x}-${y}`} x={x} y={y} width={22} height={7} rx={2} fill={k ? 'var(--accent)' : 'var(--line-2)'} />
  return (
    <svg className="rs-prev bk-prev" viewBox="0 0 120 52" aria-hidden="true">
      {format === 'single' ? <>
        {[4, 15, 26, 37].map(y => card(8, y, 0))}
        {[9.5, 31.5].map(y => card(48, y, 0))}
        {card(88, 20.5, 1)}
        <path d="M30 7.5h9v11h9M30 18.5h9M30 29.5h9v11h-9M39 35h9M70 13h9v11h9M70 35h9v-11" stroke={line} fill="none" strokeWidth="1.2" />
      </> : <>
        {[3, 13].map(y => card(8, y, 0))}
        {card(48, 8, 0)}
        {[31, 41].map(y => card(8, y, 0))}
        {card(48, 36, 0)}
        {card(88, 22, 1)}
        <path d="M30 6.5h9v10h9M30 16.5h9M30 34.5h9v10h-9M39 39.5h9M70 11.5h9v14h9M70 39.5h9v-14" stroke={line} fill="none" strokeWidth="1.2" />
      </>}
    </svg>
  )
}
