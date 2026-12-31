import { useState } from 'react'
import { useStore } from '../store'
import { FW_DURATIONS, defaultWeather, weatherOn } from '../lib/weather'
import { setRun, startEffects } from '../lib/weatherRunActions'
import { WeatherSection } from './WeatherPanel'

const close = () => useStore.setState({ fxOpen: false })

/**
 * Replace tab › Start season / effect, the first time: pick the season and effects, how long the fireworks
 * show lasts and whether they wait for Start, then Start. Later presses start right away (this opens again
 * from Settings…).
 */
export function EffectsDialog() {
  const open = useStore(s => s.fxOpen)
  if (!open) return null
  return <EffectsDialogInner />
}

function EffectsDialogInner() {
  const weather = useStore(s => s.doc.weather ?? null)
  const w = weather ?? defaultWeather(null)
  const any = weatherOn(w)
  const dur = w.run.fwDur
  // never started yet: it is being set up to wait for Start; once set to Always (after a start), it stays so
  const [mode, setMode] = useState<'start' | 'always'>(w.run.onStart || !w.run.at ? 'start' : 'always')
  const start = () => {
    if (mode === 'always') setRun({ onStart: false })
    else startEffects()
    close()
  }
  const done = () => { if (mode === 'always' && w.run.onStart) setRun({ onStart: false }); close() }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="fxTitle" onPointerDown={e => { if (e.target === e.currentTarget) done() }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); done() } }}>
      <div className="dialog wide fx-dialog">
        <div className="dialog-head">
          <h3 id="fxTitle">Season & effects</h3>
          <p>Pick what shows when you press <b>Start</b>: a season, and add-ons like mist, an aurora, a thunderstorm or fireworks. After this, Start in the Replace tab plays it right away.</p>
        </div>
        <div className="fx-body">
          <div className="sec fx-run">
            <div className="sec-h"><span className="eyebrow">When started</span></div>
            <div className="field">
              <div className="lbl fx"><span title="Once started, the fireworks go up for this long, then close with the grand firework (when big fireworks are allowed)">Fireworks show length</span>
                <span className="mono dim">{dur ? (dur < 60 ? `${dur} s` : `${Math.floor(dur / 60)} min${dur % 60 ? ` ${dur % 60} s` : ''}`) : 'until stopped'}</span></div>
              <div className="seg sm fx-durs">
                {FW_DURATIONS.map(d => <button key={d.name} className={dur === d.s ? 'on' : ''} onClick={() => setRun({ fwDur: d.s })}>{d.name}</button>)}
              </div>
              <div className="range-row" style={{ marginTop: 8 }}>
                <input type="range" min={10} max={600} step={5} value={dur || 600} aria-label="Fireworks show length in seconds"
                  onChange={e => setRun({ fwDur: Number(e.target.value) }, false)} onPointerUp={() => useStore.getState().commit()} onKeyUp={() => useStore.getState().commit()} />
              </div>
              <p className="help sub">{dur
                ? 'The fireworks stop going up near the end and close with the grand firework. A season, mist, aurora or thunder keep going until Stop.'
                : 'The fireworks keep going (the grand one once every 16 s) until Stop.'}</p>
            </div>
            <div className="field">
              <div className="lbl">Shows</div>
              <div className="seg">
                <button className={mode === 'start' ? 'on' : ''} onClick={() => setMode('start')} title="Nothing shows until Start; Stop hides it again">Only after Start</button>
                <button className={mode === 'always' ? 'on' : ''} onClick={() => setMode('always')} title="Always on, as soon as it is picked (no Start needed)">Always</button>
              </div>
            </div>
          </div>
          <WeatherSection />
        </div>
        <div className="dialog-foot">
          {!any && <span className="fx-foot-note">Pick a season or an effect first.</span>}
          <button className="btn" onClick={done}>Close</button>
          <button className="btn primary" disabled={!any} onClick={start} title={!any ? 'Pick a season or an effect first' : mode === 'always' ? 'Keep it always on' : 'Start it now; from now on Start in the Replace tab plays it right away'}>{mode === 'always' ? 'Done' : '▶ Start'}</button>
        </div>
      </div>
    </div>
  )
}
