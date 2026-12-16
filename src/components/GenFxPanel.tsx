import { useStore } from '../store'
import type { GenFx, GenFxStyle, TextLayer } from '../types'
import { NumIn, Swatch, Toggle } from './Inspector'
import { DEFAULT_COUNT, countOf, setGenFx, toggleGenFx } from '../lib/generator'
import { gearPhase, isFixed, testGlowUp } from '../lib/genFx'
import { DEFAULT_GEN_FX } from '../lib/layers'

/**
 * A generator's repair effects: the target count, a live status (how many to go, as pips), colours
 * and amounts, and a button to try the glow-up. The effects themselves are WebGL (lib/genFx.ts).
 */

const GLOWS = ['#39ff7a', '#00ffd0', '#7dff3a', '#38b6ff', '#ffd23a']
const SPARKS = ['#ffb02e', '#ff6a1f', '#ffe066', '#7fd4ff']
const GEARS = ['#9aa4b4', '#c9a25a', '#b87333', '#5a6270']

const STYLES: { id: GenFxStyle; label: string; hint: string }[] = [
  { id: 'glow', label: 'Glow-up', hint: 'Smoke and sparks while broken, a bright glow-up once fixed.' },
  { id: 'gears', label: 'Gears', hint: 'Three jammed gears in front of the icon, with smoke and sparks. They start turning slowly as the count nears the target, and run smoothly once fixed.' },
]

export function GenFxSection({ link, text }: { link: string; text: TextLayer }) {
  const commit = useStore.getState().commit
  const fx = text.genFx
  const start = text.countFrom ?? DEFAULT_COUNT
  const set = (p: Partial<GenFx>, now = false) => setGenFx(link, p, now)
  const slider = (label: string, key: 'sparks' | 'smoke' | 'size', min: number, max: number, fmt: (v: number) => string, hint: string) => fx && (
    <div className="field">
      <div className="lbl fx"><span title={hint}>{label}</span><span className="mono dim">{fmt(fx[key])}</span></div>
      <div className="range-row"><input type="range" min={min * 100} max={max * 100} value={Math.round(fx[key] * 100)} aria-label={label} title={hint}
        onChange={e => set({ [key]: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
  )
  return (
    <div className="gfx">
      <div className="lbl fx gfx-h">
        <span>Repair effects</span>
        <Toggle label="Repair effects" on={!!fx} onClick={() => toggleGenFx(link)} />
      </div>
      {!fx && <p className="help sub">Sparks and smoke while the generator is broken, a bright green glow-up once its count reaches the target.</p>}
      {fx && <>
        <div className="gfx-styles" role="radiogroup" aria-label="Repair effect style">
          {STYLES.map(x => (
            <button key={x.id} role="radio" aria-checked={fx.style === x.id} className={'gfx-style' + (fx.style === x.id ? ' on' : '')} title={x.hint} onClick={() => set({ style: x.id }, true)}>
              <StyleIcon style={x.id} />
              <span>{x.label}</span>
            </button>
          ))}
        </div>
        <Status text={text} fx={fx} start={start} />
        <div className="field grid2">
          <div>
            <div className="lbl" title="The count at which this generator is fixed">Fixed at</div>
            <NumIn k="⚑" label="Fixed at" min={0} max={999} value={fx.fixAt} onChange={v => v != null && set({ fixAt: Math.max(0, Math.min(999, Math.round(v))) })} />
          </div>
          <div>
            <div className="lbl">&nbsp;</div>
            <button className="btn tall gfx-test" onClick={() => testGlowUp(link)} title="Play the glow-up now, whatever the count">⚡ Test glow-up</button>
          </div>
        </div>
        <p className="help sub gfx-hint">
          {start > fx.fixAt ? <>Counts down from <b>{start}</b>: fixed when it reaches <b>{fx.fixAt}</b>.</>
            : start < fx.fixAt ? <>Counts up from <b>{start}</b>: fixed when it reaches <b>{fx.fixAt}</b>.</>
            : <>Start and target are both <b>{start}</b>: it is fixed right away. Set a different start or target.</>}
        </p>
        <div className="field grid2">
          <div><div className="lbl">Glow</div><Swatch label="Glow colour" value={fx.glowC} onChange={glowC => set({ glowC })} /></div>
          <div><div className="lbl">Sparks</div><Swatch label="Spark colour" value={fx.sparkC} onChange={sparkC => set({ sparkC })} /></div>
        </div>
        {fx.style === 'gears' && (
          <div className="field grid2 gfx-gearc">
            <div><div className="lbl">Gears</div><Swatch label="Gear colour" value={fx.gearC} onChange={gearC => set({ gearC })} /></div>
            <div className="gfx-chips gears">
              {GEARS.map(c => <button key={c} className={'gfx-chip gear' + (fx.gearC === c ? ' on' : '')} style={{ '--c': c } as React.CSSProperties} title={`Gears ${c}`} aria-label={`Gears ${c}`} onClick={() => set({ gearC: c }, true)} />)}
            </div>
          </div>
        )}
        <div className="gfx-chips">
          {GLOWS.map(c => <button key={c} className={'gfx-chip' + (fx.glowC === c ? ' on' : '')} style={{ '--c': c } as React.CSSProperties} title={`Glow ${c}`} aria-label={`Glow ${c}`} onClick={() => set({ glowC: c }, true)} />)}
          <i />
          {SPARKS.map(c => <button key={c} className={'gfx-chip spark' + (fx.sparkC === c ? ' on' : '')} style={{ '--c': c } as React.CSSProperties} title={`Sparks ${c}`} aria-label={`Sparks ${c}`} onClick={() => set({ sparkC: c }, true)} />)}
        </div>
        {slider('Sparks', 'sparks', 0, 1, v => `${Math.round(v * 100)}%`, 'How many sparks burst out while it is broken')}
        {slider('Smoke', 'smoke', 0, 1, v => `${Math.round(v * 100)}%`, 'How much smoke rises off it while it is broken')}
        {slider('Size', 'size', 0.5, 2, v => `${v.toFixed(1)}×`, 'How far the effects reach around the icon')}
        <button className="linkbtn" onClick={() => set({ ...DEFAULT_GEN_FX, fixAt: fx.fixAt, style: fx.style }, true)}>Reset effects</button>
      </>}
    </div>
  )
}

/** broken / fixed, and how far along: one pip per count between the start and the target */
function Status({ text, fx, start }: { text: TextLayer; fx: GenFx; start: number }) {
  const fixed = isFixed(text, fx)
  const n = countOf(text) ?? start
  const total = Math.abs(start - fx.fixAt)
  const done = Math.max(0, Math.min(total, start > fx.fixAt ? start - n : n - start))
  const left = total - done
  return (
    <div className={'gfx-status' + (fixed ? ' fixed' : ' broken')} style={{ '--g': fx.glowC, '--s': fx.sparkC } as React.CSSProperties}>
      <span className="gfx-orb" aria-hidden="true"><i /><i /><i /></span>
      <div className="gfx-st-text">
        <b>{fixed ? 'Fixed' : 'Broken'}</b>
        <span>{fx.style === 'gears'
          ? { running: 'Gears running smoothly', starting: `${left} to go · gears starting to turn`, jammed: `${left} to go · gears jammed` }[gearPhase(text, fx)]
          : fixed ? 'Glowing green' : `${left} to go · sparks & smoke`}</span>
      </div>
      {total > 0 && total <= 24 && (
        <div className="gfx-pips" aria-label={`${done} of ${total}`}>
          {Array.from({ length: total }, (_, i) => <i key={i} className={i < done ? 'on' : ''} />)}
        </div>
      )}
    </div>
  )
}

/** a little picture of each style for its button */
function StyleIcon({ style }: { style: GenFxStyle }) {
  if (style === 'glow') return (
    <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" className="gfx-si-halo" /><circle cx="16" cy="16" r="7" className="gfx-si-core" /></svg>
  )
  const cog = (cx: number, cy: number, r: number, n: number, cls: string) => {
    const d: string[] = []
    for (let i = 0; i < n * 2; i++) {
      const a0 = (i / (n * 2)) * Math.PI * 2, a1 = ((i + 1) / (n * 2)) * Math.PI * 2, rr = i % 2 ? r * 0.78 : r
      d.push(`${i ? 'L' : 'M'}${(cx + Math.cos(a0) * rr).toFixed(2)} ${(cy + Math.sin(a0) * rr).toFixed(2)}L${(cx + Math.cos(a1) * rr).toFixed(2)} ${(cy + Math.sin(a1) * rr).toFixed(2)}`)
    }
    return <g className={cls} style={{ transformOrigin: `${cx}px ${cy}px` }}><path d={d.join('') + 'Z'} /><circle cx={cx} cy={cy} r={r * 0.3} className="gfx-si-hole" /></g>
  }
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      {cog(12, 18, 9, 8, 'gfx-si-a')}
      {cog(23.5, 10, 6, 6, 'gfx-si-b')}
    </svg>
  )
}
