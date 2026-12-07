/**
 * OBS Browser Source player for /obs/<id>: shows the newest render of a live link on a
 * transparent page and swaps in new renders as soon as the editor publishes them.
 */
import { RENDERS_BUCKET, liveChannel, supabase } from './lib/supabase'

const id = /^\/obs\/([\w-]+)/.exec(location.pathname)?.[1] ?? new URLSearchParams(location.search).get('id')
let shown: string | null = null

function show(url: string) {
  const el = /\.mp4$/.test(url)
    ? Object.assign(document.createElement('video'), { autoplay: true, loop: true, muted: true, playsInline: true })
    : document.createElement('img')
  el.id = 'm'
  el.src = url
  document.getElementById('m')!.replaceWith(el)
}

async function refresh() {
  if (!supabase || !id) return
  const { data } = await supabase.rpc('live_link', { p_id: id })
  const row = (data as { file_path: string }[] | null)?.[0]
  if (!row || row.file_path === shown) return
  shown = row.file_path
  show(supabase.storage.from(RENDERS_BUCKET).getPublicUrl(row.file_path).data.publicUrl)
}

if (supabase && id) {
  supabase.channel(liveChannel(id))
    .on('broadcast', { event: 'update' }, () => void refresh())
    // also catches anything published while the connection was down
    .subscribe(status => { if (status === 'SUBSCRIBED') void refresh() })
  // safety net in case realtime is blocked
  setInterval(() => void refresh(), 15_000)
}
