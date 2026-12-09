/**
 * GET /obs/<id>/media (rewritten to /api/obs-media?id=<id>): redirects to the newest render of a
 * live link, so an OBS Media Source can keep one URL. Also used by the dev server (live.ts).
 * Trigger deploy
 */
export async function GET(request: Request): Promise<Response> {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  const id = new URL(request.url).searchParams.get('id')
  if (!url || !key) return new Response('Supabase is not configured.', { status: 500 })
  if (!id || !/^[\w-]{1,64}$/.test(id)) return new Response('Not found.', { status: 404 })

  let rows: { file_path: string | null }[]
  try {
    const res = await fetch(`${url}/rest/v1/rpc/live_link`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_id: id }),
    })
    rows = res.ok ? await res.json() as typeof rows : []
  } catch {
    return new Response('Could not reach Supabase.', { status: 502 })
  }
  // a link that only has a live scene has no file to redirect to
  if (!rows[0]?.file_path) return new Response('Not found.', { status: 404 })
  const file = rows[0].file_path.split('/').map(encodeURIComponent).join('/')
  return new Response(null, { status: 302, headers: { Location: `${url}/storage/v1/object/public/renders/${file}`, 'Cache-Control': 'no-store' } })
}
