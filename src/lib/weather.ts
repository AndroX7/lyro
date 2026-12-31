import type { Aurora, AuroraShape, Doc, FireworkKind, FireworkPattern, FireworkSound, FireworkZone, Fireworks, WeatherRun, Santa, SantaDir, FlowerKind, LeafPalette, Mist, MistCover, Season, SunSide, Thunder, ThunderZone, Weather, WeatherLayer } from '../types'

/**
 * Weather effects: one season at a time (winter, fall, spring, summer) plus mist, over the overlay.
 * This file is the model (defaults, normalising, older snow settings) and the timing of the events
 * (storms, gusts); the drawing is WebGL in weatherGl.ts.
 *
 * Everything repeats exactly every WEATHER_LOOP seconds, so GIF / MP4 exports loop seamlessly and the
 * editor, exports and OBS show the same frame for the same clock.
 */

export const WEATHER_LOOP = 16

export const SEASONS: { id: Season; name: string; icon: string; note: string }[] = [
  { id: 'winter', name: 'Winter', icon: '❄', note: 'Snow, with a storm now and then' },
  { id: 'fall', name: 'Fall', icon: '🍂', note: 'Autumn leaves in swirling gusts' },
  { id: 'spring', name: 'Spring', icon: '🌸', note: 'Blossoms drifting and blooming' },
  { id: 'summer', name: 'Summer', icon: '☀', note: 'Sunshine, light rays and thin clouds' },
]

export const FLOWERS: { id: FlowerKind; name: string }[] = [
  { id: 'sakura', name: 'Sakura' }, { id: 'daisy', name: 'Daisy' }, { id: 'plumeria', name: 'Plumeria' }, { id: 'lavender', name: 'Violet' },
]

export const DEFAULT_MIST: Mist = { on: false, c1: '#3a7bff', c2: '#7a4dff', c3: '#c6e6ff', density: 0.6, cover: 'edges', speed: 1, reach: 0.45, feather: 0.5, thickness: 0.4, front: false }

/** quick picks for how thick the mist is (0.4 = the look it always had) */
export const THICKNESS_STOPS: { name: string; v: number }[] = [{ name: 'Thin', v: 0.12 }, { name: 'Normal', v: 0.4 }, { name: 'Thick', v: 0.75 }, { name: 'Heavy', v: 1 }]

export const DEFAULT_AURORA: Aurora = {
  on: false, c1: '#5b1fd1', c2: '#c13dff', c3: '#ff8af0', reach: 0.38, shape: 'sides', feather: 0.35, glow: 0.75, speed: 1, intensity: 0.95, front: false,
}

export const DEFAULT_THUNDER: Thunder = {
  on: false, c1: '#ffffff', c2: '#8fc4ff', c3: '#6a4dff', zone: 'across', reach: 0.42, rate: 24, branches: 0.75, width: 1.15, glow: 0.8, flash: 0.75, intensity: 1, front: false,
}

export const FIREWORK_KINDS: { id: FireworkKind; name: string; hint: string }[] = [
  { id: 'peony', name: 'Peony', hint: 'A round ball of bright stars' },
  { id: 'chrysanthemum', name: 'Chrysanthemum', hint: 'A ball of stars leaving long glittering trails' },
  { id: 'ring', name: 'Ring', hint: 'A ring of stars, tilted in 3D' },
  { id: 'willow', name: 'Willow', hint: 'Golden trails drooping slowly down, like a willow tree' },
  { id: 'palm', name: 'Palm', hint: 'A few thick comets, curving down like palm fronds' },
  { id: 'heart', name: 'Heart', hint: 'Stars in the shape of a heart' },
]

export const FIREWORK_SOUNDS: { id: FireworkSound; name: string; hint: string }[] = [
  { id: 'launch', name: 'Launch', hint: 'The mortar\'s thump as a rocket goes up' },
  { id: 'whistle', name: 'Whistle', hint: 'The whistle (or whoosh) as it rises' },
  { id: 'boom', name: 'Boom', hint: 'The fuse fizzing, then the boom of the burst' },
  { id: 'crackle', name: 'Crackle', hint: 'Crackling stars popping as they burn out' },
]
export const defaultMix = (): Fireworks['mix'] => ({ launch: { on: true, vol: 1 }, whistle: { on: true, vol: 1 }, boom: { on: true, vol: 1 }, crackle: { on: true, vol: 1 } })

export const DEFAULT_FIREWORKS: Fireworks = {
  on: false, c1: '#ff2d6f', c2: '#ffd23f', c3: '#3dd6ff', rate: 12, pattern: 'steady', size: 1, variety: 0.7, height: 0.62, zone: 'across',
  kinds: ['peony', 'chrysanthemum', 'ring', 'willow', 'palm'], crackle: true, rockets: true, light: 0.75, smoke: 0.45, intensity: 1, front: false,
  sound: true, volume: 0.7, mix: defaultMix(), big: true,
}

export const DEFAULT_RUN: WeatherRun = { onStart: false, running: false, at: 0, fwDur: 30 }
/** quick picks for how long a started fireworks show lasts (0 = until stopped) */
export const FW_DURATIONS: { name: string; s: number }[] = [{ name: '15 s', s: 15 }, { name: '30 s', s: 30 }, { name: '1 min', s: 60 }, { name: '2 min', s: 120 }, { name: '5 min', s: 300 }, { name: 'Until stopped', s: 0 }]

/** quick picks for how often they go up (shells per loop) */
export const FIREWORK_RATES: { name: string; rate: number }[] = [{ name: 'Calm', rate: 5 }, { name: 'Festive', rate: 12 }, { name: 'Party', rate: 22 }, { name: 'Finale', rate: 36 }]
/** quick picks for how high they burst */
export const FIREWORK_HEIGHTS: { name: string; height: number }[] = [{ name: 'Low', height: 0.42 }, { name: 'Mid', height: 0.62 }, { name: 'High', height: 0.8 }]

export const DEFAULT_SANTA: Santa = { on: false, every: 20, duration: 7, height: 0.14, size: 1, dir: 'ltr', fall: 0.6, glitter: 0.7 }

/** quick picks for how far down the lightning reaches */
export const THUNDER_STOPS: { name: string; reach: number }[] = [{ name: 'Short', reach: 0.26 }, { name: 'Mid', reach: 0.42 }, { name: 'Long', reach: 0.65 }]
/** quick picks for how often it strikes (per loop) */
export const RATE_STOPS: { name: string; rate: number }[] = [{ name: 'Light', rate: 8 }, { name: 'Storm', rate: 24 }, { name: 'Heavy', rate: 36 }, { name: 'Wild', rate: 48 }]

/** quick picks for how high the aurora rises */
export const AURORA_STOPS: { name: string; reach: number }[] = [{ name: 'Low', reach: 0.22 }, { name: 'Mid', reach: 0.38 }, { name: 'High', reach: 0.62 }]

/** quick picks for how far the mist reaches */
export const REACH_STOPS: { name: string; reach: number }[] = [{ name: 'Edges', reach: 0.18 }, { name: 'Mid', reach: 0.45 }, { name: 'Center', reach: 0.95 }]

/** per season: the settings that suit it best */
const SEASON_DEFAULTS: Record<Season, Partial<Weather>> = {
  winter: { amount: 0.55, size: 1, speed: 1, wind: 0.15, opacity: 1 },
  fall: { amount: 0.5, size: 1, speed: 1, wind: 0.25, opacity: 1 },
  spring: { amount: 0.5, size: 1, speed: 1, wind: 0.1, opacity: 0.9 },
  summer: { amount: 0.6, size: 1, speed: 1, wind: 0.05, opacity: 1 },
}

export function defaultWeather(season: Season | null = 'winter'): Weather {
  return {
    season, amount: 0.5, size: 1, speed: 1, wind: 0.15, opacity: 1, layer: 'depth',
    storms: true, gusts: true, leaves: 'mixed', flowers: ['sakura', 'daisy', 'plumeria', 'lavender'], garden: true,
    sun: 'left', rays: true, clouds: true, motes: true,
    mist: { ...DEFAULT_MIST },
    aurora: { ...DEFAULT_AURORA },
    thunder: { ...DEFAULT_THUNDER },
    fireworks: { ...DEFAULT_FIREWORKS, kinds: [...DEFAULT_FIREWORKS.kinds], mix: defaultMix() },
    run: { ...DEFAULT_RUN },
    santa: { ...DEFAULT_SANTA },
    ...(season ? SEASON_DEFAULTS[season] : {}),
  }
}

/** Switch season, taking its preferred amount / wind / opacity but keeping everything else. */
export const withSeason = (w: Weather, season: Season | null): Weather => ({ ...w, ...(season ? SEASON_DEFAULTS[season] : {}), season })

/** anything to draw: a season, mist, aurora, thunder or fireworks */
export const weatherOn = (w: Weather) => !!w.season || w.mist.on || w.aurora.on || w.thunder.on || w.fireworks.on
export const hasWeather = (doc: Doc) => !!doc.weather && weatherOn(doc.weather)

const num = (v: unknown, d: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d)
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const color = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d)
const oneOf = <T extends string>(v: unknown, opts: readonly T[], d: T): T => (opts.includes(v as T) ? (v as T) : d)

/** Coerce untrusted weather settings; older projects' `snow` becomes winter. */
export function normalizeWeather(raw: unknown, snow?: unknown): Weather | null {
  if (!raw || typeof raw !== 'object') {
    if (!snow || typeof snow !== 'object') return null
    const s = snow as Record<string, unknown>
    if (num(s.amount, 0.5, 0, 1) <= 0) return null
    // the old snow, as winter (no storms, so it looks the way it did)
    return {
      ...defaultWeather('winter'), amount: num(s.amount, 0.5, 0, 1), size: num(s.size, 1, 0.3, 3), speed: num(s.speed, 1, 0.2, 3),
      wind: num(s.wind, 0.15, -1, 1), layer: s.front === false ? 'behind' : 'front', storms: false,
    }
  }
  const r = raw as Record<string, unknown>
  const d = defaultWeather(null)
  const m = (r.mist && typeof r.mist === 'object' ? r.mist : {}) as Record<string, unknown>
  const au = (r.aurora && typeof r.aurora === 'object' ? r.aurora : {}) as Record<string, unknown>
  const da = DEFAULT_AURORA
  const tr = (r.thunder && typeof r.thunder === 'object' ? r.thunder : {}) as Record<string, unknown>
  const dt = DEFAULT_THUNDER
  const fw = (r.fireworks && typeof r.fireworks === 'object' ? r.fireworks : {}) as Record<string, unknown>
  const df = DEFAULT_FIREWORKS
  const ru = (r.run && typeof r.run === 'object' ? r.run : {}) as Record<string, unknown>
  const kinds = Array.isArray(fw.kinds) ? fw.kinds.filter((k): k is FireworkKind => FIREWORK_KINDS.some(x => x.id === k)) : []
  const sa = (r.santa && typeof r.santa === 'object' ? r.santa : {}) as Record<string, unknown>
  const ds = DEFAULT_SANTA
  const flowers = Array.isArray(r.flowers) ? r.flowers.filter((f): f is FlowerKind => FLOWERS.some(x => x.id === f)) : d.flowers
  return {
    season: r.season == null ? null : oneOf<Season>(r.season, ['winter', 'fall', 'spring', 'summer'], 'winter'),
    amount: num(r.amount, 0.5, 0, 1), size: num(r.size, 1, 0.3, 3), speed: num(r.speed, 1, 0.2, 3), wind: num(r.wind, 0.15, -1, 1),
    opacity: num(r.opacity, 1, 0.05, 1),
    layer: oneOf<WeatherLayer>(r.layer, ['behind', 'depth', 'front'], 'depth'),
    storms: bool(r.storms, d.storms), gusts: bool(r.gusts, d.gusts),
    leaves: oneOf<LeafPalette>(r.leaves, ['mixed', 'red', 'gold'], d.leaves),
    flowers: flowers.length ? [...new Set(flowers)] : d.flowers,
    garden: bool(r.garden, d.garden),
    sun: oneOf<SunSide>(r.sun, ['left', 'center', 'right'], d.sun),
    rays: bool(r.rays, d.rays), clouds: bool(r.clouds, d.clouds), motes: bool(r.motes, d.motes),
    mist: {
      on: bool(m.on, false), c1: color(m.c1, DEFAULT_MIST.c1), c2: color(m.c2, DEFAULT_MIST.c2), c3: color(m.c3, DEFAULT_MIST.c3),
      density: num(m.density, DEFAULT_MIST.density, 0.05, 1), cover: oneOf<MistCover>(m.cover, ['edges', 'bottom', 'full'], DEFAULT_MIST.cover),
      speed: num(m.speed, 1, 0.2, 3), front: bool(m.front, false),
      reach: num(m.reach, DEFAULT_MIST.reach, 0.05, 1), feather: num(m.feather, DEFAULT_MIST.feather, 0, 1),
      thickness: num(m.thickness, DEFAULT_MIST.thickness, 0, 1),
    },
    aurora: {
      on: bool(au.on, false), c1: color(au.c1, da.c1), c2: color(au.c2, da.c2), c3: color(au.c3, da.c3),
      reach: num(au.reach, da.reach, 0.08, 0.9), shape: oneOf<AuroraShape>(au.shape, ['sides', 'even', 'center'], da.shape),
      feather: num(au.feather, da.feather, 0, 1), glow: num(au.glow, da.glow, 0, 1), speed: num(au.speed, da.speed, 0.2, 3),
      intensity: num(au.intensity, da.intensity, 0.1, 1), front: bool(au.front, false),
    },
    thunder: {
      on: bool(tr.on, false), c1: color(tr.c1, dt.c1), c2: color(tr.c2, dt.c2), c3: color(tr.c3, dt.c3),
      zone: oneOf<ThunderZone>(tr.zone, ['across', 'sides', 'left', 'center', 'right'], dt.zone),
      reach: num(tr.reach, dt.reach, 0.12, 0.9), rate: Math.round(num(tr.rate, dt.rate, 1, 48)), branches: num(tr.branches, dt.branches, 0, 1),
      width: num(tr.width, dt.width, 0.4, 2.5), glow: num(tr.glow, dt.glow, 0, 1), flash: num(tr.flash, dt.flash, 0, 1),
      intensity: num(tr.intensity, dt.intensity, 0.1, 1), front: bool(tr.front, false),
    },
    fireworks: {
      on: bool(fw.on, false), c1: color(fw.c1, df.c1), c2: color(fw.c2, df.c2), c3: color(fw.c3, df.c3),
      rate: Math.round(num(fw.rate, df.rate, 1, 36)), pattern: oneOf<FireworkPattern>(fw.pattern, ['steady', 'volleys'], df.pattern),
      size: num(fw.size, df.size, 0.4, 2.5), variety: num(fw.variety, df.variety, 0, 1), height: num(fw.height, df.height, 0.25, 0.9),
      zone: oneOf<FireworkZone>(fw.zone, ['across', 'sides', 'center'], df.zone),
      kinds: kinds.length ? [...new Set(kinds)] : [...df.kinds],
      crackle: bool(fw.crackle, df.crackle), rockets: bool(fw.rockets, df.rockets),
      light: num(fw.light, df.light, 0, 1), smoke: num(fw.smoke, df.smoke, 0, 1), intensity: num(fw.intensity, df.intensity, 0.1, 1),
      front: bool(fw.front, false), sound: bool(fw.sound, df.sound), volume: num(fw.volume, df.volume, 0, 1),
      mix: Object.fromEntries(FIREWORK_SOUNDS.map(({ id }) => {
        const m = (fw.mix && typeof fw.mix === 'object' ? (fw.mix as Record<string, unknown>)[id] : null) as Record<string, unknown> | null
        return [id, { on: bool(m?.on, true), vol: num(m?.vol, 1, 0, 1.5) }]
      })) as Fireworks['mix'],
      big: bool(fw.big, df.big),
    },
    run: {
      onStart: bool(ru.onStart, false), running: bool(ru.running, false), at: num(ru.at, 0, 0, 1e15),
      fwDur: Math.round(num(ru.fwDur, DEFAULT_RUN.fwDur, 0, 3600)),
    },
    santa: {
      on: bool(sa.on, false), every: num(sa.every, ds.every, 3, 120), duration: num(sa.duration, ds.duration, 1.5, 30),
      height: num(sa.height, ds.height, 0.02, 0.6), size: num(sa.size, ds.size, 0.3, 3), dir: oneOf<SantaDir>(sa.dir, ['ltr', 'rtl', 'alt'], ds.dir),
      fall: num(sa.fall, ds.fall, 0.05, 1), glitter: num(sa.glitter, ds.glitter, 0, 1),
    },
  }
}

/* ---------- timing of the events (pure functions of the clock, periodic over the loop) ---------- */

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** 0 → 1 → 0 between a and d (up over a..b, down over c..d) */
const bump = (x: number, a: number, b: number, c: number, d: number) => smooth(a, b, x) * (1 - smooth(c, d, x))

/** where in the loop the clock is, 0..1 */
export const loopPhase = (clock: number) => (((clock / WEATHER_LOOP) % 1) + 1) % 1

/** winter: how strong the snowstorm is now (one per loop, about four seconds) */
export const stormAt = (w: Weather, clock: number) => (w.season === 'winter' && w.storms ? bump(loopPhase(clock), 0.48, 0.58, 0.74, 0.86) : 0)

/** the wind right now: the setting, turning gently (and hard in a storm), always back where it started after a loop */
export function windAt(w: Weather, clock: number) {
  const th = loopPhase(clock) * Math.PI * 2
  const turn = w.season === 'winter' && w.storms ? 0.35 * Math.sin(th) + 0.18 * Math.sin(2 * th + 1.3) : 0.12 * Math.sin(th + 0.7)
  return w.wind + turn + stormAt(w, clock) * (w.wind >= 0 ? 0.9 : -0.9)
}

export interface Gust { x: number; y: number; r: number; a: number }

/**
 * fall: two swirling gusts per loop, crossing the screen in opposite directions at different heights.
 * Leaves near a gust's centre are turned around it by angle `a` (radians), so they loop and spiral.
 */
export function gustsAt(w: Weather, clock: number, W: number, H: number): [Gust, Gust] {
  const tl = loopPhase(clock)
  const on = w.season === 'fall' && w.gusts ? 1 : 0
  const g = (a: number, b: number, fromLeft: boolean, y: number, turn: number): Gust => {
    const k = bump(tl, a, a + 0.06, b - 0.06, b) * on
    const s = smooth(a, b, tl)
    const x = fromLeft ? -0.15 * W + s * 1.3 * W : 1.15 * W - s * 1.3 * W
    return { x, y: y * H + Math.sin(s * Math.PI * 2) * 0.06 * H, r: 0.3 * H, a: turn * k * (0.6 + 0.6 * Math.min(1, Math.abs(w.wind) + 0.4)) }
  }
  return [g(0.12, 0.42, true, 0.42, 2.9), g(0.58, 0.9, false, 0.62, -2.6)]
}
