import { useStore } from '../store'
import { Icon } from './icons'

/** Read-only URL field with a copy button. */
export function CopyRow({ label, hint, url }: { label: string; hint: string; url: string }) {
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
