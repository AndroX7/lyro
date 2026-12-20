import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import type { Aurora, AuroraShape, FlowerKind, LeafPalette, Mist, MistCover, Santa, SantaDir, Season, SunSide, Thunder, ThunderZone, Weather, WeatherLayer } from '../types'
import { Swatch, Toggle } from './Inspector'
import { AURORA_STOPS, DEFAULT_AURORA, DEFAULT_SANTA, DEFAULT_MIST, DEFAULT_THUNDER, FLOWERS, RATE_STOPS, REACH_STOPS, THICKNESS_STOPS, THUNDER_STOPS, SEASONS, defaultWeather, weatherOn, withSeason } from '../lib/weather'
import { drawWeatherPreview } from '../lib/weatherDraw'

/**
 * Weather effects (Canvas panel): pick a season (each card is a live preview drawn by the real
 * WebGL renderer) and / or mist, then fine-tune. Only the hovered and active previews animate.
 */

const BACKDROPS: Record<Season | 'mist' | 'aurora' | 'thunder', [string, string]> = {
  aurora: ['#070818', '#1a1238'], thunder: ['#04050d', '#141833'],
  winter: ['#0e1a33', '#2c4a78'], fall: ['#2a1408', '#6b3518'], spring: ['#2e1d3a', '#7a4a6e'], summer: ['#1d5fa8', '#8fd0ff'], mist: ['#090b18', '#1b1440'],
}

const MIST_PRESETS: { name: string; c: [string, string, string] }[] = [
  { name: 'Mystic', c: ['#3a7bff', '#7a4dff', '#c6e6ff'] },
  { name: 'Dawn', c: ['#ff7a59', '#ff4fa3', '#ffe2b8'] },
  { name: 'Forest', c: ['#1f8a6b', '#5fd3a0', '#e6fff2'] },
  { name: 'Smoke', c: ['#5b616e', '#9aa1ad', '#f2f4f7'] },
  { name: 'Ember', c: ['#ff3b1f', '#ff9a1f', '#ffe6a8'] },
]

const LAYERS: { id: WeatherLayer; label: string; hint: string }[] = [
  { id: 'behind', label: 'Behind text', hint: 'Only over the background: text and elements stay clear' },
  { id: 'depth', label: '3D depth', hint: 'Far particles behind your text, near ones in front: feels three-dimensional' },
  { id: 'front', label: 'In front', hint: 'Over everything, text included' },
]

export function WeatherSection() {
  const weather = useStore(s => s.doc.weather ?? null)
  const bg = useStore(s => s.bg)
  const commit = useStore.getState().commit
  if (!bg) return null
  const w = weather ?? defaultWeather(null)
  const put = (next: Weather | null, now = false) => {
    useStore.setState(s => ({ doc: { ...s.doc, weather: next } }))
    if (now) commit()
  }
  const set = (patch: Partial<Weather>, now = false) => put({ ...w, ...patch }, now)
  const setMist = (patch: Partial<Mist>, now = false) => set({ mist: { ...w.mist, ...patch } }, now)
  const setAurora = (patch: Partial<Aurora>, now = false) => set({ aurora: { ...w.aurora, ...patch } }, now)
  const setThunder = (patch: Partial<Thunder>, now = false) => set({ thunder: { ...w.thunder, ...patch } }, now)
  const setSanta = (patch: Partial<Santa>, now = false) => set({ santa: { ...w.santa, ...patch } }, now)
  // switched fully off (nothing left on) the project carries no weather at all
  const pickSeason = (s: Season) => {
    const next = w.season === s ? { ...w, season: null } : withSeason(w, s)
    put(weatherOn(next) ? next : null, true)
  }
  const toggleMist = () => {
    const next = { ...w, mist: { ...w.mist, on: !w.mist.on } }
    put(weatherOn(next) ? next : null, true)
  }
  const toggleAurora = () => {
    const next = { ...w, aurora: { ...w.aurora, on: !w.aurora.on } }
    put(weatherOn(next) ? next : null, true)
  }
  const toggleThunder = () => {
    const next = { ...w, thunder: { ...w.thunder, on: !w.thunder.on } }
    put(weatherOn(next) ? next : null, true)
  }
  const active = w.season ? SEASONS.find(s => s.id === w.season)!.name : null
  const range = (label: string, key: 'amount' | 'size' | 'speed' | 'opacity', min: number, max: number, fmt: (v: number) => string) => (
    <div className="field">
      <div className="lbl fx"><span>{label}</span><span className="mono dim">{fmt(w[key])}</span></div>
      <div className="range-row"><input type="range" min={min * 100} max={max * 100} value={Math.round(w[key] * 100)} aria-label={label}
        onChange={e => set({ [key]: Number(e.target.value) / 100 })} onPointerUp={() => commit()} onKeyUp={() => commit()} /></div>
    </div>
  )

  return (
    <div className="sec wx">
      <div className="sec-h"><span className="eyebrow">Weather</span>
        <span className={'pill ' + (weatherOn(w) ? 'manual' : 'auto')}>{[active, w.mist.on ? 'Mist' : null, w.aurora.on ? 'Aurora' : null, w.thunder.on ? 'Thunder' : null].filter(Boolean).join(' + ') || 'Off'}</span>
      </div>
      <div className="wx-grid">
        {SEASONS.map(s => (
          <PreviewCard key={s.id} id={s.id} name={s.name} icon={s.icon} note={s.note} on={w.season === s.id} w={w} onClick={() => pickSeason(s.id)} />
        ))}
        <PreviewCard id="mist" name="Mist" icon="🌫" note="Fog drifting along the edges; add it to any season" on={w.mist.on} w={w} onClick={toggleMist} wide extra />
        <PreviewCard id="aurora" name="Aurora wave" icon="🌌" note="Glossy ribbons of light flowing along the bottom; add it to any season" on={w.aurora.on} w={w} onClick={toggleAurora} wide extra />
        <PreviewCard id="thunder" name="Thunderstorm" icon="⚡" note="Lightning striking down from the top edge; add it to any season" on={w.thunder.on} w={w} onClick={toggleThunder} wide extra />
      </div>
      {!weatherOn(w) && <p className="help sub">Pick a season for falling snow, leaves, blossoms or summer light; add mist, an aurora wave or a thunderstorm on top. They loop in the editor, in GIF / MP4 exports and in OBS.</p>}

      {active && <>
        <div className="wx-head"><span>{SEASONS.find(s => s.id === w.season)!.icon}</span>{active}</div>
        <div className="field">
          <div className="lbl">Layer</div>
          <div className="seg">{LAYERS.map(x => <button key={x.id} className={w.layer === x.id ? 'on' : ''} title={x.hint} onClick={() => set({ layer: x.id }, true)}>{x.label}</button>)}</div>
        </div>
        {range(w.season === 'summer' ? 'Light motes' : 'Amount', 'amount', 0.05, 1, v => `${Math.round(v * 100)}%`)}
        {range('Size', 'size', 0.4, 2.5, v => `${v.toFixed(1)}×`)}
        {range('Speed', 'speed', 0.3, 2.5, v => `${v.toFixed(1)}×`)}
        {range('Opacity', 'opacity', 0.1, 1, v => `${Math.round(v * 100)}%`)}
        <div className="field">
          <div className="lbl fx"><span>Wind</span><span className="mono dim">{Math.abs(w.wind) < 0.05 ? 'calm' : w.wind < 0 ? `← ${Math.round(-w.wind * 100)}` : `${Math.round(w.wind * 100)} →`}</span></div>
          <div className="range-row wx-wind"><span>←</span><input type="range" min={-100} max={100} value={Math.round(w.wind * 100)} aria-label="Wind"
            onChange={e => set({ wind: Number(e.target.value) / 100 })} onPointerUp={() => commit()} onKeyUp={() => commit()} /><span>→</span></div>
        </div>

        {w.season === 'winter' && <>
          <div className="field">
            <div className="lbl fx"><span>Snowstorms <span className="dim">now and then, the wind turning</span></span><Toggle label="Snowstorms" on={w.storms} onClick={() => set({ storms: !w.storms }, true)} /></div>
          </div>
          <div className="field">
            <div className="lbl fx"><span>Santa flying by <span className="dim">gold glitter & falling stars</span></span><Toggle label="Santa flying by" on={w.santa.on} onClick={() => setSanta({ on: !w.santa.on }, true)} /></div>
          </div>
          {w.santa.on && <SantaControls s={w.santa} set={setSanta} commit={commit} />}
        </>}
        {w.season === 'fall' && <>
          <div className="field">
            <div className="lbl fx"><span>Swirling gusts <span className="dim">leaves spin round</span></span><Toggle label="Swirling gusts" on={w.gusts} onClick={() => set({ gusts: !w.gusts }, true)} /></div>
          </div>
          <div className="field">
            <div className="lbl">Leaves</div>
            <div className="seg">{(['mixed', 'red', 'gold'] as LeafPalette[]).map(p => <button key={p} className={w.leaves === p ? 'on' : ''} onClick={() => set({ leaves: p }, true)}>{p === 'mixed' ? 'Mixed' : p === 'red' ? 'Red maple' : 'Golden'}</button>)}</div>
          </div>
        </>}
        {w.season === 'spring' && <>
          <div className="field">
            <div className="lbl">Flowers</div>
            <div className="wx-chips">
              {FLOWERS.map(f => {
                const on = w.flowers.includes(f.id)
                const next: FlowerKind[] = on ? w.flowers.filter(x => x !== f.id) : [...w.flowers, f.id]
                return <button key={f.id} className={'chip-btn' + (on ? ' on' : '')} aria-pressed={on} onClick={() => next.length && set({ flowers: next }, true)}>{f.name}</button>
              })}
            </div>
          </div>
          <div className="field">
            <div className="lbl fx"><span>Blooming garden <span className="dim">along the bottom</span></span><Toggle label="Blooming garden" on={w.garden} onClick={() => set({ garden: !w.garden }, true)} /></div>
          </div>
        </>}
        {w.season === 'summer' && <>
          <div className="field">
            <div className="lbl">Sun</div>
            <div className="seg">{(['left', 'center', 'right'] as SunSide[]).map(p => <button key={p} className={w.sun === p ? 'on' : ''} onClick={() => set({ sun: p }, true)}>{p === 'left' ? '↖ Left' : p === 'center' ? '↑ Centre' : 'Right ↗'}</button>)}</div>
          </div>
          <div className="wx-toggles">
            <div className="lbl fx"><span>Light rays</span><Toggle label="Light rays" on={w.rays} onClick={() => set({ rays: !w.rays }, true)} /></div>
            <div className="lbl fx"><span>Thin clouds on top</span><Toggle label="Clouds" on={w.clouds} onClick={() => set({ clouds: !w.clouds }, true)} /></div>
            <div className="lbl fx"><span>Floating light motes</span><Toggle label="Light motes" on={w.motes} onClick={() => set({ motes: !w.motes }, true)} /></div>
          </div>
        </>}
      </>}

      {w.mist.on && <>
        <div className="wx-head"><span>🌫</span>Mist</div>
        <div className="wx-presets">
          {MIST_PRESETS.map(p => {
            const on = p.c[0] === w.mist.c1 && p.c[1] === w.mist.c2 && p.c[2] === w.mist.c3
            return (
              <button key={p.name} className={'wx-preset' + (on ? ' on' : '')} onClick={() => setMist({ c1: p.c[0], c2: p.c[1], c3: p.c[2] }, true)} title={p.name}>
                <i style={{ background: `linear-gradient(90deg, ${p.c[0]}, ${p.c[1]}, ${p.c[2]})` }} />{p.name}
              </button>
            )
          })}
        </div>
        <div className="field">
          <div className="lbl">Colours <span className="dim">bottom → middle → top</span></div>
          <div className="wx-gradient" style={{ background: `linear-gradient(90deg, ${w.mist.c1}, ${w.mist.c2}, ${w.mist.c3})` }} />
          <div className="wx-swatches">
            <Swatch label="Bottom colour" value={w.mist.c1} onChange={c1 => setMist({ c1 })} />
            <Swatch label="Middle colour" value={w.mist.c2} onChange={c2 => setMist({ c2 })} />
            <Swatch label="Top colour" value={w.mist.c3} onChange={c3 => setMist({ c3 })} />
          </div>
        </div>
        <div className="field">
          <div className="lbl">Where</div>
          <div className="seg">{(['edges', 'bottom', 'full'] as MistCover[]).map(c => <button key={c} className={w.mist.cover === c ? 'on' : ''} onClick={() => setMist({ cover: c }, true)}>{c === 'edges' ? 'Edges' : c === 'bottom' ? 'Ground' : 'Everywhere'}</button>)}</div>
        </div>
        <ReachControl m={w.mist} set={setMist} commit={commit} />
        <div className="field">
          <div className="lbl fx"><span title="Thin and wispy with clear gaps, or thick and heavy with the gaps filled in">Thickness</span><span className="mono dim">{Math.round(w.mist.thickness * 100)}%</span></div>
          <div className="seg wx-thick">
            {THICKNESS_STOPS.map(s => <button key={s.name} className={Math.abs(w.mist.thickness - s.v) < 0.04 ? 'on' : ''} onClick={() => setMist({ thickness: s.v }, true)}>{s.name}</button>)}
          </div>
          <div className="range-row" style={{ marginTop: 8 }}><input type="range" min={0} max={100} value={Math.round(w.mist.thickness * 100)} aria-label="Mist thickness"
            onChange={e => setMist({ thickness: Number(e.target.value) / 100 })} onPointerUp={() => commit()} onKeyUp={() => commit()} /></div>
        </div>
        <div className="field">
          <div className="lbl fx"><span title="How see-through the whole mist is">Opacity</span><span className="mono dim">{Math.round(w.mist.density * 100)}%</span></div>
          <div className="range-row"><input type="range" min={5} max={100} value={Math.round(w.mist.density * 100)} aria-label="Mist opacity" onChange={e => setMist({ density: Number(e.target.value) / 100 })} onPointerUp={() => commit()} onKeyUp={() => commit()} /></div>
        </div>
        <div className="field">
          <div className="lbl fx"><span>Drift</span><span className="mono dim">{w.mist.speed.toFixed(1)}×</span></div>
          <div className="range-row"><input type="range" min={20} max={300} value={Math.round(w.mist.speed * 100)} aria-label="Mist drift" onChange={e => setMist({ speed: Number(e.target.value) / 100 })} onPointerUp={() => commit()} onKeyUp={() => commit()} /></div>
        </div>
        <div className="field">
          <div className="lbl fx"><span>Over text too</span><Toggle label="Mist over text" on={w.mist.front} onClick={() => setMist({ front: !w.mist.front }, true)} /></div>
        </div>
        <button className="linkbtn" onClick={() => setMist({ ...DEFAULT_MIST, on: true }, true)}>Reset mist</button>
      </>}

      {w.aurora.on && <AuroraControls a={w.aurora} set={setAurora} commit={commit} />}
      {w.thunder.on && <ThunderControls t={w.thunder} set={setThunder} commit={commit} />}
    </div>
  )
}

const DIRS: { id: SantaDir; label: string }[] = [{ id: 'ltr', label: 'Left → right' }, { id: 'rtl', label: '← Right to left' }, { id: 'alt', label: '⇄ Both ways' }]

/** Santa's sleigh: how often it comes, how long a crossing takes, where it flies and how far its gold falls */
function SantaControls({ s, set, commit }: { s: Santa; set: (p: Partial<Santa>, now?: boolean) => void; commit: () => void }) {
  const slider = (label: string, key: keyof Omit<Santa, 'on' | 'dir'>, min: number, max: number, step: number, fmt: (v: number) => string, hint: string) => (
    <div className="field">
      <div className="lbl fx"><span title={hint}>{label}</span><span className="mono dim">{fmt(s[key])}</span></div>
      <div className="range-row"><input type="range" min={min} max={max} step={step} value={s[key]} aria-label={label} title={hint}
        onChange={e => set({ [key]: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
  )
  const pct = (v: number) => `${Math.round(v * 100)}%`
  return <>
    <div className="wx-head"><span>🎅</span>Santa</div>
    {slider('Comes every', 'every', 3, 120, 1, v => `${Math.round(v)} s`, 'Seconds from one pass to the next')}
    {slider('Crossing time', 'duration', 1.5, 30, 0.5, v => `${v.toFixed(1)} s`, 'How long one crossing takes: shorter is faster')}
    <div className="field">
      <div className="lbl">Direction</div>
      <div className="seg">{DIRS.map(d => <button key={d.id} className={s.dir === d.id ? 'on' : ''} onClick={() => set({ dir: d.id }, true)}>{d.label}</button>)}</div>
    </div>
    {slider('Flies at', 'height', 0.02, 0.6, 0.01, v => `${pct(v)} down`, 'How far below the top edge the sleigh flies')}
    {slider('Size', 'size', 0.3, 3, 0.05, v => `${v.toFixed(1)}×`, 'How big the sleigh and reindeer are')}
    {slider('Glitter', 'glitter', 0, 1, 0.01, pct, 'How much gold glitter and how many falling stars trail behind')}
    {slider('Falls down to', 'fall', 0.05, 1, 0.01, v => `${pct(v)} of the screen`, 'How far down the glitter and stars fall before fading out')}
    {s.every < s.duration && <p className="help sub">It comes again before the last one has crossed, so several sleighs fly at once.</p>}
    <button className="linkbtn" onClick={() => set({ ...DEFAULT_SANTA, on: true }, true)}>Reset Santa</button>
  </>
}

const REACH_TEXT: Record<MistCover, { label: string; stops: string[]; hint: string }> = {
  edges: { label: 'How far in', stops: ['Edges', 'Mid', 'Center'], hint: 'From a thin band along the sides and bottom, to covering the middle' },
  bottom: { label: 'Height', stops: ['Low', 'Half', 'High'], hint: 'How high the ground fog rises' },
  full: { label: 'Coverage', stops: ['Light', 'Most', 'Full'], hint: 'How small the clear patch in the middle gets' },
}

/**
 * How far the mist reaches (and how soft its inner edge is), with quick picks and a little diagram of
 * the covered area that follows the sliders (plain CSS, no GPU work).
 */
function ReachControl({ m, set, commit }: { m: Mist; set: (p: Partial<Mist>, now?: boolean) => void; commit: () => void }) {
  const t = REACH_TEXT[m.cover]
  const r = Math.round(m.reach * 100), f = Math.round(m.feather * 100)
  const fog = `color-mix(in srgb, ${m.c2} 85%, transparent)`
  const soft = 4 + f * 0.45
  // the covered area: a ring from the edges, a band from the bottom, or everything but a clear centre
  const shape = m.cover === 'bottom'
    ? `linear-gradient(to top, ${fog} 0%, ${fog} ${Math.max(0, r - soft)}%, transparent ${Math.min(100, r + soft * 0.4)}%)`
    : m.cover === 'full'
      ? `radial-gradient(ellipse 75% 75% at 50% 50%, transparent ${Math.max(0, 100 - r - soft)}%, ${fog} ${Math.min(100, 100 - r + soft * 0.4)}%)`
      : `radial-gradient(ellipse 72% 80% at 50% 38%, transparent ${Math.max(0, 100 - r * 1.05 - soft)}%, ${fog} ${Math.min(100, 100 - r * 1.05 + soft * 0.4)}%)`
  return (
    <div className="field wx-reach">
      <div className="lbl fx"><span title={t.hint}>{t.label}</span><span className="mono dim">{r}%</span></div>
      <div className="wx-reach-row">
        <div className="wx-reach-map" aria-hidden="true" style={{ backgroundImage: shape }}><i /></div>
        <div className="wx-reach-ctl">
          <div className="seg">
            {REACH_STOPS.map((s, i) => (
              <button key={s.name} className={Math.abs(m.reach - s.reach) < 0.04 ? 'on' : ''} onClick={() => set({ reach: s.reach }, true)}>{t.stops[i]}</button>
            ))}
          </div>
          <div className="range-row"><input type="range" min={5} max={100} value={r} aria-label={t.label} title={t.hint}
            onChange={e => set({ reach: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
        </div>
      </div>
      <div className="lbl fx wx-feather"><span title="How gradually the mist fades out at its inner edge">Soft edge</span><span className="mono dim">{f}%</span></div>
      <div className="range-row"><input type="range" min={0} max={100} value={f} aria-label="Soft edge"
        onChange={e => set({ feather: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
  )
}

const AURORA_PRESETS: { name: string; c: [string, string, string] }[] = [
  { name: 'Magenta', c: ['#5b1fd1', '#c13dff', '#ff8af0'] },
  { name: 'Northern', c: ['#0b8f6a', '#2cf2a0', '#7c5cff'] },
  { name: 'Ocean', c: ['#1238c9', '#1fb8ff', '#9af2ff'] },
  { name: 'Sunset', c: ['#ff3d6e', '#ff8a3d', '#ffd36b'] },
  { name: 'Ice', c: ['#5a7dff', '#b9d6ff', '#ffffff'] },
]
const SHAPES: { id: AuroraShape; label: string; hint: string }[] = [
  { id: 'sides', label: '◡ Sides', hint: 'Rises at both sides, low in the middle (a valley, like a wave curling up)' },
  { id: 'even', label: '— Even', hint: 'The same height all along' },
  { id: 'center', label: '◠ Centre', hint: 'Rises in the middle, low at the sides' },
]
const FLOWS: [string, number][] = [['Calm', 1], ['Flowing', 2], ['Lively', 3]]

/** the aurora's colours, where it sits (height + shape, with a little diagram), and its shine */
function AuroraControls({ a, set, commit }: { a: Aurora; set: (p: Partial<Aurora>, now?: boolean) => void; commit: () => void }) {
  const r = Math.round(a.reach * 100)
  // a sketch of the ribbon's outline across the screen for the current height and shape
  const pts = Array.from({ length: 21 }, (_, i) => {
    const x = i / 20, cx = x * 2 - 1
    const bowl = a.shape === 'sides' ? 0.25 + 0.75 * cx * cx : a.shape === 'even' ? 0.62 : 1 - 0.75 * cx * cx
    return `${(x * 76).toFixed(1)},${(44 - Math.min(1, a.reach * bowl * 1.18) * 44).toFixed(1)}`
  }).join(' ')
  const pct = (v: number) => `${Math.round(v * 100)}%`
  const slider = (label: string, key: 'feather' | 'glow' | 'intensity', min: number, hint: string) => (
    <div className="field">
      <div className="lbl fx"><span title={hint}>{label}</span><span className="mono dim">{pct(a[key])}</span></div>
      <div className="range-row"><input type="range" min={min * 100} max={100} value={Math.round(a[key] * 100)} aria-label={label} title={hint}
        onChange={e => set({ [key]: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
  )
  return <>
    <div className="wx-head"><span>🌌</span>Aurora wave</div>
    <div className="wx-presets">
      {AURORA_PRESETS.map(p => {
        const on = p.c[0] === a.c1 && p.c[1] === a.c2 && p.c[2] === a.c3
        return (
          <button key={p.name} className={'wx-preset' + (on ? ' on' : '')} onClick={() => set({ c1: p.c[0], c2: p.c[1], c3: p.c[2] }, true)} title={p.name}>
            <i style={{ background: `linear-gradient(90deg, ${p.c[0]}, ${p.c[1]}, ${p.c[2]})` }} />{p.name}
          </button>
        )
      })}
    </div>
    <div className="field">
      <div className="lbl">Colours <span className="dim">left → middle → right</span></div>
      <div className="wx-gradient" style={{ background: `linear-gradient(90deg, ${a.c1}, ${a.c2}, ${a.c3})` }} />
      <div className="wx-swatches">
        <Swatch label="Left colour" value={a.c1} onChange={c1 => set({ c1 })} />
        <Swatch label="Middle colour" value={a.c2} onChange={c2 => set({ c2 })} />
        <Swatch label="Right colour" value={a.c3} onChange={c3 => set({ c3 })} />
      </div>
    </div>
    <div className="field wx-reach">
      <div className="lbl fx"><span title="How high the ribbons rise from the bottom">Height</span><span className="mono dim">{r}%</span></div>
      <div className="wx-reach-row">
        <svg className="wx-reach-map" viewBox="0 0 76 44" aria-hidden="true">
          <defs><linearGradient id="auroraG" x1="0" x2="1"><stop offset="0" stopColor={a.c1} /><stop offset=".5" stopColor={a.c2} /><stop offset="1" stopColor={a.c3} /></linearGradient></defs>
          <polygon points={`0,44 ${pts} 76,44`} fill="url(#auroraG)" opacity=".75" />
          <polyline points={pts} fill="none" stroke="#fff" strokeWidth="1.2" opacity=".85" />
          <rect x="14" y="17" width="48" height="6" rx="1" fill="rgba(255,255,255,.22)" />
        </svg>
        <div className="wx-reach-ctl">
          <div className="seg">
            {AURORA_STOPS.map(s => <button key={s.name} className={Math.abs(a.reach - s.reach) < 0.04 ? 'on' : ''} onClick={() => set({ reach: s.reach }, true)}>{s.name}</button>)}
          </div>
          <div className="range-row"><input type="range" min={8} max={90} value={r} aria-label="Aurora height"
            onChange={e => set({ reach: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
        </div>
      </div>
    </div>
    <div className="field">
      <div className="lbl">Shape</div>
      <div className="seg">{SHAPES.map(x => <button key={x.id} className={a.shape === x.id ? 'on' : ''} title={x.hint} onClick={() => set({ shape: x.id }, true)}>{x.label}</button>)}</div>
    </div>
    <div className="field">
      <div className="lbl">Flow</div>
      <div className="seg">{FLOWS.map(([label, v]) => <button key={label} className={Math.round(a.speed) === v ? 'on' : ''} onClick={() => set({ speed: v }, true)}>{label}</button>)}</div>
    </div>
    {slider('Shine & glow', 'glow', 0, 'The bright rims on the crests and the glow above them')}
    {slider('Soft edge', 'feather', 0, 'Crisp ribbons, or soft and dreamy')}
    {slider('Intensity', 'intensity', 0.1, 'How strong the whole aurora is')}
    <div className="field">
      <div className="lbl fx"><span>Over text too</span><Toggle label="Aurora over text" on={a.front} onClick={() => set({ front: !a.front }, true)} /></div>
    </div>
    <button className="linkbtn" onClick={() => set({ ...DEFAULT_AURORA, on: true }, true)}>Reset aurora</button>
  </>
}

const THUNDER_PRESETS: { name: string; c: [string, string, string] }[] = [
  { name: 'Electric', c: ['#ffffff', '#8fc4ff', '#6a4dff'] },
  { name: 'Violet', c: ['#fff4ff', '#d07bff', '#7a1fd1'] },
  { name: 'Plasma', c: ['#fffbe8', '#ffd84a', '#ff6a1f'] },
  { name: 'Toxic', c: ['#f4fff0', '#7dff6a', '#0fae7a'] },
  { name: 'Blood', c: ['#fff0f0', '#ff4a5a', '#9a0f2a'] },
]
const ZONES: { id: ThunderZone; label: string; hint: string; x: [number, number][] }[] = [
  { id: 'across', label: 'Across', hint: 'Anywhere along the top', x: [[0.05, 0.95]] },
  { id: 'sides', label: 'Sides', hint: 'Near the left and right corners, the middle stays clear', x: [[0.03, 0.28], [0.72, 0.97]] },
  { id: 'left', label: 'Left', hint: 'The left part of the top', x: [[0.03, 0.43]] },
  { id: 'center', label: 'Centre', hint: 'The middle of the top', x: [[0.3, 0.7]] },
  { id: 'right', label: 'Right', hint: 'The right part of the top', x: [[0.57, 0.97]] },
]

/** a little bolt for the location sketch, from (x, 0) down `len` */
const sketchBolt = (x: number, len: number, lean: number) =>
  Array.from({ length: 7 }, (_, i) => `${(x + lean * i * len * 0.05 + (i % 2 ? 2.2 : -2.2) * (i > 0 && i < 6 ? 1 : 0)).toFixed(1)},${((i / 6) * len).toFixed(1)}`).join(' ')

/** the lightning's colours, where along the top and how far down it strikes, how often, its forks and glow */
function ThunderControls({ t, set, commit }: { t: Thunder; set: (p: Partial<Thunder>, now?: boolean) => void; commit: () => void }) {
  const r = Math.round(t.reach * 100)
  const zone = ZONES.find(z => z.id === t.zone)!
  const len = Math.min(42, t.reach * 44)
  const pct = (v: number) => `${Math.round(v * 100)}%`
  const slider = (label: string, key: 'branches' | 'glow' | 'flash' | 'intensity', min: number, hint: string) => (
    <div className="field">
      <div className="lbl fx"><span title={hint}>{label}</span><span className="mono dim">{pct(t[key])}</span></div>
      <div className="range-row"><input type="range" min={min * 100} max={100} value={Math.round(t[key] * 100)} aria-label={label} title={hint}
        onChange={e => set({ [key]: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
  )
  return <>
    <div className="wx-head"><span>⚡</span>Thunderstorm</div>
    <div className="wx-presets">
      {THUNDER_PRESETS.map(p => {
        const on = p.c[0] === t.c1 && p.c[1] === t.c2 && p.c[2] === t.c3
        return (
          <button key={p.name} className={'wx-preset' + (on ? ' on' : '')} onClick={() => set({ c1: p.c[0], c2: p.c[1], c3: p.c[2] }, true)} title={p.name}>
            <i style={{ background: `linear-gradient(90deg, ${p.c[0]}, ${p.c[1]}, ${p.c[2]})` }} />{p.name}
          </button>
        )
      })}
    </div>
    <div className="field">
      <div className="lbl">Colours <span className="dim">core → glow → haze</span></div>
      <div className="wx-gradient" style={{ background: `linear-gradient(90deg, ${t.c1}, ${t.c2}, ${t.c3})` }} />
      <div className="wx-swatches">
        <Swatch label="Core colour" value={t.c1} onChange={c1 => set({ c1 })} />
        <Swatch label="Glow colour" value={t.c2} onChange={c2 => set({ c2 })} />
        <Swatch label="Haze colour" value={t.c3} onChange={c3 => set({ c3 })} />
      </div>
    </div>
    <div className="field">
      <div className="lbl">Where <span className="dim">along the top</span></div>
      <div className="seg wx-zones">{ZONES.map(z => <button key={z.id} className={t.zone === z.id ? 'on' : ''} title={z.hint} onClick={() => set({ zone: z.id }, true)}>{z.label}</button>)}</div>
    </div>
    <div className="field wx-reach">
      <div className="lbl fx"><span title="How far down the bolts strike from the top edge">Length</span><span className="mono dim">{r}%</span></div>
      <div className="wx-reach-row">
        <svg className="wx-reach-map wx-bolt-map" viewBox="0 0 76 44" aria-hidden="true">
          <defs>
            <linearGradient id="thunderG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={t.c2} stopOpacity=".55" /><stop offset="1" stopColor={t.c3} stopOpacity="0" /></linearGradient>
            <filter id="thunderGlow" x="-50%" y="-20%" width="200%" height="140%"><feGaussianBlur stdDeviation="1.4" /></filter>
          </defs>
          {zone.x.map(([a, b], i) => <rect key={i} x={a * 76} y="0" width={(b - a) * 76} height={Math.min(44, len + 6)} fill="url(#thunderG)" />)}
          {zone.x.map(([a, b], i) => {
            const xs = zone.x.length > 1 ? [(a + b) / 2] : [a + (b - a) * 0.25, a + (b - a) * 0.72]
            return xs.map((x, j) => {
              const pts = sketchBolt(x * 76, len * (j ? 0.8 : 1), j ? -1 : 1)
              return <g key={`${i}-${j}`}><polyline points={pts} fill="none" stroke={t.c2} strokeWidth="2.4" filter="url(#thunderGlow)" /><polyline points={pts} fill="none" stroke={t.c1} strokeWidth=".9" /></g>
            })
          })}
          <rect x="14" y="30" width="48" height="6" rx="1" fill="rgba(255,255,255,.22)" />
        </svg>
        <div className="wx-reach-ctl">
          <div className="seg">
            {THUNDER_STOPS.map(s => <button key={s.name} className={Math.abs(t.reach - s.reach) < 0.04 ? 'on' : ''} onClick={() => set({ reach: s.reach }, true)}>{s.name}</button>)}
          </div>
          <div className="range-row"><input type="range" min={12} max={90} value={r} aria-label="Lightning length"
            onChange={e => set({ reach: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
        </div>
      </div>
    </div>
    <div className="field">
      <div className="lbl fx"><span title="How many strikes in every 16 seconds; the more there are, the more sheet lightning flickers along the top, and above 16 they come in clusters with crawlers creeping across">Storm</span><span className="mono dim">{t.rate} / 16 s</span></div>
      <div className="seg">{RATE_STOPS.map(s => <button key={s.name} className={t.rate === s.rate ? 'on' : ''} onClick={() => set({ rate: s.rate }, true)}>{s.name}</button>)}</div>
      <div className="range-row" style={{ marginTop: 8 }}><input type="range" min={1} max={48} step={1} value={t.rate} aria-label="Strikes per loop"
        onChange={e => set({ rate: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
    <div className="field">
      <div className="lbl fx"><span title="How thick the bolts are">Thickness</span><span className="mono dim">{t.width.toFixed(1)}×</span></div>
      <div className="range-row"><input type="range" min={40} max={250} value={Math.round(t.width * 100)} aria-label="Bolt thickness"
        onChange={e => set({ width: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
    {slider('Forks', 'branches', 0, 'A single clean bolt, or many forks branching off it')}
    {slider('Glow', 'glow', 0, 'The coloured glow and haze around each bolt')}
    {slider('Sky flash', 'flash', 0, 'How much each strike lights up the top of the screen')}
    {slider('Intensity', 'intensity', 0.1, 'How strong the whole storm is')}
    <div className="field">
      <div className="lbl fx"><span>Over text too</span><Toggle label="Lightning over text" on={t.front} onClick={() => set({ front: !t.front }, true)} /></div>
    </div>
    <button className="linkbtn" onClick={() => set({ ...DEFAULT_THUNDER, on: true }, true)}>Reset thunderstorm</button>
  </>
}

/** a season (or mist) card with its own live preview; it animates while hovered or switched on */
function PreviewCard({ id, name, icon, note, on, w, onClick, wide, extra }: {
  id: Season | 'mist' | 'aurora' | 'thunder'; name: string; icon: string; note: string; on: boolean; w: Weather; onClick: () => void; wide?: boolean; extra?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState(false)
  // scrolled out of the panel: no point animating it
  const [seen, setSeen] = useState(true)
  useEffect(() => {
    const c = ref.current
    if (!c || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting))
    io.observe(c)
    return () => io.disconnect()
  }, [])
  const live = (hover || on) && seen
  // what this card shows: its season (with the current settings when it is the active one), or mist alone
  const look = useMemo<Weather>(() => (id === 'thunder'
    ? { ...defaultWeather(null), thunder: { ...w.thunder, on: true, rate: Math.max(28, w.thunder.rate), reach: Math.max(0.6, w.thunder.reach), intensity: Math.max(0.85, w.thunder.intensity) } }
    : id === 'aurora'
    ? { ...defaultWeather(null), aurora: { ...w.aurora, on: true, intensity: Math.max(0.8, w.aurora.intensity), reach: Math.max(0.45, w.aurora.reach) } }
    : id === 'mist'
    ? { ...defaultWeather(null), mist: { ...w.mist, on: true, density: Math.max(0.55, w.mist.density) } }
    : { ...(on ? { ...w, mist: { ...w.mist, on: false }, aurora: { ...w.aurora, on: false }, thunder: { ...w.thunder, on: false } } : { ...defaultWeather(id), amount: 0.7, layer: 'front' as const }), size: (on ? w.size : 1) * 2.4 }), [id, on, w])
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')!
    const [a, b] = BACKDROPS[id]
    let raf = 0, last = 0
    const draw = (now: number) => {
      const g = ctx.createLinearGradient(0, 0, 0, c.height)
      g.addColorStop(0, a)
      g.addColorStop(1, b)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, c.width, c.height)
      // a faint "overlay" bar so the effect reads as over a stream layout
      ctx.fillStyle = 'rgba(255,255,255,.12)'
      ctx.fillRect(c.width * 0.08, c.height * 0.72, c.width * 0.5, c.height * 0.1)
      drawWeatherPreview(ctx, c.width, c.height, look, live ? now / 1000 : 5.3)
    }
    if (!live) { draw(0); return }
    const loop = (now: number) => {
      // 30 fps is plenty for a thumbnail
      if (now - last > 32) { last = now; draw(now) }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [id, live, look])
  return (
    <button className={'wx-card' + (on ? ' on' : '') + (wide ? ' wide' : '')} onClick={onClick} aria-pressed={on} title={note}
      onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
      <canvas ref={ref} width={wide ? 540 : 260} height={wide ? 120 : 150} />
      <span className="wx-label"><i>{icon}</i>{name}{extra && <em>add-on</em>}{on && <b className="wx-on">ON</b>}</span>
    </button>
  )
}
