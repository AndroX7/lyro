import { useState } from 'react'
import { BLANK_MAX, BLANK_MIN, BLANK_SIZES, startBlank } from '../lib/actions'

/** Preset sizes and a custom W × H for a transparent canvas (the first overlay, or a new slide). */
export function BlankStart({ onCreate = startBlank, label = 'Or start blank (transparent):', init = [1920, 1080] }: { onCreate?: (w: number, h: number) => void; label?: string; init?: [number, number] }) {
  const [w, setW] = useState(String(init[0]))
  const [h, setH] = useState(String(init[1]))
  const ok = (v: string) => /^\d+$/.test(v) && Number(v) >= BLANK_MIN && Number(v) <= BLANK_MAX
  const valid = ok(w) && ok(h)
  return (
    <div className="blank-start">
      <span>{label}</span>
      {BLANK_SIZES.map(([pw, ph, name]) => (
        <button key={name} className="btn" onClick={() => onCreate(pw, ph)} title={`${name} · ${pw}×${ph}`}>{pw}×{ph}</button>
      ))}
      <form className="blank-custom" onSubmit={e => { e.preventDefault(); if (valid) onCreate(Number(w), Number(h)) }}>
        <input className="in" inputMode="numeric" value={w} onChange={e => setW(e.target.value.trim())} aria-label="Canvas width" aria-invalid={!ok(w)} />
        <span>×</span>
        <input className="in" inputMode="numeric" value={h} onChange={e => setH(e.target.value.trim())} aria-label="Canvas height" aria-invalid={!ok(h)} />
        <span>px</span>
        <button className="btn" type="submit" disabled={!valid} title={`Custom size, ${BLANK_MIN}–${BLANK_MAX}px per side`}>Create</button>
      </form>
    </div>
  )
}
