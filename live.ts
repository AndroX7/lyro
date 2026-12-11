import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Connect, Plugin } from 'vite'
import { GET as obsMedia } from './api/obs-media.ts'
import { GET as takeApi } from './api/take.ts'

/**
 * Live links for OBS. The app PUTs a rendered file to /live/<name>.<ext>; it is kept on disk
 * and served back at a fixed URL, so OBS can fetch it:
 *   /live/<name>.<ext>  the raw file (Media Source with "Local file" off, or any URL input)
 *   /live/<name>        a transparent player page (Browser Source) that swaps in new renders
 * Re-publishing under the same name replaces the file, whatever its format.
 *
 * When Supabase is configured the app publishes there instead; this plugin then only mirrors
 * the Vercel routes (/obs/<id> and /obs/<id>/media, see vercel.json) so they work in dev too.
 */

const DIR = resolve(import.meta.dirname, '.live')
const MAX_BYTES = 1024 * 1024 * 1024
const TYPES: Record<string, string> = { png: 'image/png', gif: 'image/gif', mp4: 'video/mp4' }
const FILE_RE = /^\/live\/([a-z0-9-]{1,80})\.(png|gif|mp4)$/
const NAME_RE = /^\/live\/([a-z0-9-]{1,80})(\.json)?$/

/** name → current file + version, rebuilt from disk on start */
const current = new Map<string, { file: string; v: number }>()
function scan() {
  if (!existsSync(DIR)) return
  for (const f of readdirSync(DIR)) {
    const m = /^([a-z0-9-]+)\.(png|gif|mp4)$/.exec(f)
    if (m) current.set(m[1], { file: f, v: statSync(join(DIR, f)).mtimeMs })
  }
}

const cors = (res: ServerResponse) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', 'no-store')
}

async function put(req: IncomingMessage, res: ServerResponse, name: string, ext: string) {
  if (Number(req.headers['content-length'] ?? 0) > MAX_BYTES) return void res.writeHead(413).end()
  mkdirSync(DIR, { recursive: true })
  const file = `${name}.${ext}`
  const tmp = join(DIR, `.${file}.${process.pid}.tmp`)
  try {
    await pipeline(req, createWriteStream(tmp))
    // drop the previous render under this name if it was another format
    for (const e of Object.keys(TYPES)) if (e !== ext) rmSync(join(DIR, `${name}.${e}`), { force: true })
    renameSync(tmp, join(DIR, file))
  } catch {
    rmSync(tmp, { force: true })
    return void res.writeHead(500).end()
  }
  current.set(name, { file, v: Date.now() })
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ file: `/live/${file}`, page: `/live/${name}` }))
}

function serveFile(req: IncomingMessage, res: ServerResponse, file: string, ext: string) {
  const path = join(DIR, file)
  if (!existsSync(path)) return void res.writeHead(404).end()
  const size = statSync(path).size
  const head = { 'Content-Type': TYPES[ext], 'Accept-Ranges': 'bytes' }
  // video players (OBS/ffmpeg, Chrome) seek with byte ranges
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  if (range && size > 0) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    if (start > end || start >= size) return void res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
    res.writeHead(206, { ...head, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` })
    if (req.method === 'HEAD') return void res.end()
    return void createReadStream(path, { start, end }).pipe(res)
  }
  res.writeHead(200, { ...head, 'Content-Length': size })
  if (req.method === 'HEAD') return void res.end()
  createReadStream(path).pipe(res)
}

const playerPage = (name: string) => `<!doctype html>
<html><head><meta charset="utf-8"><title>${name}</title>
<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}
#m{position:fixed;inset:0;width:100%;height:100%;object-fit:contain}</style></head>
<body><div id="m"></div><script>
let v = null
async function poll() {
  try {
    const r = await fetch('/live/${name}.json', { cache: 'no-store' })
    if (r.ok) {
      const cur = await r.json()
      if (cur.v !== v) {
        v = cur.v
        const src = cur.file + '?v=' + v
        const el = /\\.mp4$/.test(cur.file) ? Object.assign(document.createElement('video'), { autoplay: true, loop: true, muted: true, playsInline: true }) : document.createElement('img')
        el.id = 'm'
        el.src = src
        document.getElementById('m').replaceWith(el)
      }
    }
  } catch {}
  setTimeout(poll, 1000)
}
poll()
</script></body></html>`

async function media(res: ServerResponse, id: string) {
  const r = await obsMedia(new Request(`http://localhost/api/obs-media?id=${encodeURIComponent(id)}`))
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text())
}

async function take(req: IncomingMessage, res: ServerResponse) {
  const r = await takeApi(new Request(`http://localhost${req.url ?? ''}`))
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text())
}

function handler(): Connect.NextHandleFunction {
  scan()
  return (req, res, next) => {
    const url = (req.url ?? '').split('?')[0]
    if (url === '/api/take') return void take(req, res)
    // the slide switcher: /control and /control/<id>
    if (/^\/control(\/[\w-]+)?\/?$/.test(url)) { req.url = '/control.html'; return next() }
    const obs = /^\/obs\/([\w-]+)(\/media)?\/?$/.exec(url)
    if (obs && obs[2]) return void media(res, obs[1])
    if (obs) { req.url = '/obs.html'; return next() }
    if (!url.startsWith('/live/')) return next()
    cors(res)
    const f = FILE_RE.exec(url)
    if (f && req.method === 'PUT') return void put(req, res, f[1], f[2])
    if (f && (req.method === 'GET' || req.method === 'HEAD')) return serveFile(req, res, `${f[1]}.${f[2]}`, f[2])
    const n = NAME_RE.exec(url)
    if (n && req.method === 'GET') {
      if (n[2]) {
        const cur = current.get(n[1])
        if (!cur) return void res.writeHead(404).end()
        return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ file: `/live/${cur.file}`, v: cur.v }))
      }
      return void res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(playerPage(n[1]))
    }
    res.writeHead(req.method === 'GET' ? 404 : 405).end()
  }
}

/** `env`: the VITE_SUPABASE_* vars, handed to the shared /obs/<id>/media handler. */
export function liveLinks(env: Record<string, string>): Plugin {
  for (const [k, v] of Object.entries(env)) process.env[k] ??= v
  return {
    name: 'lyro-live-links',
    configureServer: server => { server.middlewares.use(handler()) },
    configurePreviewServer: server => { server.middlewares.use(handler()) },
  }
}
