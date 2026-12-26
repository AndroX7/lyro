import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { Icon } from './icons'
import { LiveButton } from './LiveButton'
import { loginRequired, logout, useAuth, usernameOf } from '../lib/auth'
import { setLive, useLive } from '../lib/liveScene'
import { startBlank, pickAndImportBackground, pickAndOpenProject, saveProject } from '../lib/actions'

const SAVE_LABEL = { idle: '', saving: 'Saving…', saved: 'Saved on this device', error: 'Autosave failed' } as const

export function TopBar() {
  const name = useStore(s => s.deckName)
  const hasBg = useStore(s => !!s.bg)
    const size = useStore(s => `${s.doc.width} × ${s.doc.height}`)
  const canUndo = useStore(s => s.past.length > 0 || s.doc !== s.committedDoc)
  const canRedo = useStore(s => s.future.length > 0)
  const save = useStore(s => s.save)
  const canReset = useStore(s => !!s.bg || s.doc.layers.length > 0)
  const { setDeckName, undo, redo, setResultOpen, setResetOpen } = useStore.getState()
  const user = useAuth(s => s.user)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const close = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [menu])

  const run = (fn: () => unknown) => () => { setMenu(false); fn() }

  return (
    <header className="topbar">
      <div className="brand"><div className="brand-mark">L</div>Lyro</div>
      <div className="vsep" />
      <input className="docname" value={name} aria-label="Project name" title="Project name (names the OBS link and saved files)" onChange={e => setDeckName(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
      <span className="chip">{hasBg ? size : 'No image'}</span>
      {save !== 'idle' && <span className={'savestate ' + save}><i />{SAVE_LABEL[save]}</span>}
      <div className="spacer" />
      <button className="btn icon ghost" disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon.undo /></button>
      <button className="btn icon ghost" disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon.redo /></button>
      <button className="btn ghost" disabled={!canReset} onClick={() => setResetOpen(true)} title="Reset the project: remove the layers, or start over with a blank canvas"><Icon.reset />Reset</button>
      <div className="vsep hide-sm" />
      <div className="menu-wrap" ref={menuRef}>
        <button className="btn" onClick={() => setMenu(m => !m)} aria-expanded={menu} aria-haspopup="menu"><Icon.file />File<Icon.chevron /></button>
        {menu && (
          <div className="menu" role="menu">
            <div className="menu-label">Project</div>
            <button role="menuitem" onClick={run(pickAndOpenProject)}><Icon.folder />Open project…<span className="hint">Ctrl O</span></button>
            <button role="menuitem" onClick={run(saveProject)}><Icon.save />Save project<span className="hint">Ctrl S</span></button>
            <button role="menuitem" disabled={!canReset} onClick={run(() => setResetOpen(true))}><Icon.reset />New / reset project…</button>
            <div className="menu-sep" />
            <div className="menu-label">Canvas</div>
            <button role="menuitem" onClick={run(pickAndImportBackground)}><Icon.image />{hasBg ? 'Replace background…' : 'Import overlay image…'}</button>
            {!hasBg && <button role="menuitem" onClick={run(() => startBlank(1920, 1080))}><Icon.file />Start blank canvas<span className="hint">1920×1080</span></button>}
            {loginRequired && user && <>
              <div className="menu-sep" />
              <div className="menu-user">Logged in as <b>{usernameOf(user)}</b></div>
              <button role="menuitem" onClick={run(async () => { setLive(false); await logout() })}><Icon.logout />Log out</button>
            </>}
          </div>
        )}
      </div>
      <a className="btn ghost" href="/docs" target="_blank" rel="noopener" title="How to use every feature (opens in a new tab)"><Icon.book /><span className="hide-sm">Docs</span></a>
      <LiveButton />
      <button className="btn primary" disabled={!hasBg} onClick={() => setResultOpen(true)} title="View result (Ctrl+E)"><Icon.eye />View result</button>
      <AccountMenu />
    </header>
  )
}

/** Who is logged in, with Log out (live mode is turned off first, so OBS is left on its last frame). */
function AccountMenu() {
  const user = useAuth(s => s.user)
  const live = useLive(s => s.on)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  // shown whenever the app has logins (the name fills in once the session is read)
  if (!loginRequired) return null
  const name = usernameOf(user) || 'Account'
  const out = async () => {
    if (live && !confirm('You are live. Logging out turns live mode off. Log out?')) return
    setBusy(true)
    setLive(false)
    await logout()
    setBusy(false)
    setOpen(false)
  }
  return (
    <div className="menu-wrap account" ref={ref}>
      <button className="btn ghost account-btn" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="menu" title={`Logged in as ${name}`}>
        <span className="avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase() || '?'}</span>
        <span className="hide-sm">{name}</span>
      </button>
      {open && (
        <div className="menu" role="menu">
          {user && <><div className="menu-user">Logged in as <b>{name}</b></div><div className="menu-sep" /></>}
          <button role="menuitem" disabled={busy} onClick={() => void out()}><Icon.logout />{busy ? 'Logging out…' : 'Log out'}</button>
        </div>
      )}
    </div>
  )
}
