import { useEffect, useMemo, useState } from 'react'
import { DISCORD_USERNAME, DISCORD_USER_ID, discordUrl } from '../site/discord'

const PLATFORMS = ['OBS Studio', 'TikTok LIVE Studio', 'Streamlabs', 'Other'] as const

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

/** Request-access dialog: builds a DM for Discord, copies it and opens Discord. */
export function RequestAccess({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('')
  const [platforms, setPlatforms] = useState<string[]>(['OBS Studio'])
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState<'msg' | 'user' | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose])

  const message = useMemo(() => [
    `Hi! I'd like access to Lyro.`,
    `Name / channel: ${name.trim() || '…'}`,
    `I stream with: ${platforms.join(', ') || '…'}`,
    note.trim() ? `Note: ${note.trim()}` : '',
  ].filter(Boolean).join('\n'), [name, platforms, note])

  const flash = (k: 'msg' | 'user') => { setCopied(k); setTimeout(() => setCopied(c => (c === k ? null : c)), 2200) }
  const send = async () => {
    await copy(message)
    flash('msg')
    window.open(discordUrl(), '_blank', 'noopener')
  }
  const toggle = (p: string) => setPlatforms(ps => (ps.includes(p) ? ps.filter(x => x !== p) : [...ps, p]))

  return (
    <div className="ra-back" onPointerDown={onClose}>
      <div className="ra" role="dialog" aria-modal="true" aria-labelledby="ra-title" onPointerDown={e => e.stopPropagation()}>
        <button className="ra-x" onClick={onClose} aria-label="Close">×</button>
        <div className="ra-head">
          <span className="ra-ico"><svg viewBox="0 0 24 24"><path d="M19.3 5.3A17 17 0 0 0 15 4l-.5 1a15 15 0 0 0-5 0L9 4a17 17 0 0 0-4.3 1.3C2 9.4 1.3 13.4 1.6 17.3A17 17 0 0 0 6.9 20l1.1-1.7a11 11 0 0 1-1.7-.8l.4-.3a12 12 0 0 0 10.6 0l.4.3-1.7.8L17.1 20a17 17 0 0 0 5.3-2.7c.4-4.5-.7-8.5-3.1-12zM8.5 15c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1zm7 0c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1z" /></svg></span>
          <div>
            <h2 id="ra-title">Request access</h2>
            <p>Lyro is invite-only for now. Send a DM on Discord and you'll get your own username and password.</p>
          </div>
        </div>

        <div className="ra-grid">
          <div className="ra-form">
            <label className="ra-field"><span>Your name or channel</span>
              <input autoFocus value={name} maxLength={60} placeholder="e.g. NovaPlays" onChange={e => setName(e.target.value)} />
            </label>
            <div className="ra-field"><span>Where do you stream?</span>
              <div className="ra-chips">
                {PLATFORMS.map(p => <button key={p} className={platforms.includes(p) ? 'on' : ''} aria-pressed={platforms.includes(p)} onClick={() => toggle(p)}>{p}</button>)}
              </div>
            </div>
            <label className="ra-field"><span>Anything else? <em>(optional)</em></span>
              <textarea value={note} maxLength={280} rows={3} placeholder="What will you use Lyro for?" onChange={e => setNote(e.target.value)} />
            </label>
          </div>
          <div className="ra-preview">
            <span className="ra-preview-h">Your DM to <b>@{DISCORD_USERNAME}</b></span>
            <div className="ra-bubble">
              <span className="ra-avatar">{(name.trim()[0] ?? '?').toUpperCase()}</span>
              <div><b>{name.trim() || 'You'}</b><span className="ra-time">Today</span><p>{message}</p></div>
            </div>
          </div>
        </div>

        <ol className="ra-steps">
          <li><b>1</b>Copy the message and open Discord</li>
          <li><b>2</b>{DISCORD_USER_ID ? 'Message ' : 'Add friend '}<code>{DISCORD_USERNAME}</code></li>
          <li><b>3</b>Paste and send. You'll get a login back</li>
        </ol>

        <div className="ra-actions">
          <button className="ra-user" onClick={async () => { await copy(DISCORD_USERNAME); flash('user') }}>
            <code>@{DISCORD_USERNAME}</code><span>{copied === 'user' ? 'Copied ✓' : 'Copy username'}</span>
          </button>
          <button className="l-btn primary" onClick={send}>{copied === 'msg' ? 'Copied ✓ Opening Discord…' : 'Copy message & open Discord'}<span>↗</span></button>
        </div>
      </div>
    </div>
  )
}
