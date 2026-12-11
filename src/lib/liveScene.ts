import { create } from 'zustand'
import { useStore } from '../store'
import { sniffType } from './background'
import { slug } from './files'
import { layerAssetId } from './layers'
import { userId } from './live'
import type { Scene, SceneFile } from './scene'
import { RENDERS_BUCKET, liveChannel, supabase } from './supabase'

/**
 * Live mode: while on, every change to the project is sent to Supabase as a small JSON scene
 * (throttled), and the OBS page at /obs/<id> redraws it with the editor's renderer.
 * Background, images and fonts are uploaded only when they change, keyed by content hash.
 */

export interface LiveState {
  on: boolean
  status: 'off' | 'syncing' | 'live' | 'error'
  /** Browser Source URL for OBS */
  page: string | null
  error: string | null
}

export const useLive = create<LiveState>(() => ({ on: false, status: 'off', page: null, error: null }))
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

async function putFile(uid: string, key: object, data: Blob, name: string, type: string): Promise<string> {
  const known = uploaded.get(key)
  if (known) return known
  let bytes: ArrayBuffer
  try {
    bytes = await data.arrayBuffer()
  } catch {
    throw new Error(`"${name}" can no longer be read. Add the file again (Replace…) and live updates continue.`)
  }
  const ext = (name.split('.').pop() || type.split('/')[1] || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
  const path = `${uid}/blobs/${await sha256(bytes)}.${ext}`
  const bucket = supabase!.storage.from(RENDERS_BUCKET)
  // Already there from an earlier session? Then skip the upload (matters for big videos).
  const head = await fetch(bucket.getPublicUrl(path).data.publicUrl, { method: 'HEAD' }).catch(() => null)
  if (!head?.ok) {
    const { error } = await bucket.upload(path, data, { contentType: type, cacheControl: '31536000', upsert: false })
    if (error && !/exist|duplicate/i.test(error.message)) {
      throw new Error(/maximum allowed size|too large/i.test(error.message) ? `"${name}" is over the 50 MB upload limit.` : `Uploading "${name}" failed.`)
    }
  }
  uploaded.set(key, path)
  return path
}

/* ---------- publishing ---------- */

let lastSent = ''
/** set by replayLive(); the OBS page restarts its animations when this changes */
let replay: number | undefined
/** per group: set by replayGroupLive() */
let groupReplay: Record<string, number> = {}

async function publishScene() {
  const sb = supabase!
  const uid = await userId()
  const { doc, bg, assets, fonts } = useStore.getState()

  const sceneAssets: Record<string, SceneFile> = {}
  for (const l of doc.layers) {
    const a = assets[layerAssetId(l)]
    if (a && !sceneAssets[a.id]) sceneAssets[a.id] = { name: a.name, path: await putFile(uid, a.blob, a.blob, a.name, a.blob.type || sniffType(a.blob, a.name)) }
  }
  const families = new Set(doc.layers.map(l => (l.kind === 'text' ? l.font : l.kind === 'bracket' ? l.style.font : '')))
  const sceneFonts: Scene['fonts'] = []
  for (const f of fonts.filter(f => families.has(f.family))) {
    const type = FONT_TYPES[f.fileName.split('.').pop()?.toLowerCase() ?? ''] ?? 'font/ttf'
    sceneFonts.push({ family: f.family, name: f.fileName, path: await putFile(uid, f.data, new Blob([f.data], { type }), f.fileName, type) })
  }
  const scene: Scene = {
    v: 1,
    doc,
    bg: bg && { name: bg.name, path: await putFile(uid, bg.blob, bg.blob, bg.name, sniffType(bg.blob, bg.name)) },
    assets: sceneAssets,
    fonts: sceneFonts,
    replay,
    groupReplay: Object.fromEntries(Object.entries(groupReplay).filter(([g]) => doc.groups[g])),
  }

  const name = slug(doc.name, 'overlay')
  // the scene holds the doc (incl. its name), so equal JSON means the same link and content
  const json = JSON.stringify(scene)
  if (json === lastSent && useLive.getState().page) return

  const row = await sb.from('live_links')
    .upsert({ owner: uid, name, scene, scene_at: new Date().toISOString() }, { onConflict: 'owner,name' })
    .select('id').single()
  if (row.error) throw new Error('Saving the live scene failed.')
  const id = row.data.id as string
  void sb.channel(liveChannel(id)).httpSend('update', {}).catch(() => {})
  lastSent = json
  useLive.setState({ page: `${location.origin}/obs/${id}` })
}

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

export function setLive(on: boolean) {
  try { localStorage.setItem(PREF_KEY, on ? '1' : '0') } catch { /* private mode */ }
  unsubscribe?.()
  unsubscribe = undefined
  clearTimeout(timer)
  timer = undefined
  if (!on || !supabase) return void useLive.setState({ on: false, status: 'off', error: null })
  useLive.setState({ on: true, status: 'syncing', error: null })
  unsubscribe = useStore.subscribe((s, p) => {
    if (s.doc !== p.doc || s.bg !== p.bg || s.assets !== p.assets || s.fonts !== p.fonts) schedule()
  })
  lastSent = ''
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
  groupReplay = { ...groupReplay, [group]: Date.now() }
  schedule()
}

/** Turn live mode back on after a reload if it was on before. */
export function resumeLive() {
  let was = false
  try { was = localStorage.getItem(PREF_KEY) === '1' } catch { /* private mode */ }
  if (was && supabase) setLive(true)
}
