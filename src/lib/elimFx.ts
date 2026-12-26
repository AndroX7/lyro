import type { Asset, Doc, ElimFx } from '../types'
import { DEFAULT_KEY, DEFAULT_LUMA, applyKey, applyLumaKey, sourceSize } from './chroma'
import { assetFrame, touchVideo } from './media'
import { layerAssetIds } from './layers'
import type { Rect } from './geometry'

/**
 * The eliminated effect: a video (or GIF / animated WebP) the user imported, played when a card is
 * marked eliminated, over that card (clipped to it) or once over the whole screen. Its background is
 * removed live: a green (any colour) screen with the chroma key, or a black screen with the luma key.
 *
 * Playback: a video plays on the asset's own (muted) element, restarted from its first frame when a
 * card is newly eliminated, so it costs no extra decoder. Each renderer (editor, OBS) notices the mark
 * itself, like the skull, and an overlay that loads with a card already eliminated does not replay it.
 *
 * Cost: one keyed frame per new video frame (the GPU key, ~1 ms at 720p), reused for every card and for
 * the screen refreshes between video frames; sources wider than KEY_MAX are keyed at KEY_MAX.
 */

export const defaultElimFx = (assetId: string): ElimFx => ({
  assetId, key: 'black', green: { ...DEFAULT_KEY }, black: { ...DEFAULT_LUMA },
  place: 'screen', fit: 'cover', scale: 1, opacity: 1, loop: false, skull: true, sound: true, volume: 1,
})

/** a spot that can show the effect: its box, whether it is eliminated, and when that started (ms, performance.now) */
export interface FxSpot { box: Rect; on: boolean; at: number; clip?: (ctx: CanvasRenderingContext2D) => void }

/** how long a still picture shows when it plays once */
const STILL_S = 2
const KEY_MAX = 1280

let busyUntil = 0
let loopSeen = -Infinity
let previewAt = -Infinity
const restarted = new Map<string, number>()
/**
 * A video effect's current run: it lasts until the video itself has played through (not a timer from
 * the mark, which a slow first frame or a slow seek would cut short), and shows nothing while the
 * restart is still seeking (that would flash the old frame from the middle).
 */
const runs = new Map<string, { mark: number; max: number; done: boolean }>()
const previewers = new Set<() => void>()
/** Play now: the cue last seen (per effect file) and when it changed; first seen = already played */
const cues = new Map<string, { cue: number; at: number }>()

/* ---------- sound ---------- */

/**
 * The video's sound plays on its own element (the picture's element stays muted so it may autoplay
 * everywhere), from the start, once per elimination. The control page's monitor is muted.
 */
let muted = false
const sounds = new Map<string, HTMLAudioElement>()
export function setElimFxMuted(m: boolean) { muted = m; if (m) stopSound() }
function stopSound() { for (const s of sounds.values()) if (!s.paused) s.pause() }
/** the effect's sound element, made (and loading) ahead of its first use */
function soundOf(a: Asset & { media: { kind: 'video'; src: string } }) {
  let s = sounds.get(a.id)
  if (!s || s.src !== a.media.src) {
    s?.pause()
    if (sounds.size > 8) { for (const x of sounds.values()) x.pause(); sounds.clear() }
    s = Object.assign(new Audio(), { preload: 'auto', src: a.media.src })
    sounds.set(a.id, s)
  }
  return s
}
function playSound(fx: ElimFx, a: Asset) {
  if (muted || !fx.sound || fx.volume <= 0 || a.media?.kind !== 'video') return
  const s = soundOf(a as Asset & { media: { kind: 'video'; src: string } })
  for (const x of sounds.values()) if (x !== s) x.pause()
  s.volume = fx.volume
  s.currentTime = 0
  // a browser tab may refuse sound before a click (OBS never does): the effect still plays, silent
  void s.play().catch(() => {})
}

/** true while an effect is on screen and moving (the editor and OBS keep redrawing) */
export const elimFxBusy = () => { const now = performance.now(); return now < busyUntil || now - loopSeen < 400 }

/** Play the effect again on every eliminated card now (editor preview). */
export function previewElimFx() {
  previewAt = performance.now()
  for (const f of previewers) f()
}
/** `f` runs when a preview starts (the stage starts redrawing); returns an unsubscribe */
export function onElimPreview(f: () => void) { previewers.add(f); return () => { previewers.delete(f) } }

const durationOf = (a: Asset) => a.media?.duration ?? STILL_S

/** when the last Play now started (ms), or -Infinity; a press seen later starts it now */
function cueStart(fx: ElimFx, instant: boolean): number {
  if (instant) return -Infinity
  const c = fx.cue ?? 0
  let s = cues.get(fx.assetId)
  if (!s) { if (cues.size > 50) cues.clear(); cues.set(fx.assetId, s = { cue: c, at: -Infinity }) }
  // only a press plays it (an undo stepping back does not)
  else if (c > s.cue) { s.cue = c; s.at = performance.now() }
  else s.cue = c
  return s.at
}

/** the Play now run still on (its start), or null: a once-video until it has played through, else its duration */
function cueRun(fx: ElimFx, a: Asset | undefined, instant: boolean): number | null {
  const at = cueStart(fx, instant)
  if (!a || !Number.isFinite(at)) return null
  const now = performance.now(), run = runs.get(a.id)
  if (!fx.loop && a.media?.kind === 'video' && run && run.mark === at) return run.done ? null : at
  // (a slow first frame / seek gets a moment more)
  return now - at < durationOf(a) * 1000 + (a.media?.kind === 'video' ? 1500 : 0) ? at : null
}

/** true while Play now is on: the scene draws the effect even with nothing eliminated */
export const elimCueLive = (doc: Doc, assets: Record<string, Asset>, instant: boolean) =>
  !!doc.elimFx && cueRun(doc.elimFx, assets[doc.elimFx.assetId], instant) != null

/** Play the effect now, without eliminating anything (one undo step; OBS plays it too when live). */
export function playElimFxNow(doc: Doc): Doc {
  return doc.elimFx ? { ...doc, elimFx: { ...doc.elimFx, cue: (doc.elimFx.cue ?? 0) + 1 } } : doc
}

/** an effect video with nothing to show is paused (it would keep decoding in the background), unless a layer shows it too */
function rest(doc: Doc, a: Asset) {
  if (a.media?.kind !== 'video' || a.media.video.paused) return
  if (doc.layers.some(l => layerAssetIds(l).includes(a.id))) return
  a.media.video.pause()
}

/* ---------- keying ---------- */

let small: HTMLCanvasElement | null = null
let keyed: { canvas: HTMLCanvasElement; src: CanvasImageSource | null; time: number; sig: string } | null = null

/** The source with its background removed, kept until the next video frame (or setting) arrives. */
function keyedFrame(fx: ElimFx, src: CanvasImageSource): CanvasImageSource {
  if (fx.key === 'none') return src
  const time = src instanceof HTMLVideoElement ? src.currentTime : 0
  const sig = fx.key === 'green' ? `g|${fx.green.color}|${fx.green.similarity}|${fx.green.smoothness}|${fx.green.spill}` : `b|${fx.black.threshold}|${fx.black.softness}`
  if (keyed && keyed.src === src && keyed.time === time && keyed.sig === sig) return keyed.canvas
  let { w, h } = sourceSize(src)
  if (!w || !h) return src
  let input: CanvasImageSource = src
  if (w > KEY_MAX) {
    // a 4K effect is keyed at 1280 wide: plenty for a card, and a quarter of the work
    h = Math.round((h * KEY_MAX) / w); w = KEY_MAX
    small ??= document.createElement('canvas')
    if (small.width !== w) small.width = w
    if (small.height !== h) small.height = h
    const sx = small.getContext('2d')!
    sx.clearRect(0, 0, w, h)
    sx.drawImage(src, 0, 0, w, h)
    input = small
  }
  const out = fx.key === 'green' ? applyKey(input, fx.green) : applyLumaKey(input, fx.black)
  // the keyer's canvas is shared with other keyed layers: keep a copy
  const canvas = keyed?.canvas ?? document.createElement('canvas')
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const c = canvas.getContext('2d')!
  c.clearRect(0, 0, w, h)
  c.drawImage(out, 0, 0, w, h)
  keyed = { canvas, src, time, sig }
  return canvas
}

/**
 * Get the effect ready before it is needed (called when idle): the keyer's shaders and canvases at the
 * effect's size, and its sound loaded, so the first frame of an elimination / Play now does not stall.
 */
export function warmElimFx(fx: ElimFx, a: Asset | undefined) {
  if (!a) return
  try { if (fx.key !== 'none') keyedFrame(fx, a.img) } catch { /* it is only a head start */ }
  if (!muted && fx.sound && a.media?.kind === 'video') soundOf(a as Asset & { media: { kind: 'video'; src: string } })
}

/** Draw `src` (already keyed) into `area` by the effect's fit and size, at its opacity. */
function place(ctx: CanvasRenderingContext2D, fx: ElimFx, src: CanvasImageSource, area: Rect, clip: boolean | ((ctx: CanvasRenderingContext2D) => void)) {
  const { w: iw, h: ih } = sourceSize(src)
  if (!iw || !ih || area.w <= 0 || area.h <= 0) return
  const k = (fx.fit === 'cover' ? Math.max(area.w / iw, area.h / ih) : Math.min(area.w / iw, area.h / ih)) * fx.scale
  const dw = iw * k, dh = ih * k
  ctx.save()
  ctx.globalAlpha *= fx.opacity
  // cut to the card: its own outline when it has one (a round avatar), else its box
  if (typeof clip === 'function') { clip(ctx); ctx.clip() } else if (clip) { ctx.beginPath(); ctx.rect(area.x, area.y, area.w, area.h); ctx.clip() }
  ctx.drawImage(src, area.x + (area.w - dw) / 2, area.y + (area.h - dh) / 2, dw, dh)
  ctx.restore()
}

/**
 * Draw the effect for the eliminated spots. `instant` (exports): the settled look, so only a looping
 * effect shows, at the export's frame (`frames`).
 */
export function drawElimFx(ctx: CanvasRenderingContext2D, doc: Doc, assets: Record<string, Asset>, spots: FxSpot[], instant: boolean, frames?: Record<string, CanvasImageSource>) {
  const fx = doc.elimFx
  const a = fx && assets[fx.assetId]
  if (!fx || !a || fx.opacity <= 0) return
  const on = spots.filter(s => s.on)
  const cue = cueRun(fx, a, instant)
  // nothing eliminated any more (and no Play now): its sound stops with it
  if (!on.length && cue == null) { if (!instant) { stopSound(); if (!fx.loop) rest(doc, a) } return }
  const screen: Rect = { x: 0, y: 0, w: doc.width, h: doc.height }

  if (instant) {
    if (!fx.loop || !on.length) return
    const src = keyedFrame(fx, frames?.[a.id] ?? assetFrame(a))
    if (fx.place === 'screen') place(ctx, fx, src, screen, false)
    else for (const s of on) place(ctx, fx, src, s.box, s.clip ?? true)
    return
  }

  const now = performance.now(), dur = durationOf(a) * 1000
  const starts = on.map(s => Math.max(s.at, previewAt))
  const latestCard = starts.length ? Math.max(...starts) : -Infinity
  const latest = Math.max(latestCard, cue ?? -Infinity)
  // a newly eliminated card: the video starts over
  if (Number.isFinite(latest) && latest > (restarted.get(a.id) ?? -Infinity)) {
    restarted.set(a.id, latest)
    const v = a.media?.kind === 'video' ? a.media.video : null
    if (v) { v.currentTime = 0; void v.play().catch(() => {}); runs.set(a.id, { mark: latest, max: 0, done: false }) }
    playSound(fx, a)
  }
  // a video playing once: follow the element (seeking, played through, wrapped round to the start)
  const v = !fx.loop && a.media?.kind === 'video' ? a.media.video : null
  const run = v ? runs.get(a.id) : undefined
  if (v && run && !run.done) {
    const t = v.currentTime
    if (v.ended || (!v.seeking && t + 0.25 < run.max)) run.done = true
    else if (!v.seeking) run.max = Math.max(run.max, t)
    // (kept playing through the restart's seek, when nothing draws it yet)
    if (!run.done) { busyUntil = Math.max(busyUntil, now + 300); touchVideo(v) }
    else rest(doc, a)
  }
  // the volume follows the slider while it plays
  const snd = sounds.get(a.id)
  if (snd && !snd.paused) { if (!fx.sound || muted) snd.pause(); else if (snd.volume !== fx.volume) snd.volume = fx.volume }
  if (fx.loop) loopSeen = now
  else if (!v && Number.isFinite(latest)) busyUntil = Math.max(busyUntil, latest + dur)
  if (cue != null && !v) busyUntil = Math.max(busyUntil, cue + dur)
  // a video shows on the cards its run started for, until it has played through (not while seeking)
  const showing = (st: number) => fx.loop || (v ? !!run && !run.done && !v.seeking && st >= run.mark - 50 : now - st < dur)
  // a GIF plays from its own start; a video shows its (restarted) element
  const frameAt = (st: number) => (a.media?.kind === 'anim' && Number.isFinite(st) ? assetFrame(a, (now - st) / 1000) : assetFrame(a))

  // Play now: once, in its own area (a looping effect plays one round)
  if (cue != null && (v ? showing(cue) : now - cue < dur)) {
    const r = fx.cueArea
    const area = r ? { x: r.x * doc.width, y: r.y * doc.height, w: r.w * doc.width, h: r.h * doc.height } : screen
    place(ctx, fx, keyedFrame(fx, frameAt(cue)), area, !!r)
  }
  if (!on.length) return
  if (fx.place === 'screen') {
    if (showing(latestCard) && !(cue != null && latestCard <= cue && !fx.loop)) place(ctx, fx, keyedFrame(fx, frameAt(latestCard)), screen, false)
    return
  }
  on.forEach((s, i) => { if (showing(starts[i])) place(ctx, fx, keyedFrame(fx, frameAt(starts[i])), s.box, s.clip ?? true) })
}
