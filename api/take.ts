/**
 * GET/POST /api/take?id=<link>&key=<secret>&slide=<n|name|id|next|prev>[&transition=<preset id>]
 * Puts a slide on air without logging in, for a Stream Deck "Website" action, Bitfocus Companion, etc.
 * The key is the link's control token (editor → Live → Operators & control); the database checks it.
 * Also used by the dev server (live.ts).
 */
interface SlideRow { id: string; role?: string; doc?: { name?: string } }
interface LinkRow { scene: { v?: number; slides?: SlideRow[] } | null; take: { slide?: string } | null }

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } })

export async function GET(request: Request): Promise<Response> {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return json(500, { error: 'Supabase is not configured.' })
  const q = new URL(request.url).searchParams
  const id = q.get('id') ?? ''
  const token = q.get('key') ?? ''
  const ref = (q.get('slide') ?? '').trim()
  const transition = q.get('transition') || null
  if (!/^[\w-]{1,64}$/.test(id) || !token || !ref) return json(400, { error: 'Use ?id=…&key=…&slide=…' })

  const rpc = (fn: string, body: unknown) => fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  let row: LinkRow | undefined
  try {
    const r = await rpc('live_link', { p_id: id })
    row = r.ok ? ((await r.json()) as LinkRow[])[0] : undefined
  } catch {
    return json(502, { error: 'Could not reach Supabase.' })
  }
  const slides = (row?.scene?.v === 2 ? row.scene.slides ?? [] : []).filter(s => (s.role ?? 'slide') === 'slide')
  if (!slides.length) return json(404, { error: 'No slides on this link.' })

  // next / prev step from the slide on air (wrapping); numbers are 1-based; else an id or a name
  const cur = slides.findIndex(s => s.id === row?.take?.slide)
  const r = ref.toLowerCase()
  const target = r === 'next' ? slides[(cur + 1) % slides.length]
    : r === 'prev' || r === 'previous' ? slides[(cur - 1 + slides.length) % slides.length]
    : /^\d+$/.test(r) ? slides[Number(r) - 1]
    : slides.find(s => s.id === ref) ?? slides.find(s => (s.doc?.name ?? '').trim().toLowerCase() === r)
  if (!target) return json(404, { error: `No slide "${ref}".` })

  const t = await rpc('take_with_token', { p_id: id, p_token: token, p_slide: target.id, p_transition: transition })
  if (!t.ok) {
    const msg = ((await t.json().catch(() => ({}))) as { message?: string }).message
    return json(t.status === 401 || /key/i.test(msg ?? '') ? 403 : 400, { error: msg ?? 'Take failed.' })
  }
  // fallback ping for players that can't join the private channel (they re-read the link)
  await fetch(`${url}/realtime/v1/api/broadcast`, {
    method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ topic: `live:${id}`, event: 'update', payload: {}, private: false }] }),
  }).catch(() => {})
  return json(200, { ok: true, slide: target.doc?.name ?? target.id, take: await t.json() })
}

export const POST = GET
