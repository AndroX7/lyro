/**
 * The live player behind /obs/<id> (and the program monitor on /control). Shows whichever the editor
 * published last:
 *  - a live scene (v1 single overlay, or v2 deck of slides): drawn here with the editor's renderer.
 *    Every slide and transition file is loaded up front, so a take switches without waiting; the
 *    slide on air comes from the link's take, with its transition (fade, wipes, GPU effects,
 *    stingers with sound, or a transition slide designed in Lyro).
 *  - a rendered file: shown as an image / looping video
 * New versions and takes arrive through Realtime (a private channel the database broadcasts takes on,
 * plus the public "update" ping), with a poll as a safety net.
 */
import type { RealtimeChannel } from '@supabase/supabase-js'
import { ensureFxAssets } from './gl3d'
import { createFrameReader, disposeBackground, loadBackground, type Background, type FrameReader } from './background'
import { loadAsset, movingAssets } from './media'
import { hasEndlessLoops, hasSmoothMotion } from './loops'
import { carouselsMoving } from './carousel'
import { marksAnimating } from './marks'
import { adsAnimating } from './ads'
import { onPopWake, popAnimating } from './itemsPop'
import { setElimFxMuted } from './elimFx'
import { setFireworksMuted } from './fireworksSound'
import { ensureFonts, registerCustomFont } from './fonts'
import { drawScene } from './render'
import { animatingAt, groupAnimatingAt } from './anim'
import { applyKey } from './chroma'
import { drawTransition } from './transitionFx'
import { onChat, syncChatFeeds } from './chatFeed'
import { chatAnimating } from './chatDraw'
import { bracketsAnimating } from './bracketAnim'
import { tablesAnimating } from './tableDraw'
import { presetLength, resolveTransition } from './transitions'
import { airSlides, asDeck, findSlide, type AnyScene, type DeckScene, type SlideScene, type Take } from './scene'
import { RENDERS_BUCKET, deckChannel, liveChannel, supabase } from './supabase'
import type { Asset, TransitionPreset } from '../types'

interface Row { file_path: string | null; updated_at: string; scene: AnyScene | null; scene_at: string | null; take?: Take | null }

export interface PlayerState {
  deck: DeckScene | null
  take: Take | null
  /** slide on air (after the take's transition started) */
  onAir: string | null
  /** a transition is playing */
  transitioning: boolean
}

export interface PlayerOptions {
  id: string
  /** puts the output element (canvas, or img / video in file mode) on the page */
  mount: (el: HTMLElement) => void
  /** show this slide only, ignoring takes (id, number or name) */
  pinned?: string | null
  /** start with transition sounds muted (the control page's monitor) */
  muted?: boolean
  onState?: (s: PlayerState) => void
}

interface SlideRt {
  id: string
  scene: SlideScene
  bgPath: string | null
  bg: Background | null
  reader: FrameReader | null
  assets: Record<string, Asset>
  canvas: HTMLCanvasElement
  /** animations count from here (performance.now()); set when the slide goes on air */
  animStart: number
  groupStart: Map<string, number>
  lastGroupReplay: Record<string, number>
}

interface TFileRt { type: string; el: HTMLVideoElement | HTMLImageElement | HTMLAudioElement }

interface Running {
  from: SlideRt | null
  to: SlideRt
  preset: TransitionPreset
  start: number
  length: number
  stinger: HTMLVideoElement | null
  overlay: SlideRt | null
  luma: HTMLImageElement | null
  sounds: HTMLMediaElement[]
}

export function createPlayer(opts: PlayerOptions) {
  const sb = supabase!
  const { id } = opts
  const publicUrl = (path: string) => sb.storage.from(RENDERS_BUCKET).getPublicUrl(path).data.publicUrl
  const fetchBlob = async (path: string) => {
    const r = await fetch(publicUrl(path))
    if (!r.ok) throw new Error(`Could not load ${path}`)
    return r.blob()
  }

  let muted = !!opts.muted
  setElimFxMuted(muted)
  setFireworksMuted(muted)
  let destroyed = false
  const assetCache = new Map<string, Asset>()
  const fontPaths = new Map<string, string>()
  const fileCache = new Map<string, TFileRt>()
  const slides = new Map<string, SlideRt>()
  let deck: DeckScene | null = null
  let take: Take | null = null
  let lastSeq = -1
  let onAir: SlideRt | null = null
  let running: Running | null = null
  let lastReplay: number | undefined
  let shownOnce = false
  let out: HTMLCanvasElement | null = null
  let raf = 0
  let looping = false
  /** bumped on every (re)start, so a frame still awaiting a decode never revives an old loop */
  let loopToken = 0

  const emit = () => opts.onState?.({ deck, take, onAir: onAir?.id ?? null, transitioning: !!running })

  /* ---------- loading ---------- */

  const skipped = (name: string, e: unknown): null => {
    console.warn(`[lyro] "${name}" could not be loaded here and is left out`, e)
    return null
  }

  async function loadSlide(sc: SlideScene, rt: SlideRt | undefined): Promise<SlideRt> {
    const bgPath = sc.bg?.path ?? null
    let { bg, reader } = rt ?? { bg: null, reader: null }
    if (!rt || rt.bgPath !== bgPath) {
      // a file this OBS can't play (a codec without a decoder here, …) is left out, never the whole slide
      const next = sc.bg ? await loadBackground(await fetchBlob(sc.bg.path), sc.bg.name).catch(e => skipped(sc.bg!.name, e)) : null
      reader?.dispose()
      if (bg) disposeBackground(bg)
      bg = next
      reader = bg ? createFrameReader(bg, { shareVideo: true }) : null
      if (bg?.kind === 'video') bg.video.pause()
    }
    const assets: Record<string, Asset> = {}
    for (const [assetId, f] of Object.entries(sc.assets)) {
      let a: Asset | null | undefined = assetCache.get(f.path)
      if (!a) {
        a = await fetchBlob(f.path).then(b => loadAsset(b, f.name, assetId)).catch(e => skipped(f.name, e))
        if (!a) continue
        assetCache.set(f.path, a)
      }
      assets[assetId] = a
    }
    for (const f of sc.fonts) {
      if (fontPaths.get(f.family) === f.path) continue
      const ok = await fetchBlob(f.path).then(async b => { await registerCustomFont({ family: f.family, fileName: f.name, data: await b.arrayBuffer() }); return true }).catch(e => skipped(f.name, e))
      if (ok) fontPaths.set(f.family, f.path)
    }
    await ensureFonts(sc.doc.layers)
    const canvas = rt?.canvas ?? document.createElement('canvas')
    return {
      id: sc.id, scene: sc, bgPath, bg, reader, assets, canvas,
      animStart: rt?.animStart ?? performance.now(), groupStart: rt?.groupStart ?? new Map(), lastGroupReplay: rt?.lastGroupReplay ?? sc.groupReplay ?? {},
    }
  }

  async function loadFile(path: string, type: string): Promise<TFileRt> {
    const hit = fileCache.get(path)
    if (hit) return hit
    const url = URL.createObjectURL(await fetchBlob(path))
    let el: TFileRt['el']
    if (type.startsWith('image/')) {
      const img = new Image()
      img.src = url
      await img.decode().catch(() => {})
      el = img
    } else {
      const m = document.createElement(type.startsWith('audio/') ? 'audio' : 'video') as HTMLVideoElement | HTMLAudioElement
      m.preload = 'auto'
      m.muted = muted
      if (m instanceof HTMLVideoElement) m.playsInline = true
      m.src = url
      await new Promise<void>(res => { m.onloadeddata = () => res(); m.onerror = () => res(); setTimeout(res, 8000) })
      el = m
    }
    const rt = { type, el }
    fileCache.set(path, rt)
    return rt
  }

  async function showDeck(next: DeckScene) {
    // slides keep their runtime (and their animation clocks) across scene updates
    const loaded = new Map<string, SlideRt>()
    for (const sc of next.slides) loaded.set(sc.id, await loadSlide(sc, slides.get(sc.id)))
    for (const f of Object.values(next.files)) await loadFile(f.path, f.type).catch(() => null)
    await ensureFxAssets()
    if (destroyed) return
    for (const [sid, rt] of slides) if (!loaded.has(sid)) { rt.reader?.dispose(); if (rt.bg) disposeBackground(rt.bg) }
    slides.clear()
    for (const [sid, rt] of loaded) slides.set(sid, rt)
    deck = next
    // live comments: one Social Stream Ninja connection per session used on any slide
    syncChatFeeds(next.slides.flatMap(x => x.doc.layers).flatMap(l => (l.kind === 'chat' && l.session ? [l.session] : [])))

    if (!out) {
      out = document.createElement('canvas')
      opts.mount(out)
    }
    const now = performance.now()
    // per-group replay buttons (the first scene only records the stamps)
    for (const rt of slides.values()) {
      const stamps = rt.scene.groupReplay ?? {}
      if (shownOnce) for (const [g, at] of Object.entries(stamps)) if (rt.lastGroupReplay[g] !== at) rt.groupStart.set(g, now)
      rt.lastGroupReplay = stamps
    }
    // the slide on air: pinned, else the take, else the one already showing, else the first
    const pinned = opts.pinned ? findSlide(next, opts.pinned) : undefined
    const want = pinned ?? (take && slides.get(take.slide)?.scene.role === 'slide' ? slides.get(take.slide) : undefined)
    const keep = onAir && slides.has(onAir.id) ? slides.get(onAir.id)! : null
    const target = (pinned ? slides.get(pinned.id) : want ? slides.get(want.id) : null) ?? keep ?? slides.get(airSlides(next)[0]?.id ?? '') ?? null
    if (running && (!slides.has(running.to.id))) stopRunning()
    if (target && target !== onAir && !running) {
      onAir = target
      // first show (OBS loads the source): animations play from now
      target.animStart = now
      target.groupStart.clear()
    } else if (onAir) onAir = slides.get(onAir.id) ?? target
    // "Replay animations" restarts the slide on air
    if (shownOnce && next.replay !== lastReplay && onAir) { onAir.animStart = now; onAir.groupStart.clear() }
    lastReplay = next.replay
    shownOnce = true
    if (take) lastSeq = Math.max(lastSeq, take.seq)
    syncPlayback()
    emit()
    kick()
  }

  /* ---------- takes ---------- */

  function fadeOut(m: HTMLMediaElement) {
    const v0 = m.volume
    let i = 0
    const t = setInterval(() => {
      i++
      m.volume = Math.max(0, v0 * (1 - i / 6))
      if (i >= 6) { clearInterval(t); m.pause() }
    }, 25)
  }

  function stopRunning() {
    if (!running) return
    for (const m of running.sounds) fadeOut(m)
    if (running.stinger && !running.sounds.includes(running.stinger)) running.stinger.pause()
    running = null
  }

  function applyTake(t: Take | null) {
    if (!t || t.seq <= lastSeq) return
    take = t
    if (!deck || opts.pinned) { lastSeq = t.seq; emit(); return }
    const target = slides.get(t.slide)
    // a slide this player doesn't know yet: the scene changed, fetch it (showDeck then follows the take)
    if (!target) { void refresh(true); return }
    lastSeq = t.seq
    if (target.scene.role !== 'slide') return
    const now = performance.now()
    // a take while a transition runs cuts it short and starts from where it was heading
    const from = running ? running.to : onAir
    stopRunning()
    if (from === target) { onAir = target; syncPlayback(); emit(); kick(); return }
    // the new slide's "on start", else the left slide's "on end", else the default
    const preset = resolveTransition(deck.transitions, t.transition, target.scene.transIn, deck.defaultTransition, from?.scene.transOut)
    const file = preset.file ? deck.files[preset.file] : undefined
    const media = file ? fileCache.get(file.path)?.el : undefined
    const stinger = preset.kind === 'stinger' && media instanceof HTMLVideoElement ? media : null
    const luma = preset.kind === 'luma' && media instanceof HTMLImageElement ? media : null
    const overlay = preset.kind === 'scene' && preset.slide ? slides.get(preset.slide) ?? null : null
    const length = !from ? 0 : presetLength(preset, stinger && Number.isFinite(stinger.duration) ? stinger.duration : undefined)
    const sounds: HTMLMediaElement[] = []
    const play = (m: HTMLMediaElement, volume: number) => {
      m.pause()
      m.currentTime = 0
      m.volume = Math.min(1, Math.max(0, volume))
      m.muted = muted
      // OBS allows sound without a click; a normal browser tab may only allow it muted
      void m.play().catch(() => { m.muted = true; void m.play().catch(() => {}) })
      sounds.push(m)
    }
    if (length > 0) {
      if (stinger) play(stinger, preset.volume)
      const sound = preset.sound ? deck.files[preset.sound] : undefined
      const sEl = sound ? fileCache.get(sound.path)?.el : undefined
      if (sEl instanceof HTMLMediaElement && sEl !== stinger) play(sEl, preset.soundVolume)
      if (overlay) { overlay.animStart = now; overlay.groupStart.clear() }
    }
    // the new slide's entrances start when it shows: at the switch point of a stinger / designed transition
    const delay = length > 0 && (preset.kind === 'stinger' || preset.kind === 'scene') ? preset.point : 0
    target.animStart = now + delay * 1000
    target.groupStart.clear()
    onAir = target
    running = length > 0 && preset.kind !== 'cut' ? { from, to: target, preset, start: now, length, stinger, overlay, luma, sounds } : null
    syncPlayback()
    emit()
    kick()
  }

  /** play the background videos of the slides on screen, pause the rest */
  function syncPlayback() {
    const shown = new Set([onAir, running?.from, running?.to, running?.overlay].filter(Boolean) as SlideRt[])
    for (const rt of slides.values()) {
      if (rt.bg?.kind !== 'video') continue
      if (shown.has(rt)) void rt.bg.video.play().catch(() => {})
      else rt.bg.video.pause()
    }
  }

  /* ---------- drawing ---------- */

  /** draw a slide at time `now`; returns whether it keeps moving (and whether only 30 fps effects move) */
  async function renderSlide(rt: SlideRt, ctx: CanvasRenderingContext2D, now: number): Promise<{ busy: boolean; fxOnly: boolean } | null> {
    const { bg, reader } = rt
    const doc = rt.scene.doc
    // video plays natively; animated GIF/WebP frames are picked by wall-clock time
    const src = !bg || !reader ? null : bg.kind === 'video' ? bg.video : await reader.get(now / 1000)
    const t = (now - rt.animStart) / 1000
    const groupT: Record<string, number> = {}
    for (const [g, at] of rt.groupStart) groupT[g] = (now - at) / 1000
    drawScene(ctx, doc, src, rt.assets, { t, groupT })
    const groupMoving = Object.entries(groupT).some(([g, gt]) => groupAnimatingAt(doc, g, gt))
    const busy = (bg && bg.kind !== 'image') || groupMoving || t < 0 || chatAnimating(doc, now) || bracketsAnimating() || tablesAnimating() || hasSmoothMotion(doc) || carouselsMoving(doc, performance.now() / 1000) || animatingAt(doc, t) || movingAssets(doc, rt.assets).length > 0 || marksAnimating() || adsAnimating() || popAnimating()
    return { busy: !!busy, fxOnly: !busy && hasEndlessLoops(doc) }
  }

  const sizeTo = (c: HTMLCanvasElement, w: number, h: number) => {
    if (c.width !== w) c.width = w
    if (c.height !== h) c.height = h
  }

  let lastDraw = 0
  let fxOnly = false
  async function frame(tk: number, stamp?: number) {
    if (tk !== loopToken) return
    const next = () => { raf = requestAnimationFrame(s => void frame(tk, s)) }
    const stop = () => { if (tk === loopToken) looping = false }
    if (!out || !onAir || destroyed) return stop()
    // looping text effects / snow alone are drawn at 30 fps (they are designed for it), saving OBS half the work
    if (fxOnly && !running && stamp != null && stamp - lastDraw < 1000 / 30 - 2) return next()
    lastDraw = stamp ?? performance.now()
    const now = performance.now()
    if (running && (now - running.start) / 1000 >= running.length) {
      const done = running
      running = null
      if (done.stinger) done.stinger.pause()
      syncPlayback()
      emit()
    }
    const ctx = out.getContext('2d')!
    const doc = onAir.scene.doc
    let busy = false
    fxOnly = false
    if (!running) {
      sizeTo(out, doc.width, doc.height)
      const r = await renderSlide(onAir, ctx, now)
      if (tk !== loopToken) return
      busy = !!r?.busy
      fxOnly = !!r?.fxOnly
    } else {
      const run = running
      const W = run.to.scene.doc.width, H = run.to.scene.doc.height
      sizeTo(out, W, H)
      for (const rt of [run.from, run.to]) if (rt) {
        sizeTo(rt.canvas, rt.scene.doc.width, rt.scene.doc.height)
        await renderSlide(rt, rt.canvas.getContext('2d')!, now)
      }
      if (tk !== loopToken) return
      if (running !== run) return next()
      const time = (now - run.start) / 1000
      drawTransition(ctx, { W, H, from: run.from?.canvas ?? null, to: run.to.canvas, time, length: run.length, preset: run.preset, luma: run.luma })
      // stinger / designed transition on top
      if (run.stinger && run.stinger.readyState >= 2) {
        ctx.drawImage(run.preset.key ? applyKey(run.stinger, run.preset.key, W, H) : run.stinger, 0, 0, W, H)
      } else if (run.overlay) {
        const o = run.overlay
        sizeTo(o.canvas, o.scene.doc.width, o.scene.doc.height)
        await renderSlide(o, o.canvas.getContext('2d')!, now)
        ctx.drawImage(o.canvas, 0, 0, W, H)
      }
      busy = true
    }
    if ((busy || fxOnly) && !destroyed) next()
    else stop()
  }

  function kick() {
    if (looping || destroyed) return
    looping = true
    cancelAnimationFrame(raf)
    void frame(++loopToken)
  }

  /* ---------- file mode ---------- */

  function showFile(path: string) {
    stopRunning()
    deck = null
    onAir = null
    out = null
    loopToken++
    cancelAnimationFrame(raf)
    looping = false
    for (const rt of slides.values()) { rt.reader?.dispose(); if (rt.bg) disposeBackground(rt.bg) }
    slides.clear()
    const url = publicUrl(path)
    const el = /\.mp4$/.test(path)
      ? Object.assign(document.createElement('video'), { autoplay: true, loop: true, muted: true, playsInline: true })
      : document.createElement('img')
    el.src = url
    opts.mount(el)
    emit()
  }

  /* ---------- sync ---------- */

  let shown: string | null = null
  let busyRefresh = false
  let again = false

  async function refresh(force = false) {
    if (destroyed) return
    if (busyRefresh) { again = true; return }
    busyRefresh = true
    try {
      const { data } = await sb.rpc('live_link', { p_id: id })
      const row = (data as Row[] | null)?.[0]
      if (!row) return
      const useScene = !!row.scene && (!row.file_path || new Date(row.scene_at ?? 0) >= new Date(row.updated_at))
      const key = useScene ? `scene:${row.scene_at}` : `file:${row.file_path}`
      if (useScene) {
        const t = row.take ?? null
        if (key !== shown || force) {
          // the take goes in first, so the slide it names shows right away (without a transition)
          if (!shownOnce && t) { take = t }
          await showDeck(asDeck(row.scene!))
          shown = key
        }
        if (t) applyTake(t)
      } else if (row.file_path && key !== shown) {
        showFile(row.file_path)
        shown = key
      }
    } catch (e) {
      // keep showing the previous version; the next ping or poll retries
      console.warn('[lyro] live update failed', e)
    } finally {
      busyRefresh = false
      if (again) { again = false; void refresh() }
    }
  }

  // a new comment redraws the slide on air
  const offChat = onChat(() => kick())
  // a Player's Item's stay is up: it starts leaving
  const offPop = onPopWake(() => kick())
  let privateOk = false
  const channels: RealtimeChannel[] = [
    sb.channel(liveChannel(id))
      .on('broadcast', { event: 'update' }, () => void refresh())
      // also catches anything published while the connection was down
      .subscribe(status => { if (status === 'SUBSCRIBED') void refresh() }),
    sb.channel(deckChannel(id), { config: { private: true } })
      .on('broadcast', { event: 'take' }, ({ payload }) => applyTake((payload as { take?: Take })?.take ?? null))
      .subscribe(status => { privateOk = status === 'SUBSCRIBED' }),
  ]
  // safety net in case realtime is blocked: quick while takes can't arrive on their own channel
  let ticks = 0
  const poll = setInterval(() => { ticks++; if (!privateOk || ticks % 5 === 0) void refresh() }, 3_000)

  return {
    /** draw a still of a loaded slide (finished state) into `canvas`, scaled to its width */
    async drawThumb(slideId: string, canvas: HTMLCanvasElement) {
      const rt = slides.get(slideId)
      if (!rt) return false
      const doc = rt.scene.doc
      const k = canvas.width / doc.width
      canvas.height = Math.max(1, Math.round(doc.height * k))
      const src = !rt.bg ? null : rt.bg.kind === 'image' ? rt.bg.img : rt.bg.kind === 'video' ? (rt.bg.video.readyState >= 2 ? rt.bg.video : null) : await rt.reader?.get(0).catch(() => null) ?? null
      const ctx = canvas.getContext('2d')
      if (!ctx) return false
      ctx.setTransform(k, 0, 0, k, 0, 0)
      drawScene(ctx, doc, src, rt.assets, { instantMarks: true })
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return true
    },
    setMuted(m: boolean) {
      muted = m
      setElimFxMuted(m)
      setFireworksMuted(m)
      for (const f of fileCache.values()) if (f.el instanceof HTMLMediaElement) f.el.muted = m
    },
    destroy() {
      destroyed = true
      offChat(); offPop()
      syncChatFeeds([])
      clearInterval(poll)
      cancelAnimationFrame(raf)
      stopRunning()
      for (const c of channels) void sb.removeChannel(c)
      for (const rt of slides.values()) { rt.reader?.dispose(); if (rt.bg) disposeBackground(rt.bg) }
      for (const f of fileCache.values()) { if (f.el instanceof HTMLMediaElement) f.el.pause(); URL.revokeObjectURL(f.el.src) }
    },
  }
}
