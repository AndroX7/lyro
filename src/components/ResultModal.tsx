import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { ExportFormat, TextLayer } from '../types'
import { Icon } from './icons'
import { FORMAT_INFO, copyResult, downloadResult, formatsFor, outputName, renderComposite } from '../lib/actions'
import { isAnimated, formatTime } from '../lib/background'
import { ExportCancelled, exportAnimation } from '../lib/exportAnim'
import { canvasToBlob, downloadBlob } from '../lib/files'
import { publishLive, type LiveLink } from '../lib/live'

const FPS_OPTIONS: Record<'gif' | 'mp4', number[]> = { gif: [10, 15, 20, 25], mp4: [24, 30, 60] }
const DEFAULT_FPS: Record<'gif' | 'mp4', number> = { gif: 15, mp4: 30 }
const mb = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

function TextList() {
  const layers = useStore(s => s.doc.layers)
  const texts = layers.filter((l): l is TextLayer => l.visible && l.kind === 'text')
  const images = layers.filter(l => l.visible && l.kind === 'image').length
  return (
    <div>
      <div className="eyebrow">Text in this result</div>
      <ul className="diff">
        {texts.length ? texts.map(l => <li key={l.id}><span>{l.name}</span><b>{l.text.replace(/\n/g, ' ')}</b></li>) : <li>No text layers</li>}
        {images > 0 && <li><span>Image elements</span><b>{images}</b></li>}
      </ul>
    </div>
  )
}

function CopyRow({ label, hint, url }: { label: string; hint: string; url: string }) {
  const copy = () => navigator.clipboard.writeText(url).then(() => useStore.getState().showToast(`${label} link copied.`), () => useStore.getState().showToast('Clipboard access was blocked.'))
  return (
    <div className="live-row">
      <div className="lbl"><span>{label}</span><span>{hint}</span></div>
      <div className="live-url">
        <input className="mono" readOnly value={url} onFocus={e => e.currentTarget.select()} aria-label={`${label} link`} />
        <button className="btn icon" onClick={copy} title="Copy link" aria-label={`Copy ${label} link`}><Icon.copy /></button>
      </div>
    </div>
  )
}

/** Publishes each finished render to a fixed local URL that OBS can load. */
function LivePanel({ blob, fileName }: { blob: Blob | null; fileName: string }) {
  const [link, setLink] = useState<LiveLink | null>(null)
  const [state, setState] = useState<'idle' | 'publishing' | 'live' | 'error'>('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!blob) return
    let alive = true
    setState('publishing')
    publishLive(blob, fileName)
      .then(l => { if (alive) { setLink(l); setState('live') } })
      .catch(e => { if (alive) { setError(e instanceof Error ? e.message : 'Publishing failed.'); setState('error') } })
    return () => { alive = false }
  }, [blob, fileName])

  return (
    <div>
      <div className="eyebrow">Live link for OBS</div>
      {state === 'error' ? <p className="help note">{error}</p>
        : !link ? <p className="help note">{state === 'publishing' ? 'Publishing…' : 'Render to get a link. Every new render replaces the file at the same URL.'}</p>
        : (
          <>
            <CopyRow label="Browser Source" hint="auto-updates" url={link.page} />
            <CopyRow label="Media / file URL" hint={fileName.split('.').pop()!.toUpperCase()} url={link.file} />
            {link.render && <CopyRow label="This render" hint="changes each render" url={link.render} />}
            <p className="help note">{state === 'publishing' ? 'Updating…' : 'New renders show up in OBS within a second.'}</p>
          </>
        )}
    </div>
  )
}

/** Still overlay → PNG. */
function StillResult({ close }: { close: () => void }) {
  const doc = useStore(s => s.doc)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'rendering' | 'ready' | 'error'>('rendering')
  const [png, setPng] = useState<Blob | null>(null)

  useEffect(() => {
    let alive = true
    renderComposite(canvasRef.current!)
      .then(() => { if (alive) setState('ready'); return canvasToBlob(canvasRef.current!, 'image/png') })
      .then(b => alive && setPng(b))
      .catch(() => alive && setState('error'))
    return () => { alive = false }
  }, [doc])

  return (
    <>
      <ResultHead close={close} chip={`${doc.width} × ${doc.height} · PNG`} state={state} />
      <div className="result-body">
        <div className="result-canvas"><canvas ref={canvasRef} className="checker" /></div>
        <div className="result-side">
          <div>
            <div className="lbl">Format</div>
            <div className="fmt-fixed"><b>PNG</b><span>Still overlay</span></div>
            <p className="help note">{FORMAT_INFO.png.note} GIF and MP4 are available when the overlay is a GIF or video.</p>
          </div>
          <button className="btn primary tall" disabled={state !== 'ready'} onClick={() => downloadResult(canvasRef.current!)}><Icon.save />Download PNG</button>
          <button className="btn tall" disabled={state !== 'ready'} onClick={() => copyResult(canvasRef.current!)}><Icon.copy />Copy as PNG</button>
          <LivePanel blob={png} fileName={outputName('png')} />
          <TextList />
          <div className="spacer" />
          <button className="btn ghost tall" onClick={close}>Back to editor</button>
        </div>
      </div>
    </>
  )
}

/** Animated overlay (MP4 / GIF source) → GIF or MP4. */
function AnimatedResult({ close }: { close: () => void }) {
  const doc = useStore(s => s.doc)
  const bg = useStore(s => s.bg)
  const fmtRaw = useStore(s => s.exportFormat)
  const matte = useStore(s => s.gifMatte)
  const { setExportFormat, setGifMatte, showToast } = useStore.getState()
  const fmt: 'gif' | 'mp4' = fmtRaw === 'gif' ? 'gif' : 'mp4'
  const [fps, setFps] = useState(DEFAULT_FPS[fmt])
  const [scale, setScale] = useState(1)
  const [matteDraft, setMatteDraft] = useState(matte)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [rendered, setRendered] = useState<{ blob: Blob; url: string; fmt: 'gif' | 'mp4'; key: string; doc: unknown; bg: unknown } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const posterRef = useRef<HTMLCanvasElement>(null)
  const duration = isAnimated(bg) ? bg.duration : 0

  // Any change to the settings or the project makes the rendered file stale.
  const key = `${fmt}|${fps}|${scale}|${matte}`
  const result = rendered && rendered.key === key && rendered.doc === doc && rendered.bg === bg ? rendered : null
  useEffect(() => () => { if (rendered) URL.revokeObjectURL(rendered.url) }, [rendered])
  useEffect(() => () => { abortRef.current?.abort() }, [])
  useEffect(() => { if (!result) renderComposite(posterRef.current!).catch(() => {}) }, [result, doc])

  const switchFormat = (f: ExportFormat) => { setExportFormat(f); setFps(DEFAULT_FPS[f as 'gif' | 'mp4']) }
  const outW = Math.round(doc.width * scale), outH = Math.round(doc.height * scale)
  const frames = Math.max(1, Math.round(duration * fps))
  const rendering = !!progress

  const render = async () => {
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setError(null)
    setProgress({ done: 0, total: frames })
    try {
      const blob = await exportAnimation({ format: fmt, fps, scale, matte, signal: ctrl.signal, onProgress: (done, total) => setProgress({ done, total }) })
      setRendered({ blob, url: URL.createObjectURL(blob), fmt, key, doc, bg })
    } catch (e) {
      if (!(e instanceof ExportCancelled)) setError(key + '::' + (e instanceof Error ? e.message : 'Export failed.'))
    } finally {
      setProgress(null)
      abortRef.current = null
    }
  }

  const shownError = error && error.startsWith(key + '::') ? error.slice(key.length + 2) : null
  const state = rendering ? 'rendering' : shownError ? 'error' : result ? 'ready' : 'idle'
  const pct = progress ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <>
      <ResultHead close={close} chip={`${outW} × ${outH} · ${FORMAT_INFO[fmt].label} · ${formatTime(duration)}`} state={state}
        labels={{ idle: 'Not rendered yet', rendering: `Rendering… ${pct}%`, ready: `Rendered · ${result ? mb(result.blob.size) : ''}`, error: 'Render failed' }} />
      <div className="result-body">
        <div className="result-canvas">
          {result ? (
            result.fmt === 'gif'
              ? <img className="result-media checker" src={result.url} alt="Rendered GIF" />
              : <video className="result-media" src={result.url} autoPlay loop muted controls playsInline />
          ) : (
            <div className="poster-wrap">
              <canvas ref={posterRef} className="checker" />
              <div className="poster-veil">
                {rendering ? (
                  <div className="render-card">
                    <b>Rendering {FORMAT_INFO[fmt].label}</b>
                    <div className="bar"><i style={{ width: pct + '%' }} /></div>
                    <span className="mono">frame {progress!.done} / {progress!.total}</span>
                    <button className="btn" onClick={() => abortRef.current?.abort()}>Cancel</button>
                  </div>
                ) : (
                  <div className="render-card">
                    <b>{shownError ? 'Something went wrong' : 'Ready to render'}</b>
                    <span>{shownError ?? `${formatTime(duration)} at ${fps} fps · ${frames} frames · ${outW}×${outH}`}</span>
                    <button className="btn primary" onClick={render}>{shownError ? 'Try again' : `Render ${FORMAT_INFO[fmt].label}`}</button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="result-side">
          <div>
            <div className="lbl">Format</div>
            <div className="seg">
              {formatsFor(bg).map(f => <button key={f} disabled={rendering} className={fmt === f ? 'on' : ''} onClick={() => switchFormat(f)}>{FORMAT_INFO[f].label}</button>)}
            </div>
            <p className="help note">{FORMAT_INFO[fmt].note}</p>
          </div>
          <div className="grid2">
            <div>
              <div className="lbl">Frame rate</div>
              <select className="sel-in" value={fps} disabled={rendering} onChange={e => setFps(Number(e.target.value))} aria-label="Frame rate">
                {FPS_OPTIONS[fmt].map(f => <option key={f} value={f}>{f} fps</option>)}
              </select>
            </div>
            <div>
              <div className="lbl">Size</div>
              <select className="sel-in" value={scale} disabled={rendering} onChange={e => setScale(Number(e.target.value))} aria-label="Output size">
                <option value={1}>Full · {doc.width}p</option>
                <option value={0.5}>Half · {Math.round(doc.width / 2)}p</option>
              </select>
            </div>
          </div>
          <div>
            <div className="lbl">{fmt === 'gif' ? 'Edge colour' : 'Fill colour'}</div>
            <label className="swatch">
              <input type="color" value={matteDraft} disabled={rendering} aria-label={fmt === 'gif' ? 'GIF edge colour' : 'MP4 fill colour'}
                onChange={e => setMatteDraft(e.target.value)} onBlur={() => setGifMatte(matteDraft)} />
              <span className="hex">{matteDraft}</span>
              {matteDraft !== matte && <button className="linkbtn apply" onClick={() => setGifMatte(matteDraft)}>Apply</button>}
            </label>
            <p className="help note">{fmt === 'gif' ? 'Soft edges and glows get blended with this colour.' : 'Shown wherever the overlay is transparent.'}</p>
          </div>
          {result ? (
            <button className="btn primary tall" onClick={() => { downloadBlob(result.blob, outputName(result.fmt)); showToast(`${FORMAT_INFO[result.fmt].label} downloaded.`) }}>
              <Icon.save />Download {FORMAT_INFO[result.fmt].label} · {mb(result.blob.size)}
            </button>
          ) : (
            <button className="btn primary tall" disabled={rendering} onClick={render}><Icon.play />{rendering ? `Rendering… ${pct}%` : `Render ${FORMAT_INFO[fmt].label}`}</button>
          )}
          <LivePanel blob={rendered?.blob ?? null} fileName={outputName(rendered?.fmt ?? fmt)} />
          <TextList />
          <div className="spacer" />
          <button className="btn ghost tall" onClick={close}>Back to editor</button>
        </div>
      </div>
    </>
  )
}

type HeadState = 'idle' | 'rendering' | 'ready' | 'error'
function ResultHead({ close, chip, state, labels }: { close: () => void; chip: string; state: HeadState; labels?: Partial<Record<HeadState, string>> }) {
  const text = { idle: '', rendering: 'Rendering…', ready: 'Rendered at full resolution', error: 'Render failed', ...labels }[state]
  return (
    <div className="result-head">
      <button className="btn icon ghost" onClick={close} title="Back to editor (Esc)" aria-label="Back to editor"><Icon.back /></button>
      <h3 id="resultTitle">Final result</h3>
      <span className="chip">{chip}</span>
      <div className="spacer" />
      {text && <span className={'status ' + (state === 'ready' ? '' : state === 'error' ? 'error' : 'pending')}><i />{text}</span>}
    </div>
  )
}

export function ResultModal() {
  const open = useStore(s => s.resultOpen)
  const animated = useStore(s => isAnimated(s.bg))
  const setResultOpen = useStore.getState().setResultOpen
  if (!open) return null
  const close = () => setResultOpen(false)
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="resultTitle" onPointerDown={e => { if (e.target === e.currentTarget) close() }}>
      <div className="result">{animated ? <AnimatedResult close={close} /> : <StillResult close={close} />}</div>
    </div>
  )
}
