import { useEffect, useRef, useState } from 'react'
import { liveAvailable, replayLive, setLive, useLive } from '../lib/liveScene'
import { useStore } from '../store'
import { hasAnimations } from '../lib/anim'
import { CopyRow } from './CopyRow'
import { Icon } from './icons'
import { ControlDialog } from './ControlDialog'

const STATUS_LABEL = { off: 'Off', syncing: 'Updating…', live: 'Live', error: 'Error' } as const

/** Top-bar toggle for live mode, with the OBS link in a popover. */
export function LiveButton() {
  const { on, status, page, error } = useLive()
  const [open, setOpen] = useState(false)
  const [control, setControl] = useState(false)
  const id = useLive(s => s.id)
  const slides = useStore(s => s.slides.filter(x => x.role === 'slide').length)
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
          <div className="eyebrow">Live link for OBS</div>
          {page ? <CopyRow label="Browser Source" hint="one link, always current" url={page} />
            : <p className="help note">{status === 'error' ? '' : 'Publishing…'}</p>}
          {error && <p className="help note live-err">{error}</p>}
          <p className="help note">Every change shows up in OBS within a second. Renaming the project gives a new link.{slides > 1 && ' The link shows the slide on air; switch with Take under the canvas.'}</p>
          {id && <CopyRow label="Control page" hint="switch slides from any device" url={`${location.origin}/control/${id}`} />}
          <button className="btn tall" onClick={() => { setControl(true); setOpen(false) }} disabled={!id}><Icon.users />Operators, Stream Deck & slide links…</button>
          {animated && <>
            <button className="btn tall" onClick={replayLive} disabled={!on || !page}>Replay animations in OBS{slides > 1 ? ' (slide on air)' : ''}</button>
            <p className="help note">Animations play when OBS loads the source (also when the scene becomes active, if "Refresh browser when scene becomes active" is on).</p>
          </>}
          <button className="btn tall" onClick={() => { setLive(false); setOpen(false) }} disabled={!on}>Stop live updates</button>
        </div>
      )}
    </div>
  )
}
