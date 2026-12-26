import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { Asset, ElimFx, ElimKeyMode } from '../types'
import { Swatch, Toggle } from './Inspector'
import { Icon } from './icons'
import { pickEffectMedia } from '../lib/actions'
import { applyKey, applyLumaKey, guessKeyColor, keyDefaults } from '../lib/chroma'
import { defaultElimFx, playElimFxNow, previewElimFx } from '../lib/elimFx'
import { cueAreaOf } from '../lib/layers'
import { assetFrame, assetLabel } from '../lib/media'

/**
 * Settings of the eliminated effect: the video / GIF played when a card is marked eliminated, how its
 * background is removed (green or black screen), where it shows and how it plays. One per overlay.
 */

const KEYS: { id: ElimKeyMode; label: string; hint: string }[] = [
  { id: 'black', label: 'Black screen', hint: 'Effects filmed on black (sparks, frost, smoke): black disappears, light stays, glow included' },
  { id: 'green', label: 'Green screen', hint: 'Effects on a green (or any single colour) screen' },
  { id: 'none', label: 'None', hint: 'Shown as it is (a video with its own transparency, or a full picture)' },
]

/**
 * Guess how an effect's background should go from one of its frames: mostly dark → black screen; a
 * strongly coloured border → that colour's screen; else none.
 */
function guessKey(src: CanvasImageSource): Pick<ElimFx, 'key'> & { green?: ElimFx['green'] } {
  try {
    const n = 32, c = document.createElement('canvas')
    c.width = c.height = n
    const x = c.getContext('2d', { willReadFrequently: true })!
    x.drawImage(src, 0, 0, n, n)
    const d = x.getImageData(0, 0, n, n).data
    let dark = 0
    for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) < 40) dark++
    if (dark > n * n * 0.45) return { key: 'black' }
    const color = guessKeyColor(src)
    const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
    if (Math.max(r, g, b) - Math.min(r, g, b) > 90) return { key: 'green', green: keyDefaults(color) }
  } catch { /* unreadable frame: leave it as it is */ }
  return { key: 'none' }
}

function Range({ label, value, min, max, step = 1, unit = '', hint, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; hint?: string; onChange: (v: number) => void }) {
  const commit = useStore.getState().commit
  return (
    <div className="field">
      <div className="lbl" title={hint}><span>{label}</span><span className="mono">{Math.round(value * 100) / 100}{unit}</span></div>
      <div className="range-row"><input type="range" min={min} max={max} step={step} value={value} aria-label={label} title={hint} onChange={e => onChange(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
  )
}

/** The effect playing with its background removed, over a checkerboard (only while it is on screen). */
function FxPreview({ fx, asset }: { fx: ElimFx; asset: Asset }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const fxRef = useRef(fx)
  useEffect(() => { fxRef.current = fx }, [fx])
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const W = 288, H = 162
    const dpr = Math.min(2, devicePixelRatio || 1)
    c.width = W * dpr; c.height = H * dpr
    const ctx = c.getContext('2d')!
    // keyed small: a fraction of the work of the full frame, plenty for a preview
    const small = document.createElement('canvas')
    let raf = 0, visible = true, lastTime = -1, lastSig = ''
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !raf) raf = requestAnimationFrame(draw) })
    io.observe(c)
    function draw() {
      raf = 0
      if (!visible) return
      const f = fxRef.current, src = assetFrame(asset)
      const time = src instanceof HTMLVideoElement ? src.currentTime : asset.media ? performance.now() : 0
      const sig = JSON.stringify([f.key, f.green, f.black])
      if (time !== lastTime || sig !== lastSig) {
        lastTime = time; lastSig = sig
        const iw = asset.img.naturalWidth, ih = asset.img.naturalHeight
        const k = Math.min(W * dpr / iw, H * dpr / ih)
        small.width = Math.max(1, Math.round(iw * k)); small.height = Math.max(1, Math.round(ih * k))
        small.getContext('2d')!.drawImage(src, 0, 0, small.width, small.height)
        const out = f.key === 'green' ? applyKey(small, f.green) : f.key === 'black' ? applyLumaKey(small, f.black) : small
        ctx.clearRect(0, 0, c!.width, c!.height)
        ctx.drawImage(out, (c!.width - small.width) / 2, (c!.height - small.height) / 2)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); io.disconnect() }
  }, [asset])
  return <canvas ref={ref} className="efx-preview checker" aria-label="Effect preview" />
}

export function ElimFxSection({ note }: { note?: string }) {
  const fx = useStore(s => s.doc.elimFx ?? null)
  const asset = useStore(s => (fx ? s.assets[fx.assetId] : undefined))
  const deadCount = useStore(s => s.doc.layers.filter(l => l.dead).length)
  const [busy, setBusy] = useState(false)
  const { commit } = useStore.getState()
  const put = (next: ElimFx | null, now = true) => {
    useStore.setState(s => ({ doc: { ...s.doc, elimFx: next } }))
    if (now) commit()
  }
  const set = (p: Partial<ElimFx>, now = false) => fx && put({ ...fx, ...p }, now)
  const pick = async () => {
    setBusy(true)
    try {
      const id = await pickEffectMedia()
      const a = id ? useStore.getState().assets[id] : undefined
      if (!id || !a) return
      // a new effect: guess its background; a replaced one keeps its settings
      const base = fx ? { ...fx, assetId: id } : defaultElimFx(id)
      const g = fx ? {} : guessKey(a.media?.kind === 'video' ? a.img : assetFrame(a))
      put({ ...base, ...g })
      if (!fx && useStore.getState().doc.layers.some(l => l.dead)) previewElimFx()
    } finally { setBusy(false) }
  }

  return (
    <div className="sec efx">
      <div className="sec-h"><span className="eyebrow">Eliminated effect</span>{fx && <span className="pill auto">{fx.loop ? 'Loops' : 'Plays once'}</span>}</div>
      {!fx || !asset ? <>
        <button className="efx-drop" onClick={pick} disabled={busy}>
          <Icon.upload />
          <b>{busy ? 'Importing…' : fx ? 'Effect file missing: import again' : 'Import an effect video'}</b>
          <span>MP4 · WebM · MOV · GIF. Plays when a card is eliminated: frost, fire, blood, glitch…</span>
        </button>
        <p className="help sub">{note ?? 'Its background is removed live: a black screen or a green screen, like a chroma key.'}</p>
      </> : <>
        <div className="efx-media">
          <FxPreview fx={fx} asset={asset} />
          <div className="efx-meta">
            <span className="ellipsis" title={asset.name}>{asset.name}</span>
            <span className="rmeta">{assetLabel(asset)}{asset.media ? ` · ${Math.round(asset.media.duration * 10) / 10}s` : ''}</span>
            <div className="mini-btns">
              <button className="btn" onClick={pick} disabled={busy}>Replace…</button>
              <button className="btn" onClick={() => put(null)} title="Remove the effect">Remove</button>
            </div>
          </div>
        </div>

        <div className="field">
          <div className="lbl">Remove background</div>
          <div className="seg" role="radiogroup" aria-label="Remove background">
            {KEYS.map(k => <button key={k.id} role="radio" aria-checked={fx.key === k.id} className={fx.key === k.id ? 'on' : ''} title={k.hint} onClick={() => set({ key: k.id }, true)}>{k.label}</button>)}
          </div>
        </div>
        {fx.key === 'green' && <>
          <div className="field">
            <div className="lbl">Screen colour</div>
            <div className="key-color">
              <Swatch label="Screen colour" value={fx.green.color} onChange={color => set({ green: { ...fx.green, color } })} />
              <button className="btn" title="Find the screen colour in the effect" onClick={() => set({ green: keyDefaults(guessKeyColor(assetFrame(asset))) }, true)}>Detect</button>
            </div>
          </div>
          <Range label="Similarity" hint="Higher removes more shades of the screen colour" value={Math.round(fx.green.similarity * 1000)} min={1} max={1000} onChange={v => set({ green: { ...fx.green, similarity: v / 1000 } })} />
          <Range label="Smoothness" hint="Softer, more gradual edges" value={Math.round(fx.green.smoothness * 1000)} min={1} max={1000} onChange={v => set({ green: { ...fx.green, smoothness: v / 1000 } })} />
          <Range label="Spill reduction" hint="Washes the green glow out of the edges" value={Math.round(fx.green.spill * 1000)} min={1} max={1000} onChange={v => set({ green: { ...fx.green, spill: v / 1000 } })} />
        </>}
        {fx.key === 'black' && <>
          <Range label="Black level" unit="%" hint="Anything darker than this disappears (raise it if dark noise or a grey haze stays)" value={Math.round(fx.black.threshold * 100)} min={0} max={60} onChange={v => set({ black: { ...fx.black, threshold: v / 100 } })} />
          <Range label="Softness" unit="%" hint="How gradually the effect fades in above the black level" value={Math.round(fx.black.softness * 100)} min={1} max={80} onChange={v => set({ black: { ...fx.black, softness: v / 100 } })} />
        </>}

        <div className="field">
          <div className="lbl">Show</div>
          <div className="seg" role="radiogroup" aria-label="Where the effect shows">
            <button role="radio" aria-checked={fx.place === 'screen'} className={fx.place === 'screen' ? 'on' : ''} onClick={() => set({ place: 'screen' }, true)} title="Over the whole overlay, whichever card is eliminated">Whole overlay</button>
            <button role="radio" aria-checked={fx.place === 'card'} className={fx.place === 'card' ? 'on' : ''} onClick={() => set({ place: 'card' }, true)} title="Over each eliminated card, inside its box">On the card</button>
          </div>
        </div>
        <div className="field grid2">
          <div>
            <div className="lbl">Fit</div>
            <div className="seg">
              <button className={fx.fit === 'cover' ? 'on' : ''} aria-pressed={fx.fit === 'cover'} onClick={() => set({ fit: 'cover' }, true)} title="Fill the area (the effect's sides may be cut)">Fill</button>
              <button className={fx.fit === 'contain' ? 'on' : ''} aria-pressed={fx.fit === 'contain'} onClick={() => set({ fit: 'contain' }, true)} title="The whole effect inside the area">Fit</button>
            </div>
          </div>
          <div>
            <div className="lbl">Playback</div>
            <div className="seg">
              <button className={!fx.loop ? 'on' : ''} aria-pressed={!fx.loop} onClick={() => set({ loop: false }, true)} title="Plays once when the card is eliminated">Once</button>
              <button className={fx.loop ? 'on' : ''} aria-pressed={fx.loop} onClick={() => set({ loop: true }, true)} title="Keeps playing while the card stays eliminated">Loop</button>
            </div>
          </div>
        </div>
        <Range label="Size" unit="%" value={Math.round(fx.scale * 100)} min={20} max={300} step={5} onChange={v => set({ scale: v / 100 })} />
        <Range label="Opacity" unit="%" value={Math.round(fx.opacity * 100)} min={0} max={100} onChange={v => set({ opacity: v / 100 })} />
        {asset.media?.kind === 'video' && <>
          <div className="field"><div className="lbl fx"><span>Sound</span><Toggle label="Sound" on={fx.sound} onClick={() => set({ sound: !fx.sound }, true)} /></div></div>
          {fx.sound && <Range label="Volume" unit="%" hint="Plays once each time a card is eliminated" value={Math.round(fx.volume * 100)} min={0} max={100} onChange={v => set({ volume: v / 100 })} />}
        </>}
        <div className="field"><div className="lbl fx"><span>Skull too</span><Toggle label="Skull too" on={fx.skull} onClick={() => set({ skull: !fx.skull }, true)} /></div></div>
        <button className="btn tall" disabled={!deadCount} onClick={previewElimFx}><Icon.play />Preview on eliminated {deadCount === 1 ? 'card' : 'cards'}</button>
        {!deadCount && <p className="help sub">Mark a card eliminated (<kbd>K</kbd>) to preview it here. In OBS it plays each time a card is eliminated.</p>}
        <PlayNow fx={fx} set={set} />
      </>}
    </div>
  )
}

/**
 * Play now: the effect once, without eliminating anything (on stream too when live), over the whole
 * overlay or in an area of its own. It uses the settings above (background removal, fit, size, sound).
 */
function PlayNow({ fx, set }: { fx: ElimFx; set: (p: Partial<ElimFx>, now?: boolean) => void }) {
  const r = fx.cueArea
  const area = (p: Partial<NonNullable<ElimFx['cueArea']>>) => set({ cueArea: cueAreaOf({ ...(r ?? cueAreaOf({})), ...p }) })
  const pct = (v: number) => Math.round(v * 100)
  const play = () => {
    const s = useStore.getState()
    useStore.setState({ doc: playElimFxNow(s.doc) })
    s.commit()
  }
  return (
    <div className="efx-now">
      <div className="sec-h"><span className="eyebrow">Play without eliminating</span></div>
      <div className="field">
        <div className="lbl">Where</div>
        <div className="seg" role="radiogroup" aria-label="Where Play now shows the effect">
          <button role="radio" aria-checked={!r} className={!r ? 'on' : ''} onClick={() => set({ cueArea: null }, true)}>Whole overlay</button>
          <button role="radio" aria-checked={!!r} className={r ? 'on' : ''} onClick={() => set({ cueArea: cueAreaOf({}) }, true)}>Custom area</button>
        </div>
      </div>
      {r && <>
        <div className="field grid2">
          <Range label="Width" unit="%" value={pct(r.w)} min={5} max={100} onChange={v => area({ w: v / 100, x: Math.min(r.x, 1 - v / 100) })} />
          <Range label="Height" unit="%" value={pct(r.h)} min={5} max={100} onChange={v => area({ h: v / 100, y: Math.min(r.y, 1 - v / 100) })} />
        </div>
        <div className="field grid2">
          <Range label="Left" unit="%" value={pct(r.x)} min={0} max={pct(1 - r.w)} onChange={v => area({ x: v / 100 })} />
          <Range label="Top" unit="%" value={pct(r.y)} min={0} max={pct(1 - r.h)} onChange={v => area({ y: v / 100 })} />
        </div>
        <AreaMap r={r} />
      </>}
      <button className="btn tall primary" onClick={play} title="Plays once now, in the editor and on stream; nothing gets eliminated"><Icon.play />Play effect now</button>
      <p className="help sub">Plays once with the settings above (it also plays on stream when you are live). A looping effect plays one round.</p>
    </div>
  )
}

/** Where the custom area sits on the overlay, drawn small. */
function AreaMap({ r }: { r: NonNullable<ElimFx['cueArea']> }) {
  return (
    <div className="efx-map" aria-hidden="true">
      <i style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />
    </div>
  )
}
