/**
 * Bakes the source art in ../asset into the compact maps the 3D effects use (src/assets/fx).
 * Run after changing the art:  node scripts/bake-fx.mjs   (needs playwright-core and Chrome)
 *
 * Blood maps (splatter, claws), one PNG each:
 *   R = brightness of the paint (its shading, recoloured with the effect colour at run time)
 *   G = whiteness (highlights painted into the art)
 *   B = height (a dome built from the distance to the edge, plus a little of the paint's detail)
 *   A = coverage
 * blood_drip1/2.png (splats on black / a dark checkerboard, no alpha) become gore1/2: coverage from
 * how red a pixel is (the grey backgrounds have none), cropped to the splat.
 * claw_mark.png has a white background: it is keyed out, the marks are turned upright (principal
 * axis) and split into three single claws.
 *
 * Skull: signed distance fields of the silhouette on a 512 px map, smoothed (the 3D normals come
 * from them, so stair steps would show as ridges):
 *   R, G = the silhouette with its holes (eyes, nose, teeth), 16 bit: (px + 128) × 256 at 512 px
 *   B    = the outline with the holes filled, 8 bit: 128 + px × 2
 */
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = p => 'data:image/png;base64,' + readFileSync(join(root, '..', 'asset', p)).toString('base64')
const out = join(root, 'src', 'assets', 'fx')
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage()
const files = await page.evaluate(async srcs => {
  const load = async url => { const i = new Image(); i.src = url; await i.decode(); return i }
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })
  const pixels = (img, w = img.naturalWidth, h = img.naturalHeight) => {
    const c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true })
    x.imageSmoothingQuality = 'high'
    x.drawImage(img, 0, 0, w, h)
    return x.getImageData(0, 0, w, h)
  }
  const toPng = (data, w, h) => { const c = canvas(w, h); c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0); return c.toDataURL('image/png') }

  /** exact Euclidean distance to the nearest pixel where `inside` is false (Felzenszwalb) */
  function edt(inside, w, h) {
    const INF = 1e20, f = new Float64Array(Math.max(w, h)), d = new Float64Array(Math.max(w, h)), v = new Int32Array(Math.max(w, h)), z = new Float64Array(Math.max(w, h) + 1)
    const g = new Float64Array(w * h)
    for (let i = 0; i < w * h; i++) g[i] = inside[i] ? INF : 0
    const pass = (n, get, set) => {
      for (let q = 0; q < n; q++) f[q] = get(q)
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF
      for (let q = 1; q < n; q++) {
        let s
        while ((s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])) <= z[k]) k--
        k++; v[k] = q; z[k] = s; z[k + 1] = INF
      }
      k = 0
      for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]] }
      for (let q = 0; q < n; q++) set(q, d[q])
    }
    for (let x = 0; x < w; x++) pass(h, y => g[y * w + x], (y, val) => { g[y * w + x] = val })
    for (let y = 0; y < h; y++) pass(w, x => g[y * w + x], (x, val) => { g[y * w + x] = val })
    for (let i = 0; i < w * h; i++) g[i] = Math.sqrt(g[i])
    return g
  }
  function blur(a, w, h, r) {
    const t = new Float32Array(w * h), o = new Float32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += a[y * w + xx]; n++ } } t[y * w + x] = s / n }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += t[yy * w + x]; n++ } } o[y * w + x] = s / n }
    return o
  }

  /** pack an unpremultiplied RGBA picture of blood into the effect map */
  function bloodMap(img, w, h, bevel) {
    const d = img.data, n = w * h
    const inside = new Uint8Array(n)
    for (let i = 0; i < n; i++) inside[i] = d[i * 4 + 3] > 110 ? 1 : 0
    const dist = edt(inside, w, h)
    let bright = new Float32Array(n)
    for (let i = 0; i < n; i++) bright[i] = Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) / 255
    const detail = blur(bright, w, h, 2)
    const hgt = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      // a rounded dome over the first `bevel` px from the edge, flat beyond; darker paint sits a little deeper
      const k = Math.min(1, dist[i] / bevel)
      hgt[i] = inside[i] ? Math.sqrt(1 - (1 - k) ** 2) * (0.85 + 0.15 * (1 - detail[i])) : 0
    }
    const hs = blur(hgt, w, h, 1)
    const o = new Uint8ClampedArray(n * 4)
    for (let i = 0; i < n; i++) {
      o[i * 4] = bright[i] * 255
      o[i * 4 + 1] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])
      o[i * 4 + 2] = hs[i] * 255
      o[i * 4 + 3] = d[i * 4 + 3]
    }
    return o
  }

  const res = {}

  // ---- splatter: a transparent PNG
  for (const [name, url, size, bevel] of [['splatter', srcs.splatter, 360, 6]]) {
    const img = await load(url)
    const px = pixels(img, size, size)
    res[name] = toPng(bloodMap(px, size, size, bevel), size, size)
  }

  // ---- gore splats: keyed by redness, cropped, at most 512 px
  for (const [name, url] of [['gore1', srcs.gore1], ['gore2', srcs.gore2]]) {
    const img = await load(url)
    const W = img.naturalWidth, H = img.naturalHeight
    const p = pixels(img).data
    const keyed = new Uint8ClampedArray(W * H * 4)
    let x0 = W, x1 = 0, y0 = H, y1 = 0
    for (let i = 0; i < W * H; i++) {
      const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2]
      const a = Math.min(1, Math.max(0, (r - Math.max(g, b) - 40) / 110))
      // the colour without the dark background mixed into its edges
      const bg = Math.max(g, b)
      keyed[i * 4] = a > 0.01 ? Math.min(255, bg + (r - bg) / a) : 0
      keyed[i * 4 + 1] = g * 0.4; keyed[i * 4 + 2] = b * 0.4
      keyed[i * 4 + 3] = a * 255
      if (a > 0.08) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    }
    const pad = 8, cw = x1 - x0 + 1 + pad * 2, ch = y1 - y0 + 1 + pad * 2
    const k = Math.min(1, 512 / Math.max(cw, ch))
    const full = canvas(W, H); full.getContext('2d').putImageData(new ImageData(keyed, W, H), 0, 0)
    const w = Math.round(cw * k), h = Math.round(ch * k)
    const c = canvas(w, h), cx = c.getContext('2d', { willReadFrequently: true })
    cx.imageSmoothingQuality = 'high'
    cx.drawImage(full, x0 - pad, y0 - pad, cw, ch, 0, 0, w, h)
    res[name] = toPng(bloodMap(cx.getImageData(0, 0, w, h), w, h, 5), w, h)
  }

  // ---- claws: key out the white background, stand them upright, split into three
  {
    const img = await load(srcs.claw)
    const W = img.naturalWidth, H = img.naturalHeight
    const p = pixels(img).data
    const keyed = new Uint8ClampedArray(W * H * 4)
    let sx = 0, sy = 0, sw = 0
    for (let i = 0; i < W * H; i++) {
      const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2]
      // coverage from how far the pixel is from white; colour un-blended from the white behind it
      const a = Math.min(1, Math.max(0, (255 - Math.min(r, g, b) - 12) / 160))
      const un = c => (a > 0.01 ? Math.max(0, Math.min(255, (c - 255 * (1 - a)) / a)) : 0)
      keyed[i * 4] = un(r); keyed[i * 4 + 1] = un(g); keyed[i * 4 + 2] = un(b); keyed[i * 4 + 3] = a * 255
      const x = i % W, y = (i / W) | 0
      if (a > 0.5) { sx += x * a; sy += y * a; sw += a }
    }
    const cx = sx / sw, cy = sy / sw
    // the angle that stands the marks upright is the one where the ink falls into the narrowest
    // columns: the sum of squares of the column histogram peaks there
    const pts = []
    for (let i = 0; i < W * H; i += 2) if (keyed[i * 4 + 3] > 140) pts.push(i % W - cx, ((i / W) | 0) - cy)
    let best = 0, bestScore = -1
    for (let deg = -80; deg <= 80; deg += 0.5) {
      const t = deg * Math.PI / 180, c = Math.cos(t), s2 = Math.sin(t)
      const hist = new Float32Array(2000)
      for (let j = 0; j < pts.length; j += 2) hist[Math.round(pts[j] * c - pts[j + 1] * s2) + 1000]++
      let score = 0
      for (const v of hist) score += v * v
      if (score > bestScore) { bestScore = score; best = t }
    }
    const turn = best
    const src = canvas(W, H); src.getContext('2d').putImageData(new ImageData(keyed, W, H), 0, 0)
    const R = Math.ceil(Math.hypot(W, H))
    const rc = canvas(R, R), rx = rc.getContext('2d', { willReadFrequently: true })
    rx.imageSmoothingQuality = 'high'
    rx.translate(R / 2, R / 2); rx.rotate(turn); rx.drawImage(src, -cx, -cy)
    const rot = rx.getImageData(0, 0, R, R)
    // columns: how much ink each has; the two lowest valleys between the marks split them
    const col = new Float32Array(R), row = new Float32Array(R)
    for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) { const a = rot.data[(y * R + x) * 4 + 3]; if (a > 128) { col[x] += a; row[y] += a } }
    const sc = blur(col, R, 1, 6)
    let x0 = 0, x1 = R - 1, y0 = 0, y1 = R - 1
    while (sc[x0] < 1 && x0 < R - 1) x0++
    while (sc[x1] < 1 && x1 > 0) x1--
    while (row[y0] < 1 && y0 < R - 1) y0++
    while (row[y1] < 1 && y1 > 0) y1--
    const valley = (a, b) => { let m = a; for (let x = a; x <= b; x++) if (sc[x] < sc[m]) m = x; return m }
    const span = x1 - x0
    const v1 = valley(x0 + Math.round(span * 0.2), x0 + Math.round(span * 0.48))
    const v2 = valley(x0 + Math.round(span * 0.52), x0 + Math.round(span * 0.8))
    const cuts = [[x0, v1], [v1, v2], [v2, x1]]
    res.clawInfo = { turnDeg: turn * 180 / Math.PI, cuts, y0, y1 }
    cuts.forEach(([a, b], k) => {
      // each claw: its own columns only (neighbours' spray removed), trimmed top and bottom
      let t = R, btm = 0
      for (let y = 0; y < R; y++) for (let x = a; x < b; x++) if (rot.data[(y * R + x) * 4 + 3] > 128) { t = Math.min(t, y); btm = Math.max(btm, y) }
      const pad = 6, w = b - a + pad * 2, h = btm - t + pad * 2
      const one = new Uint8ClampedArray(w * h * 4)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const sx2 = a + x - pad, sy2 = t + y - pad
        if (sx2 < a || sx2 >= b || sy2 < 0 || sy2 >= R) continue
        const si = (sy2 * R + sx2) * 4, di = (y * w + x) * 4
        one[di] = rot.data[si]; one[di + 1] = rot.data[si + 1]; one[di + 2] = rot.data[si + 2]; one[di + 3] = rot.data[si + 3]
      }
      res['claw' + (k + 1)] = toPng(bloodMap({ data: one }, w, h, 5), w, h)
    })
  }

  // ---- skull: signed distance fields of the silhouette (with and without its holes)
  {
    const img = await load(srcs.skull)
    const p = pixels(img).data, W = img.naturalWidth, H = img.naturalHeight
    let bx0 = W, bx1 = 0, by0 = H, by1 = 0
    for (let i = 0; i < W * H; i++) if (p[i * 4 + 3] > 128) { const x = i % W, y = (i / W) | 0; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y) }
    const S = 512, margin = 40, k = (S - margin * 2) / Math.max(bx1 - bx0, by1 - by0)
    const c = canvas(S, S), x = c.getContext('2d', { willReadFrequently: true })
    x.imageSmoothingQuality = 'high'
    const dw = (bx1 - bx0) * k, dh = (by1 - by0) * k
    x.drawImage(img, bx0, by0, bx1 - bx0, by1 - by0, (S - dw) / 2, (S - dh) / 2, dw, dh)
    const a = x.getImageData(0, 0, S, S).data
    const inside = new Uint8Array(S * S), outside = new Uint8Array(S * S)
    for (let i = 0; i < S * S; i++) { inside[i] = a[i * 4 + 3] > 127 ? 1 : 0; outside[i] = 1 - inside[i] }
    // holes: outside pixels not reachable from the border
    const reach = new Uint8Array(S * S), stack = []
    for (let i = 0; i < S; i++) stack.push(i, (S - 1) * S + i, i * S, i * S + S - 1)
    while (stack.length) { const i = stack.pop(); if (reach[i] || inside[i]) continue; reach[i] = 1; const xx = i % S, yy = (i / S) | 0; if (xx > 0) stack.push(i - 1); if (xx < S - 1) stack.push(i + 1); if (yy > 0) stack.push(i - S); if (yy < S - 1) stack.push(i + S) }
    const filled = new Uint8Array(S * S), unfilled = new Uint8Array(S * S)
    for (let i = 0; i < S * S; i++) { filled[i] = reach[i] ? 0 : 1; unfilled[i] = 1 - filled[i] }
    const dIn = edt(inside, S, S), dOut = edt(outside, S, S), fIn = edt(filled, S, S), fOut = edt(unfilled, S, S)
    const s1 = new Float32Array(S * S), s2 = new Float32Array(S * S)
    for (let i = 0; i < S * S; i++) { s1[i] = dOut[i] - dIn[i]; s2[i] = fOut[i] - fIn[i] } // > 0 outside
    const b1 = blur(blur(s1, S, S, 2), S, S, 2), b2 = blur(s2, S, S, 2)
    const o = new Uint8ClampedArray(S * S * 4)
    for (let i = 0; i < S * S; i++) {
      const v = Math.max(0, Math.min(65535, Math.round((b1[i] + 128) * 256)))
      o[i * 4] = v >> 8
      o[i * 4 + 1] = v & 255
      o[i * 4 + 2] = Math.max(0, Math.min(255, 128 + b2[i] * 2))
      o[i * 4 + 3] = 255
    }
    res.skull = toPng(o, S, S)
  }
  return res
}, { gore1: src('bloody/blood_drip1.png'), gore2: src('bloody/blood_drip2.png'), splatter: src('bloody/blood_splatter.png'), claw: src('claw_mark/claw_mark.png'), skull: src('skullhead/skullhead.png') })

for (const [name, data] of Object.entries(files)) {
  if (name === 'clawInfo') { console.log('claws:', JSON.stringify(data)); continue }
  writeFileSync(join(out, `${name}.png`), Buffer.from(data.split(',')[1], 'base64'))
}
await browser.close()
console.log('baked into', out)
