import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { ResetMode } from '../types'
import { Icon } from './icons'
import { resetProject, saveProject } from '../lib/actions'

export function ResetDialog() {
  const open = useStore(s => s.resetOpen)
  if (!open) return null
  return <ResetDialogInner />
}

function ResetDialogInner() {
  const bg = useStore(s => s.bg)
  const count = useStore(s => s.doc.layers.length)
  const slides = useStore(s => s.slides.length)
  const setResetOpen = useStore.getState().setResetOpen
  // Default to the least destructive option that actually does something.
  const [mode, setMode] = useState<ResetMode>(bg && count ? 'keep-overlay' : 'blank')
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { cancelRef.current?.focus() }, [])

  const close = () => setResetOpen(false)
  const options: { id: ResetMode; title: string; desc: string; disabled: boolean; preview: React.ReactNode }[] = [
    {
      id: 'keep-overlay',
      title: 'Keep the overlay',
      desc: count ? `Removes all ${count} text and image layer${count === 1 ? '' : 's'}${slides > 1 ? ' of this slide' : ''}. The imported overlay stays. You can undo this.` : 'There are no layers to remove.',
      disabled: !bg || !count,
      preview: <div className="rs-prev overlay"><i className="plate" /><i className="plate r" /></div>,
    },
    {
      id: 'blank',
      title: 'Blank canvas',
      desc: `Removes everything, including the overlay image${slides > 1 ? ` and all ${slides} slides and your transitions` : ''}. You start from the import screen. This can't be undone.`,
      disabled: !bg && !count,
      preview: <div className="rs-prev blank"><Icon.upload /></div>,
    },
  ]

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="resetTitle" onPointerDown={e => { if (e.target === e.currentTarget) close() }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <div className="dialog">
        <div className="dialog-head">
          <h3 id="resetTitle">Reset project</h3>
          <p>Choose what to clear.</p>
        </div>
        <div className="rs-options" role="radiogroup" aria-label="Reset mode">
          {options.map(o => (
            <button key={o.id} role="radio" aria-checked={mode === o.id} disabled={o.disabled}
              className={'rs-card' + (mode === o.id ? ' on' : '') + (o.id === 'blank' ? ' danger' : '')}
              onClick={() => setMode(o.id)}>
              {o.preview}
              <span className="rs-radio" />
              <b>{o.title}</b>
              <span className="rs-desc">{o.desc}</span>
            </button>
          ))}
        </div>
        {mode === 'blank' && (
          <div className="warn"><Icon.warn /><span>Want to keep this work? <button className="linkbtn" onClick={saveProject}>Save it as a .lyro project</button> before resetting.</span></div>
        )}
        <div className="dialog-foot">
          <button ref={cancelRef} className="btn" onClick={close}>Cancel</button>
          <button className={'btn ' + (mode === 'blank' ? 'danger-solid' : 'primary')} onClick={() => resetProject(mode)}>
            <Icon.trash />{mode === 'blank' ? 'Clear everything' : 'Remove layers'}
          </button>
        </div>
      </div>
    </div>
  )
}
