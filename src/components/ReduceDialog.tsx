import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { Icon } from './icons'
import {
  SMOOTH_FPS, heavyVideo,
  ReduceCancelled, defaultSide, estimate, fmtBytes, outSize, reduceMedia, reducedName, resizeSides,
  type Estimate, type ReduceChoice, type ReduceMode, type ReduceRequest, type Strength,
} from '../lib/reduce'

const STRENGTHS: { id: Strength; label: string }[] = [{ id: 'light', label: 'Light' }, { id: 'medium', label: 'Medium' }, { id: 'strong', label: 'Strong' }]

/** Asks how to bring a big file in (keep, resize or compress) before it is imported. */
export function ReduceDialog() {
  const req = useStore(s => s.reduceReq)
  if (!req) return null
  return <ReduceDialogInner key={`${req.name}:${req.file.size}`} req={req} />
}

function ReduceDialogInner({ req }: { req: ReduceRequest }) {
  const { file, name, probe: p } = req
  const stinger = req.target === 'stinger' && p.kind === 'video'
  const sides = resizeSides(p)
  // stingers always get this choice; a small one starts on "keep"
  const big = Math.max(p.width, p.height) > 1920 || p.size > (stinger ? 8 : 15) * 1048576
  // a format that can't play (ProRes…) has no "keep": start on compress
  const [mode, setMode] = useState<ReduceMode>(p.convert ? 'compress' : stinger && !big ? 'original' : Math.max(p.width, p.height) > 1920 ? 'resize' : 'compress')
  const [side, setSide] = useState(defaultSide(p))
  const [strength, setStrength] = useState<Strength>('medium')
  const [est, setEst] = useState<Record<string, Estimate | 'busy' | 'error'>>({})
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const estRef = useRef<Record<string, Estimate | 'busy' | 'error'>>({})
  // estimates encode real data, so run them one at a time
  const queue = useRef(Promise.resolve())
  const abortRef = useRef<AbortController | null>(null)
  const okRef = useRef<HTMLButtonElement>(null)

  const choice = (m: ReduceMode): ReduceChoice => ({ mode: m, side, strength })
  const keyOf = (m: ReduceMode) => (m === 'resize' ? `r${side}` : m === 'compress' ? `c${strength}` : 'o')

  useEffect(() => { okRef.current?.focus() }, [])
  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => {
    for (const m of ['resize', 'compress'] as const) {
      const k = keyOf(m)
      if (estRef.current[k]) continue
      estRef.current[k] = 'busy'
      setEst({ ...estRef.current })
      const c = choice(m)
      queue.current = queue.current.then(async () => {
        try { estRef.current[k] = await estimate(file, p, c, req.target) } catch { estRef.current[k] = 'error' }
        setEst({ ...estRef.current })
      })
    }
  }, [side, strength]) // eslint-disable-line react-hooks/exhaustive-deps

  const done = (r: { blob: Blob; name: string } | null) => {
    useStore.getState().setReduceReq(null)
    req.resolve(r)
  }

  const apply = async () => {
    if (mode === 'original') return done({ blob: file, name })
    // compressing something already well packed can come out bigger; then the original is better
    const keep = (r: { blob: Blob; name: string }) => (mode === 'compress' && !heavy && r.blob.size >= file.size ? { blob: file, name } : r)
    const e = estRef.current[keyOf(mode)]
    if (typeof e === 'object' && e.blob) return done(keep({ blob: e.blob, name: reducedName(name, e.blob) }))
    const ac = new AbortController()
    abortRef.current = ac
    setError(null)
    setProgress({ done: 0, total: 1 })
    try {
      done(keep(await reduceMedia(file, name, p, choice(mode), { signal: ac.signal, onProgress: (d, t) => setProgress({ done: d, total: t }) }, req.target)))
    } catch (err) {
      if (!(err instanceof ReduceCancelled)) setError(err instanceof Error ? err.message : 'This file could not be reduced.')
    } finally {
      abortRef.current = null
      setProgress(null)
    }
  }

  const cancel = () => (progress ? abortRef.current?.abort() : done(null))

  const sizeLine = (m: ReduceMode) => {
    if (m === 'original') return fmtBytes(file.size)
    const e = est[keyOf(m)]
    if (!e || e === 'busy') return 'Calculating…'
    if (e === 'error') return 'Size unknown'
    const pct = Math.round((1 - e.bytes / file.size) * 100)
    return `${e.exact ? '' : '≈ '}${fmtBytes(e.bytes)} · ${pct > 0 ? `−${pct}%` : 'not smaller'}`
  }

  const what = stinger ? 'stinger' : p.kind === 'video' ? 'video' : p.kind === 'anim' ? 'animation' : 'image'
  // 4K or 50 / 60 fps: decoding it is heavy, and 50 fps on a 60 Hz screen / stream moves unevenly;
  // Resize and Compress both give 30 fps, which a 60 fps stream shows evenly (every frame twice)
  const heavy = heavyVideo(p)
  const heavyWhy = [Math.max(p.width, p.height) > 1920 ? '4K' : '', (p.fps ?? 0) > SMOOTH_FPS ? `${p.fps} fps` : ''].filter(Boolean).join(', ')
  const compressDesc = stinger ? `Same size, WebM (${p.ffmpeg ? 'VP8' : 'VP9'}) at a lower bitrate.`
    : p.kind === 'video' ? 'Same size, MP4 at a lower bitrate, 30 fps.'
    : p.kind === 'anim' ? `Same size, fewer colours${strength === 'strong' ? ' and half the frames' : ''}.`
    : 'Same size, saved as WebP at a lower quality.'

  const cards: { id: ReduceMode; title: string; desc: string; controls?: React.ReactNode }[] = [
    { id: 'original', title: 'Keep original', desc: heavy ? `As it is: ${heavyWhy}, so it may stutter on slower laptops and in OBS.` : `Import the ${what} as it is.` },
    {
      id: 'resize', title: 'Resize', desc: p.kind === 'video' ? 'Scale the longest side down, 30 fps.' : 'Scale the longest side down.',
      controls: <div className="seg">{sides.map(s => <button key={s} disabled={!!progress} className={side === s ? 'on' : ''} onClick={() => setSide(s)}>{s}px</button>)}</div>,
    },
    {
      id: 'compress', title: 'Compress', desc: compressDesc,
      controls: <div className="seg">{STRENGTHS.map(s => <button key={s.id} disabled={!!progress} className={strength === s.id ? 'on' : ''} onClick={() => setStrength(s.id)}>{s.label}</button>)}</div>,
    },
  ]
  const pct = progress ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reduceTitle"
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); cancel() } }}>
      <div className="dialog wide">
        <div className="dialog-head">
          <h3 id="reduceTitle">{p.convert ? 'Convert this stinger for OBS' : stinger ? (big ? 'Large stinger' : 'Stinger video') : `Large ${what}`}</h3>
          <p><span className="mono">{name}</span> · {p.width}×{p.height}{p.kind === 'video' && p.fps ? ` · ${p.fps} fps` : ''}{stinger ? ` · ${p.duration.toFixed(1)} s` : ''} · {fmtBytes(file.size)}. {p.convert
            ? `This is ${p.codec === 'prores' ? 'Apple ProRes' : `a ${p.codec ?? 'video'} file`}, which OBS's Browser Source and web browsers can't show (only its sound would play). It is converted to WebM (${p.ffmpeg ? 'VP8' : 'VP9'}${p.alpha ? ' with transparency' : ''}${p.audio ? ' + sound' : ''}), which OBS plays.`
            : stinger
            ? 'Resize or compress it so it loads instantly in OBS and live uploads stay quick. Transparency and sound are kept.'
            : heavy ? `It is ${heavyWhy}: heavy to play, and it moves unevenly on a 60 fps stream. Resize (or Compress) makes it 30 fps and lighter, so it plays smoothly everywhere.`
            : 'Make it lighter before importing, so editing, saving and going live stay fast.'}</p>
        </div>
        <div className="rs-options rd-options" role="radiogroup" aria-label="Reduce option">
          {cards.map(c => {
            const [w, h] = outSize(p, choice(c.id))
            return (
              <div key={c.id} role="radio" tabIndex={0} aria-checked={mode === c.id} aria-disabled={!!progress || (p.convert && c.id === 'original')}
                className={'rs-card rd-card' + (mode === c.id ? ' on' : '') + (p.convert && c.id === 'original' ? ' off' : '')}
                title={p.convert && c.id === 'original' ? 'This format can\'t play in OBS or browsers' : undefined}
                onClick={() => { if (!progress && !(p.convert && c.id === 'original')) setMode(c.id) }}
                onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); if (!progress) setMode(c.id) } }}>
                <span className="rs-radio" />
                <b>{c.title}</b>
                <span className="rs-desc">{c.desc}</span>
                {c.controls}
                <span className="rd-size mono">{w}×{h}<br />{sizeLine(c.id)}</span>
              </div>
            )
          })}
        </div>
        {p.ffmpeg && <p className="help note">Converted on this computer with ffmpeg (WebM VP8); the first time it downloads the converter (about 30 MB, kept for next time). A 2-second 1080p stinger takes about 10 seconds.</p>}
        {stinger && mode !== 'original' && (
          <p className="help note">Saved as WebM ({p.ffmpeg ? 'VP8' : 'VP9'}{p.audio ? ' + Opus sound' : ''}){p.alpha ? ', transparency kept' : ''}.{p.audio ? '' : ' This video has no sound.'}</p>
        )}
        {!stinger && p.kind === 'video' && mode !== 'original' && p.alpha && (
          <div className="warn"><Icon.warn /><span>This video is transparent. MP4 can't keep that, so transparent areas turn black. Keep the original to keep the transparency.</span></div>
        )}
        {!stinger && p.kind === 'video' && mode !== 'original' && <p className="help note">Saved as MP4, without sound (overlays play muted).</p>}
        {p.kind === 'anim' && p.type === 'image/webp' && mode !== 'original' && <p className="help note">Animated WebP is saved as GIF (no soft transparent edges).</p>}
        {error && <div className="warn"><Icon.warn /><span>{error}</span></div>}
        {progress ? (
          <div className="rd-progress">
            <div className="bar"><i style={{ width: pct + '%' }} /></div>
            <span className="mono">{p.kind === 'image' ? 'Encoding…' : p.kind === 'video' ? (p.ffmpeg && pct === 0 ? 'Preparing…' : `${pct}%`) : `frame ${progress.done} / ${progress.total}`}</span>
            <button className="btn" onClick={cancel}>Stop</button>
          </div>
        ) : (
          <div className="dialog-foot">
            <button className="btn" onClick={cancel}>{stinger ? 'Cancel' : 'Cancel import'}</button>
            <button ref={okRef} className="btn primary" onClick={apply}>{mode === 'original' ? (stinger ? 'Use original' : 'Import original') : (p.convert ? 'Convert & use' : stinger ? 'Reduce & use' : 'Reduce & import')}</button>
          </div>
        )}
      </div>
    </div>
  )
}
