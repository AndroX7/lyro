import { useEffect, useState } from 'react'
import type { Weather, WeatherRun } from '../types'
import { useStore } from '../store'
import { DEFAULT_RUN, SEASONS, defaultWeather, weatherOn } from './weather'

/* Start / Stop from the Replace tab (see weatherRun.ts): each one undo step, and live in OBS like the ad break. */

const put = (weather: Weather) => {
  const s = useStore.getState()
  useStore.setState({ doc: { ...s.doc, weather } })
  s.commit()
}

/** Start the season and effects now (again from the beginning if they were on); from now on they wait for Start. */
export function startEffects() {
  const w = useStore.getState().doc.weather
  if (!w || !weatherOn(w)) return
  put({ ...w, run: { ...w.run, onStart: true, running: true, at: Date.now() } })
}

export function stopEffects() {
  const w = useStore.getState().doc.weather
  if (!w) return
  put({ ...w, run: { ...w.run, running: false } })
}

/** Change how the run works (the fireworks show's length, waiting for Start or always on). */
export function setRun(patch: Partial<WeatherRun>, commit = true) {
  const s = useStore.getState()
  const w = s.doc.weather ?? defaultWeather(null)
  useStore.setState({ doc: { ...s.doc, weather: { ...w, run: { ...DEFAULT_RUN, ...w.run, ...patch } } } })
  if (commit) s.commit()
}

/** re-renders every quarter second while the run is on (a timed show ends by itself); returns true */
export function useRunTick(w: Weather | null) {
  const [, tick] = useState(0)
  const on = !!w?.run.onStart && w.run.running
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => tick(n => n + 1), 250)
    return () => clearInterval(id)
  }, [on])
  return true
}

/** the season and effects picked, for the Replace card: icon + name */
export function effectsPicked(w: Weather | null) {
  if (!w) return []
  const out: { icon: string; name: string }[] = []
  if (w.season) { const s = SEASONS.find(x => x.id === w.season)!; out.push({ icon: s.icon, name: s.name }) }
  if (w.mist.on) out.push({ icon: '🌫', name: 'Mist' })
  if (w.aurora.on) out.push({ icon: '🌌', name: 'Aurora' })
  if (w.thunder.on) out.push({ icon: '⚡', name: 'Thunder' })
  if (w.fireworks.on) out.push({ icon: '🎆', name: 'Fireworks' })
  return out
}
