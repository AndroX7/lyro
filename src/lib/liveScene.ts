import { create } from 'zustand'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { currentSlides, outputName, outputOf, useStore } from '../store'
import { VIDEO_TYPES, sniffType } from './background'
import { PLAIN_IMAGE_TYPES, slug, toPng } from './files'
import { docAssetIds, layerFonts } from './layers'
import { userId } from './live'
import type { DeckScene, SceneFile, SlideScene, Take } from './scene'
import { RENDERS_BUCKET, deckChannel, liveChannel, supabase } from './supabase'
import { tfileType } from './transitions'
import { usedTFiles } from './projectFile'

/**
 * Live mode: while on, every change to the project (all its slides and transitions) is sent to
 * Supabase as a small JSON scene (throttled), and the OBS page at /obs/<id> redraws the slide on air
 * with the editor's renderer. Background, images, fonts and transition files are uploaded only when
 * they change, keyed by content hash. Which slide is on air is a separate "take" (take_slide()), so
 * operators can switch slides without touching the design.
 *
 * Slides on live links of their own (outputs) are published as scenes of their own, one link each, with
 * their own take, control page and operators. The designed transitions go with every link.
 */

/** A published live link. */
export interface LinkInfo {
  /** live link id */
  id: string
  /** Browser Source URL for OBS */
  page: string
}

export interface LiveState {
  on: boolean
  status: 'off' | 'syncing' | 'live' | 'error'
  /** per output ('' = the main link): its link, known after its first publish */
  links: Record<string, LinkInfo>
  error: string | null
  /** per output: the last take seen on its link (from this editor, an operator or a Stream Deck) */
  takes: Record<string, Take>
}

export const useLive = create<LiveState>(() => ({ on: false, status: 'off', links: {}, error: null, takes: {} }))
export const liveAvailable = !!supabase

const THROTTLE_MS = 400
const PREF_KEY = 'lyro.live'
const FONT_TYPES: Record<string, string> = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' }

/* ---------- content-addressed uploads ---------- */

/** source object (Blob or font ArrayBuffer) → uploaded path, so unchanged files are never re-hashed */
const uploaded = new WeakMap<object, string>()

async function sha256(data: ArrayBuffer) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(h, b => b.toString(16).padStart(2, '0')).join('')
}

async function readBytes(data: Blob, name: string) {
  try {
    return await data.arrayBuffer()
  } catch {
    throw new Error(`"${name}" can no longer be read. Add the file again (Replace…) and live updates continue.`)
  }
}

const extOf = (name: string, type: string) => (name.split('.').pop() || type.split('/')[1] || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Upload to `path` unless it is already there from an earlier session (matters for big videos). */
async function upload(path: string, data: Blob | (() => Promise<Blob>), name: string, type: string) {
  const bucket = supabase!.storage.from(RENDERS_BUCKET)
  const head = await fetch(bucket.getPublicUrl(path).data.publicUrl, { method: 'HEAD' }).catch(() => null)
  if (head?.ok) return
  const body = typeof data === 'function' ? await data() : data
  const { error } = await bucket.upload(path, body, { contentType: type, cacheControl: '31536000', upsert: false })
  if (error && !/exist|duplicate/i.test(error.message)) {
    throw new Error(/maximum allowed size|too large/i.test(error.message) ? `"${name}" is over the 50 MB upload limit.` : `Uploading "${name}" failed.`)
  }
}

async function putFile(uid: string, key: object, data: Blob, name: string, type: string): Promise<string> {
  const known = uploaded.get(key)
  if (known) return known
  const path = `${uid}/blobs/${await sha256(await readBytes(data, name))}.${extOf(name, type)}`
  await upload(path, data, name, type)
  uploaded.set(key, path)
  return path
}

/** overlay / element videos as sent to OBS, by source blob */
const mediaFiles = new WeakMap<Blob, SceneFile>()

/**
 * Overlay and element files. HEVC (H.265) videos play in the editor on machines with a hardware
 * decoder (Macs), but OBS's Browser Source on most PCs can't decode them at all: they go up as
 * H.264 MP4 (VP9 WebM when transparent) instead, converted here once. The copy's path is derived
 * from the original's hash, so later sessions find it and skip the conversion.
 */
async function putMedia(uid: string, blob: Blob, name: string, type: string): Promise<SceneFile> {
  const known = mediaFiles.get(blob)
  if (known) return known
  let file: SceneFile | null = null
  // pictures in a format the storage refuses (SVG, AVIF, BMP… from projects made before logos were converted): as PNG
  if (type.startsWith('image/') && !PLAIN_IMAGE_TYPES.includes(type)) {
    const sha = await sha256(await readBytes(blob, name))
    const png = name.replace(/\.[^.]*$/, '') + '.png'
    const path = `${uid}/blobs/${sha}.obs.png`
    await upload(path, async () => (await toPng(blob, type, name, 1024)).blob, png, 'image/png')
    file = { name: png, path }
    mediaFiles.set(blob, file)
    return file
  }
  // video tools load only when a project has a video
  const meta = VIDEO_TYPES.includes(type) ? await (await import('./stinger')).stingerMeta(blob) : null
  if (meta?.codec === 'hevc' && meta.decodable) {
    const sha = await sha256(await readBytes(blob, name))
    const outType = meta.alpha ? 'video/webm' : 'video/mp4'
    const outName = name.replace(/\.[^.]*$/, '') + (meta.alpha ? '.webm' : '.mp4')
    const path = `${uid}/blobs/${sha}.obs.${extOf(outName, outType)}`
    try {
      await upload(path, async () => {
        useStore.getState().showToast(`Converting "${name}" (HEVC) so every OBS can play it…`)
        const { probeMedia, reduceMedia } = await import('./reduce')
        const p = await probeMedia(blob, name)
        if (!p || p.kind !== 'video') throw new Error('unreadable')
        const out = await reduceMedia(blob, name, { ...p, alpha: meta.alpha }, { mode: 'resize', side: Math.max(p.width, p.height), strength: 'light' }, {}, meta.alpha ? 'stinger' : 'media')
        if (out.blob.type !== outType) throw new Error('unexpected format')
        return out.blob
      }, outName, outType)
      file = { name: outName, path }
    } catch (e) {
      // keep the original: it still plays wherever the hardware can decode it
      console.warn('[lyro] HEVC conversion failed', e)
    }
  }
  file ??= { name, path: await putFile(uid, blob, blob, name, type) }
  mediaFiles.set(blob, file)
  return file
}

/* ---------- publishing ---------- */

/** files left out of the live scene, told once each */
const toldSkipped = new Set<string>()
function skippedFile(name: string, e: unknown) {
  console.warn(`[lyro] "${name}" was left out of the live scene`, e)
  if (toldSkipped.has(name)) return
  toldSkipped.add(name)
  useStore.getState().showToast(`"${name}" could not be sent to OBS (${e instanceof Error ? e.message : 'upload failed'}); everything else is live.`)
}

/** per output: the scene last sent to its link */
const lastSent = new Map<string, string>()
/** set by replayLive(); the OBS page restarts the on-air slide's animations when this changes */
let replay: number | undefined
/** per slide, per group: set by replayGroupLive() */
let groupReplay: Record<string, Record<string, number>> = {}

async function publishScene() {
  const sb = supabase!
  const uid = await userId()
  const s = useStore.getState()
  const { assets, fonts, tfiles, outputs } = s

  const all: { output: string; role: SlideScene['role']; scene: SlideScene }[] = []
  for (const x of currentSlides(s)) {
    const { doc, bg } = x
    const sceneAssets: Record<string, SceneFile> = {}
    for (const a of docAssetIds(doc).map(id => assets[id])) {
      if (!a || sceneAssets[a.id]) continue
      // one file the storage refuses leaves just that picture out of OBS, not the whole update
      try {
        sceneAssets[a.id] = await putMedia(uid, a.blob, a.name, a.blob.type || sniffType(a.blob, a.name))
      } catch (e) {
        skippedFile(a.name, e)
      }
    }
    const families = new Set(doc.layers.flatMap(layerFonts))
    const sceneFonts: SlideScene['fonts'] = []
    for (const f of fonts.filter(f => families.has(f.family))) {
      const type = FONT_TYPES[f.fileName.split('.').pop()?.toLowerCase() ?? ''] ?? 'font/ttf'
      sceneFonts.push({ family: f.family, name: f.fileName, path: await putFile(uid, f.data, new Blob([f.data], { type }), f.fileName, type) })
    }
    const gr = Object.fromEntries(Object.entries(groupReplay[x.id] ?? {}).filter(([g]) => doc.groups[g]))
    all.push({
      output: outputOf(outputs, x), role: x.role,
      scene: {
        id: x.id, role: x.role, transIn: x.transIn, transOut: x.transOut, doc,
        bg: bg && await putMedia(uid, bg.blob, bg.name, sniffType(bg.blob, bg.name)),
        assets: sceneAssets, fonts: sceneFonts, ...(Object.keys(gr).length ? { groupReplay: gr } : {}),
      },
    })
  }
  const files: DeckScene['files'] = {}
  for (const id of usedTFiles(s.transitions)) {
    const f = tfiles[id]
    if (!f) continue
    const type = tfileType(f.blob, f.name)
    files[id] = { name: f.name, type, path: await putFile(uid, f.blob, f.blob, f.name, type) }
  }

  // one scene per link that has a slide: its slides, then the designed transitions (used by any link)
  const designed = all.filter(x => x.role === 'transition').map(x => x.scene)
  const used = ['', ...outputs.map(o => o.id)].filter(o => all.some(x => x.role === 'slide' && x.output === o))
  for (const output of used) {
    const slides = [...all.filter(x => x.role === 'slide' && x.output === output).map(x => x.scene), ...designed]
    const deckName = output ? `${s.deckName} · ${outputName(outputs, output)}` : s.deckName
    const scene: DeckScene = { v: 2, name: deckName, slides, transitions: s.transitions, defaultTransition: s.defaultTransition, files, replay }
    // the main link keeps the name it always had; the others add their output id (never made by slug())
    const name = slug(s.deckName, 'overlay') + (output ? `@${output}` : '')
    // the scene holds the project name, so equal JSON means the same link and content
    const json = JSON.stringify(scene)
    if (json === lastSent.get(output) && useLive.getState().links[output]) continue

    const row = await sb.from('live_links')
      .upsert({ owner: uid, name, scene, scene_at: new Date().toISOString() }, { onConflict: 'owner,name' })
      .select('id').single()
    if (row.error) throw new Error('Saving the live scene failed.')
    const id = row.data.id as string
    void sb.channel(liveChannel(id)).httpSend('update', {}).catch(() => {})
    lastSent.set(output, json)
    const known = useLive.getState().links[output]?.id === id
    useLive.setState(st => ({ links: { ...st.links, [output]: { id, page: `${location.origin}/obs/${id}` } } }))
    if (!known) await attachLink(output, id)
  }
  // links no longer holding a slide: not followed any more
  const gone = Object.keys(useLive.getState().links).filter(o => !used.includes(o))
  if (gone.length) {
    for (const o of gone) dropLink(o)
    useLive.setState(st => {
      const links = { ...st.links }, takes = { ...st.takes }
      for (const o of gone) { delete links[o]; delete takes[o] }
      return { links, takes }
    })
  }
}

/* ---------- takes (what is on air) ---------- */

/** per output: the channel its link's takes come in on */
const takeChannels = new Map<string, RealtimeChannel>()
/** per output: a take asked for before its link existed */
const pendingTakes = new Map<string, { slide: string; transition: string | null }>()

function dropLink(output: string) {
  const ch = takeChannels.get(output)
  if (ch) void supabase?.removeChannel(ch)
  takeChannels.delete(output)
  pendingTakes.delete(output)
  lastSent.delete(output)
}

function applyTake(output: string, t: Take | null) {
  const cur = useLive.getState().takes[output]
  if (!t || (cur && cur.seq > t.seq)) return
  useLive.setState(st => ({ takes: { ...st.takes, [output]: t } }))
  const s = useStore.getState()
  // (a slide moved to another link since: that link decides whether it is on air)
  const slide = s.slides.find(x => x.id === t.slide)
  if (slide && outputOf(s.outputs, slide) === output && !s.onAir.includes(t.slide)) s.setOnAir(t.slide)
}

/** A link became known (first publish, or after a rename): follow its takes, and put something on air. */
async function attachLink(output: string, id: string) {
  const sb = supabase!
  const prev = takeChannels.get(output)
  if (prev) void sb.removeChannel(prev)
  useLive.setState(st => { const takes = { ...st.takes }; delete takes[output]; return { takes } })
  takeChannels.set(output, sb.channel(deckChannel(id), { config: { private: true } })
    .on('broadcast', { event: 'take' }, ({ payload }) => applyTake(output, (payload as { take?: Take })?.take ?? null))
    .subscribe())
  const { data } = await sb.rpc('live_link', { p_id: id })
  const row = (data as { take: Take | null }[] | null)?.[0]
  if (row?.take) applyTake(output, row.take)
  const s = useStore.getState()
  // nothing on air yet: the slide chosen here (or the link's first one) goes on air without a transition
  const mine = currentSlides(s).filter(x => x.role === 'slide' && outputOf(s.outputs, x) === output)
  const first = mine.find(x => s.onAir.includes(x.id)) ?? mine[0]
  const want = pendingTakes.get(output) ?? (!row?.take && first ? { slide: first.id, transition: 'cut' } : null)
  pendingTakes.delete(output)
  if (want) await sendTake(output, id, want.slide, want.transition)
}

/** Send a take to the slide's live link. Before the link exists it is kept and sent after its first publish. */
export async function takeLive(slide: string, transition: string | null) {
  if (!supabase || !useLive.getState().on) return
  const s = useStore.getState()
  const x = s.slides.find(y => y.id === slide)
  if (!x) return
  const output = outputOf(s.outputs, x)
  const id = useLive.getState().links[output]?.id
  if (!id) { pendingTakes.set(output, { slide, transition }); return }
  // the scene must hold the slide before the server accepts it (a slide added a moment ago)
  if (timer || running || dirty) await flushNow()
  await sendTake(output, id, slide, transition)
}

async function sendTake(output: string, id: string, slide: string, transition: string | null) {
  if (!supabase) return
  const { data, error } = await supabase.rpc('take_slide', { p_id: id, p_slide: slide, p_transition: transition })
  if (error) {
    useStore.getState().showToast(/function .*does not exist|schema cache/i.test(error.message)
      ? 'Slides need the latest database update (supabase/migrations/0005_slides.sql).' : `Take failed: ${error.message}`)
    return
  }
  applyTake(output, data as Take)
  // fallback ping for players that can't join the private channel: they re-read the link
  void supabase.channel(liveChannel(id)).httpSend('update', {}).catch(() => {})
}

/* ---------- operators & Stream Deck ---------- */

export interface Operator { user_id: string; username: string }

const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase!.rpc(fn, args)
  if (error) throw new Error(/function .*does not exist|schema cache/i.test(error.message) ? 'Run supabase/migrations/0005_slides.sql first.' : error.message)
  return data as T
}

export const listOperators = (id: string) => rpc<Operator[]>('list_operators', { p_id: id })
export const addOperator = (id: string, username: string) => rpc<Operator[]>('add_operator', { p_id: id, p_username: username })
export const removeOperator = (id: string, user: string) => rpc<Operator[]>('remove_operator', { p_id: id, p_user: user })
/** the Stream Deck / HTTP key (null = off) */
export const getControlToken = (id: string) => rpc<string | null>('control_token', { p_id: id, p_action: 'get' })
export const rotateControlToken = (id: string) => rpc<string | null>('control_token', { p_id: id, p_action: 'rotate' })
export const clearControlToken = (id: string) => rpc<string | null>('control_token', { p_id: id, p_action: 'clear' })

/* ---------- throttled sync loop ---------- */

let timer: ReturnType<typeof setTimeout> | undefined
let running = false
let dirty = false
let unsubscribe: (() => void) | undefined

function schedule() {
  dirty = true
  if (!timer && !running) timer = setTimeout(flush, THROTTLE_MS)
}

async function flush() {
  timer = undefined
  if (!useLive.getState().on) return
  running = true
  dirty = false
  useLive.setState({ status: 'syncing' })
  try {
    await publishScene()
    if (useLive.getState().on) useLive.setState({ status: 'live', error: null })
  } catch (e) {
    if (useLive.getState().on) useLive.setState({ status: 'error', error: e instanceof Error ? e.message : 'Live update failed.' })
  } finally {
    running = false
    if (dirty && useLive.getState().on) schedule()
  }
}

/** Publish pending changes right away (before a take that needs them). */
async function flushNow() {
  for (let i = 0; i < 50 && running; i++) await new Promise(r => setTimeout(r, 100))
  if (timer || dirty) { clearTimeout(timer); await flush() }
}

export function setLive(on: boolean) {
  try { localStorage.setItem(PREF_KEY, on ? '1' : '0') } catch { /* private mode */ }
  unsubscribe?.()
  unsubscribe = undefined
  clearTimeout(timer)
  timer = undefined
  for (const o of [...takeChannels.keys()]) dropLink(o)
  pendingTakes.clear()
  lastSent.clear()
  if (!on || !supabase) return void useLive.setState({ on: false, status: 'off', links: {}, error: null, takes: {} })
  useLive.setState({ on: true, status: 'syncing', error: null })
  unsubscribe = useStore.subscribe((s, p) => {
    if (s.doc !== p.doc || s.bg !== p.bg || s.assets !== p.assets || s.fonts !== p.fonts || s.slides !== p.slides || s.outputs !== p.outputs || s.deckName !== p.deckName
      || s.transitions !== p.transitions || s.defaultTransition !== p.defaultTransition || s.tfiles !== p.tfiles) schedule()
  })
  schedule()
}

/** Make the OBS page play the layer animations again from the start. */
export function replayLive() {
  if (!useLive.getState().on) return
  replay = Date.now()
  schedule()
}

/** Make the OBS page play one group's / template's animations again, on its own. */
export function replayGroupLive(group: string) {
  if (!useLive.getState().on) return
  const slide = useStore.getState().slideId
  groupReplay = { ...groupReplay, [slide]: { ...groupReplay[slide], [group]: Date.now() } }
  schedule()
}

/** Turn live mode back on after a reload if it was on before. */
export function resumeLive() {
  let was = false
  try { was = localStorage.getItem(PREF_KEY) === '1' } catch { /* private mode */ }
  if (was && supabase) setLive(true)
}
