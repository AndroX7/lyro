import { useEffect, useRef, useState } from 'react'
import { liveAvailable, replayLive, setLive, useLive } from '../lib/liveScene'
import { outputName, useStore } from '../store'
import { hasAnimations } from '../lib/anim'
import { CopyRow } from './CopyRow'
import { Icon } from './icons'
import { ControlDialog } from './ControlDialog'

const STATUS_LABEL = { off: 'Off', syncing: 'Updating…', live: 'Live', error: 'Error' } as const

/** Top-bar toggle for live mode, with the OBS link in a popover. */
export function LiveButton() {
  const { on, status, links, error } = useLive()
  const [open, setOpen] = useState(false)
  const [control, setControl] = useState(false)
  const outputs = useStore(s => s.outputs)
  const slides = useStore(s => s.slides.filter(x => x.role === 'slide').length)
  // the main link first, then the project's other links (each once it is published)
  const shown = ['', ...outputs.map(o => o.id)].filter(o => links[o])
  const many = shown.length > 1
  const animated = useStore(s => hasAnimations(s.doc))
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  if (!liveAvailable) return null
  return (
    <div className="menu-wrap" ref={ref}>
      {control && <ControlDialog onClose={() => setControl(false)} />}
      <button className={'btn live-btn ' + status} onClick={() => { if (!on) setLive(true); setOpen(o => !on || !o) }} aria-expanded={open} title="Live updates for OBS">
        <i />{on ? STATUS_LABEL[status] : 'Go live'}
      </button>
      {open && (
        <div className="menu live-pop" role="dialog" aria-label="Live mode">
          <div className="eyebrow">{many ? 'Live links for OBS' : 'Live link for OBS'}</div>
          {shown.length ? shown.map(o => <CopyRow key={o} label={many ? outputName(outputs, o) : 'Browser Source'} hint={many ? 'its own slides, one Browser Source each' : 'one link, always current'} url={links[o].page} />)
            : <p className="help note">{status === 'error' ? '' : 'Publishing…'}</p>}
          {error && <p className="help note live-err">{error}</p>}
          <p className="help note">Every change shows up in OBS within a second. Renaming the project gives a new link.{slides > 1 && (many ? ' Each link shows its slide on air; switch with Take in the Slides list.' : ' The link shows the slide on air; switch with Take under the canvas.')}</p>
          {shown.map(o => <CopyRow key={o} label={many ? `Control · ${outputName(outputs, o)}` : 'Control page'} hint="switch slides from any device" url={`${location.origin}/control/${links[o].id}`} />)}
          <button className="btn tall" onClick={() => { setControl(true); setOpen(false) }} disabled={!shown.length}><Icon.users />Operators, Stream Deck & slide links…</button>
          {animated && <>
            <button className="btn tall" onClick={replayLive} disabled={!on || !shown.length}>Replay animations in OBS{slides > 1 ? (many ? ' (slides on air)' : ' (slide on air)') : ''}</button>
            <p className="help note">Animations play when OBS loads the source (also when the scene becomes active, if "Refresh browser when scene becomes active" is on).</p>
          </>}
          <button className="btn tall" onClick={() => { setLive(false); setOpen(false) }} disabled={!on}>Stop live updates</button>
        </div>
      )}
    </div>
  )
}
