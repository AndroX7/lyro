import { RENDERS_BUCKET, liveChannel, supabase } from './supabase'

/**
 * Live links: publish a rendered file to a fixed URL that OBS can load.
 * With Supabase configured, files go to Supabase Storage and the player lives at /obs/<id>.
 * Without it, they go to the local Vite server (see live.ts at the app root).
 */

export interface LiveLink {
  /** raw file, for an OBS Media Source (Local file off) */
  file: string
  /** transparent auto-updating player page, for an OBS Browser Source */
  page: string
  /** direct URL of this particular render (Supabase only; changes on every render) */
  render?: string
}

export function publishLive(blob: Blob, fileName: string): Promise<LiveLink> {
  return supabase ? publishSupabase(blob, fileName) : publishLocal(blob, fileName)
}

async function publishLocal(blob: Blob, fileName: string): Promise<LiveLink> {
  let res: Response
  try {
    res = await fetch(`/live/${fileName}`, { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type } })
  } catch {
    throw new Error('Could not reach the Lyro server.')
  }
  if (!res.ok) throw new Error(res.status === 404 || res.status === 405 ? 'Live links need the Lyro server (npm run dev).' : 'Publishing the live link failed.')
  const { file, page } = await res.json() as LiveLink
  return { file: location.origin + file, page: location.origin + page }
}

/** Anonymous Supabase user for this browser; it owns the links published from here. */
export async function userId(): Promise<string> {
  const sb = supabase!
  const { data } = await sb.auth.getSession()
  if (data.session) return data.session.user.id
  const { data: signed, error } = await sb.auth.signInAnonymously()
  if (error || !signed.user) throw new Error('Could not sign in to the live-link service.')
  return signed.user.id
}

async function publishSupabase(blob: Blob, fileName: string): Promise<LiveLink> {
  const sb = supabase!
  const uid = await userId()
  const dot = fileName.lastIndexOf('.')
  const name = fileName.slice(0, dot), ext = fileName.slice(dot + 1)
  const folder = `${uid}/${name}`
  // A new file per render: overwriting would leave the old version in the CDN cache.
  const path = `${folder}/${Date.now()}.${ext}`

  const up = await sb.storage.from(RENDERS_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false })
  if (up.error) {
    const tooBig = /maximum allowed size|too large|413/i.test(up.error.message)
    throw new Error(tooBig ? 'The file is over the 50 MB upload limit. Try half size or a lower frame rate.' : 'Uploading the render failed.')
  }

  const render = sb.storage.from(RENDERS_BUCKET).getPublicUrl(path).data.publicUrl
  const row = await sb.from('live_links')
    .upsert({ owner: uid, name, file_path: path, file_url: render, updated_at: new Date().toISOString() }, { onConflict: 'owner,name' })
    .select('id, page_url, media_url').single()
  if (row.error) {
    await sb.storage.from(RENDERS_BUCKET).remove([path])
    throw new Error('Saving the live link failed.')
  }
  const id = row.data.id as string
  const link: LiveLink = { file: `${location.origin}/obs/${id}/media`, page: `${location.origin}/obs/${id}`, render }
  // The id only exists after the first insert, so the fixed links are stored in a second step
  // (first render of a project, or when the app moves to another domain).
  if (row.data.page_url !== link.page || row.data.media_url !== link.file) {
    await sb.from('live_links').update({ page_url: link.page, media_url: link.file }).eq('id', id)
  }

  // Tell open OBS players to reload now, and drop older renders (keep the previous one so a
  // player that is mid-load does not break). Both are best-effort.
  void sb.channel(liveChannel(id)).httpSend('update', {}).catch(() => {})
  void pruneOld(folder, path)

  return link
}

async function pruneOld(folder: string, keep: string) {
  const bucket = supabase!.storage.from(RENDERS_BUCKET)
  const { data } = await bucket.list(folder, { limit: 100, sortBy: { column: 'name', order: 'desc' } })
  if (!data) return
  const old = data.map(f => `${folder}/${f.name}`).filter(p => p !== keep).slice(1)
  if (old.length) await bucket.remove(old)
}
