import type { Weather, WeatherRun } from '../types'
import { weatherOn } from './weather'
import { showEnd } from './fireworks'

/**
 * Start / Stop for the season and effects (the Replace tab). Once set to wait for Start, they show only
 * while started; the fireworks then run a show of their own length (closing with the grand firework)
 * and go quiet, while a season, mist, aurora or thunder keep going until Stop.
 *
 * The start is kept as wall-clock time (Date.now()) in the project, so the editor, OBS and a page reloaded
 * mid-show all agree on how far the show is; each renderer turns it into its own clock once.
 */

/** start time (Date.now()) → the renderer clock (s) at that moment, worked out once per start */
const starts = new Map<number, number>()

/** how long ago the run started (s) */
export const runElapsed = (r: WeatherRun) => Math.max(0, (Date.now() - r.at) / 1000)

/** the fireworks show of this run is over (a timed show past its end) */
export const fireworksDone = (w: Weather) => w.run.fwDur > 0 && runElapsed(w.run) > showEnd(w.run.fwDur)

/** the run is showing anything right now (a timed fireworks show alone ends by itself) */
export function runLive(w: Weather) {
  if (!w.run.onStart) return weatherOn(w)
  if (!w.run.running) return false
  const others = !!w.season || w.mist.on || w.aurora.on || w.thunder.on
  return others || (w.fireworks.on && !fireworksDone(w))
}

/**
 * The weather to draw at renderer `clock`: as it is when it does not wait for Start (or for an export /
 * a thumbnail: `instant`, the effects as they look running); null while waiting; else with the fireworks'
 * show on the renderer's clock (off once a timed show is over).
 */
export function weatherNow(w: Weather | null, clock: number, instant: boolean): Weather | null {
  if (!w || instant || !w.run.onStart) return w
  if (!w.run.running) return null
  let start = starts.get(w.run.at)
  if (start == null) {
    if (starts.size > 32) starts.clear()
    start = clock - runElapsed(w.run)
    starts.set(w.run.at, start)
  }
  if (!w.fireworks.on) return w
  const dur = w.run.fwDur > 0 ? w.run.fwDur : Infinity
  if (clock - start > showEnd(dur)) {
    const rest = { ...w, fireworks: { ...w.fireworks, on: false } }
    return weatherOn(rest) ? rest : null
  }
  return { ...w, fireworks: { ...w.fireworks, show: { start, dur } } }
}
