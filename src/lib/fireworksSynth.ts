/**
 * The fireworks' sounds, synthesised (no files): booms (three variants), crackle, whistle, whoosh, the fuse's
 * fizz and the mortar's thump. ~0.4 s of number crunching, so it runs in a worker (fireworksSound.ts).
 */

/** one sound: its channels (mono or stereo) */
export type Clip = Float32Array[]
export interface SynthBank { boom: Clip[]; crackle: Clip; whistle: Clip; whoosh: Clip; fuse: Clip; thump: Clip }

/** Every sound at sample rate `sr` (pure: runs in a worker, see fireworksSynth.worker.ts). */
export function synthBank(sr: number): SynthBank {
  const r = rng(0x50f7)
  const buf = (secs: number, fill: (d: Float32Array, n: number) => void, stereo = false): Clip => {
    const n = Math.round(secs * sr)
    const L = new Float32Array(n)
    fill(L, n)
    const out = [L]
    if (stereo) {
      // a slightly different right channel (delayed, filtered) for width
      const R = new Float32Array(n), off = Math.round(0.011 * sr)
      let y = 0
      for (let i = 0; i < n; i++) { const x = i >= off ? L[i - off] : 0; y += (x - y) * 0.6; R[i] = y }
      out.push(R)
    }
    normalise(out)
    return out
  }
  const boom = (variant: number) => buf(2.6, (d, n) => {
    let lp1 = 0, lp2 = 0, lp3 = 0, ph = 0
    for (let i = 0; i < n; i++) {
      const t = i / sr, w = r() * 2 - 1
      // the crack: a hard transient
      const crack = w * Math.exp(-t / 0.006) * 0.9
      // the body: noise through a lowpass closing from ~900 Hz to ~120 Hz
      const fc = 120 + 780 * Math.exp(-t / (0.09 + variant * 0.03))
      lp1 += (w - lp1) * (1 - Math.exp(-2 * Math.PI * fc / sr))
      lp2 += (lp1 - lp2) * (1 - Math.exp(-2 * Math.PI * fc / sr))
      const body = lp2 * 3.2 * (Math.exp(-t / (0.32 + variant * 0.06)) + 0.35 * Math.exp(-t / 1.1))
      // the thump: a sine falling from ~95 to ~38 Hz
      const f = 38 + 57 * Math.exp(-t / 0.08)
      ph += 2 * Math.PI * f / sr
      const thump = Math.sin(ph) * Math.exp(-t / 0.24) * Math.min(1, t / 0.003)
      // the rumble rolling off the buildings: a low, slow tail
      lp3 += (w - lp3) * (1 - Math.exp(-2 * Math.PI * 90 / sr))
      const rumble = lp3 * 4 * Math.exp(-t / 0.9) * Math.min(1, t / 0.05)
      d[i] = crack + body + thump * 0.9 + rumble * 0.5
    }
    // echoes
    for (const [delay, k] of [[0.29 + variant * 0.05, 0.3], [0.71 + variant * 0.07, 0.16]] as const) {
      const off = Math.round(delay * sr)
      for (let i = n - 1; i >= off; i--) d[i] += d[i - off] * k
    }
  }, true)
  const crackle = buf(1.2, (d, n) => {
    // pops: short bursts of bright noise, scattered most densely in the middle
    for (let k = 0; k < 150; k++) {
      const at = Math.floor((0.02 + 0.9 * Math.pow(r(), 0.85)) * n)
      const len = Math.floor((0.0012 + r() * 0.0035) * sr), amp = 0.35 + r() * 0.65
      let prev = 0
      for (let i = 0; i < len && at + i < n; i++) { const w = r() * 2 - 1; d[at + i] += (w - prev) * amp * Math.exp(-i / (len * 0.3)); prev = w }
    }
    // the sizzle under them
    let hp = 0, prev = 0
    for (let i = 0; i < n; i++) { const w = r() * 2 - 1; hp = 0.85 * (hp + w - prev); prev = w; d[i] += hp * 0.05 * Math.sin(Math.PI * i / n) }
  }, true)
  const whistle = buf(2.4, (d, n) => {
    let ph = 0, bp = 0, lp = 0
    for (let i = 0; i < n; i++) {
      const t = i / sr, u = i / n
      // rising pitch, a slight warble
      const f = 950 + 1700 * u * u + 30 * Math.sin(t * 2 * Math.PI * 9)
      ph += 2 * Math.PI * f / sr
      const env = Math.min(1, t / 0.12) * (0.55 + 0.45 * u)
      const w = r() * 2 - 1
      lp += (w - lp) * 0.3; bp = w - lp
      d[i] = (Math.sin(ph) * 0.55 + Math.sin(ph * 2) * 0.08) * env + bp * 0.06 * env
    }
  })
  const whoosh = buf(2.4, (d, n) => {
    // noise through a resonant band rising from ~250 Hz to ~2.4 kHz
    let low = 0, band = 0
    for (let i = 0; i < n; i++) {
      const u = i / n, fc = 250 + 2150 * u * u
      const f = 2 * Math.sin(Math.PI * fc / sr), q = 0.35
      const w = r() * 2 - 1
      low += f * band; const high = w - low - q * band; band += f * high
      d[i] = band * Math.min(1, i / (0.08 * sr)) * (0.4 + 0.6 * u)
    }
  })
  const fuse = buf(0.6, (d, n) => {
    // a fizz rising to the burst, crackly, cut off sharp
    let prev = 0, hp = 0
    for (let i = 0; i < n; i++) {
      const u = i / n, w = r() * 2 - 1
      hp = 0.7 * (hp + w - prev); prev = w
      const sput = 0.6 + 0.4 * (r() < 0.04 ? 1 : 0)
      d[i] = hp * (0.15 + 0.85 * u * u) * sput
    }
  })
  const thump = buf(0.5, (d, n) => {
    let ph = 0, lp = 0
    for (let i = 0; i < n; i++) {
      const t = i / sr, w = r() * 2 - 1
      const f = 50 + 110 * Math.exp(-t / 0.035)
      ph += 2 * Math.PI * f / sr
      lp += (w - lp) * 0.08
      d[i] = (Math.sin(ph) * Math.exp(-t / 0.09) + lp * 2.5 * Math.exp(-t / 0.05)) * Math.min(1, t / 0.002)
    }
  })
  return { boom: [boom(0), boom(1), boom(2)], crackle, whistle, whoosh, fuse, thump }
}

function normalise(clip: Clip) {
  let peak = 0
  for (const d of clip) for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]))
  if (peak <= 0) return
  const k = 0.9 / peak
  for (const d of clip) for (let i = 0; i < d.length; i++) d[i] *= k
}

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
