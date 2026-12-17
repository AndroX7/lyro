import { useEffect, useState } from 'react'
import { outputName, outputOf, useAllSlides, useStore } from '../store'
import { Icon } from './icons'
import { CopyRow } from './CopyRow'
import { addOperator, clearControlToken, getControlToken, listOperators, removeOperator, rotateControlToken, useLive, type Operator } from '../lib/liveScene'

/**
 * Who can switch slides on this link: operators (their own accounts, added by username), the
 * /control page, single-slide OBS links, and a secret key for Stream Deck / HTTP. A project with
 * several live links shows one link at a time (each has its own operators and key).
 */
export function ControlDialog({ onClose }: { onClose: () => void }) {
  const links = useLive(s => s.links)
  const outputs = useStore(s => s.outputs)
  const shown = ['', ...outputs.map(o => o.id)].filter(o => links[o])
  const [picked, setPicked] = useState('')
  const output = shown.includes(picked) ? picked : shown[0] ?? ''
  const id = links[output]?.id ?? null
  const page = links[output]?.page ?? null
  const slides = useAllSlides().filter(x => x.role === 'slide' && outputOf(outputs, x) === output)
  const transitions = useStore(s => s.transitions)
  const [ops, setOps] = useState<Operator[] | null>(null)
  const [name, setName] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    if (!id) return
    listOperators(id).then(setOps, e => setErr(e.message))
    getControlToken(id).then(setToken, () => setToken(null))
  }, [id])

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null)
    try { await fn() } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work.') } finally { setBusy(false) }
  }

  const origin = location.origin
  const takeUrl = token && id ? `${origin}/api/take?id=${id}&key=${token}&slide=1` : null

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ctlTitle" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <div className="dialog wide ctl-dialog scroll">
        <div className="dialog-head tr-head">
          <div><h3 id="ctlTitle">Operators & control</h3><p>Switch slides from another device, by other people, or from a Stream Deck.</p></div>
          <button className="btn icon ghost tr-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        {shown.length > 1 && (
          <div className="seg ctl-links" role="tablist" aria-label="Live link">
            {shown.map(o => <button key={o} role="tab" aria-selected={o === output} className={o === output ? 'on' : ''} onClick={() => { setPicked(o); setOps(null); setToken(undefined); setErr(null) }}>{outputName(outputs, o)}</button>)}
          </div>
        )}
        {!id ? <p className="help note">Publishing… the link appears in a moment.</p> : <>
          <div className="ctl-sec">
            <div className="eyebrow">Control page</div>
            <CopyRow label="Switcher" hint="phone, tablet or an OBS Custom Browser Dock" url={`${origin}/control/${id}`} />
            <p className="help sub">Shows every slide with a Take button and a live preview. Owners and operators log in with their own account.</p>
          </div>

          <div className="ctl-sec">
            <div className="eyebrow">Operators</div>
            {ops == null ? <p className="help sub">Loading…</p> : ops.length === 0 ? <p className="help sub">No operators yet. Only you can take slides.</p> : (
              <ul className="ctl-ops">
                {ops.map(o => (
                  <li key={o.user_id}><Icon.users /><b>{o.username}</b><span className="dim">can take slides</span>
                    <button className="btn icon ghost" disabled={busy} onClick={() => run(async () => setOps(await removeOperator(id, o.user_id)))} aria-label={`Remove ${o.username}`} title="Remove"><Icon.trash /></button>
                  </li>
                ))}
              </ul>
            )}
            <form className="ctl-add" onSubmit={e => { e.preventDefault(); if (name.trim()) void run(async () => { setOps(await addOperator(id, name.trim())); setName('') }) }}>
              <input className="in" placeholder="Username (or email)" value={name} onChange={e => setName(e.target.value)} autoCapitalize="none" spellCheck={false} aria-label="Operator username" />
              <button className="btn primary" disabled={busy || !name.trim()}>Add operator</button>
            </form>
            <p className="help sub">Operators need an account (Supabase → Authentication → Add user). They can put slides on air and pick transitions, but can't edit the design.</p>
          </div>

          <div className="ctl-sec">
            <div className="eyebrow">One slide per Browser Source</div>
            <p className="help sub">These links always show one slide and ignore takes (handy for a second source).</p>
            {page && slides.slice(0, 9).map((x, i) => <CopyRow key={x.id} label={x.doc.name} hint={`slide ${i + 1}`} url={`${page}?slide=${i + 1}`} />)}
          </div>

          <div className="ctl-sec">
            <div className="eyebrow">Stream Deck / HTTP</div>
            {token === undefined ? <p className="help sub">Loading…</p> : !token ? <>
              <p className="help sub">A secret key lets a Stream Deck ("Website" / "Open URL" action, Bitfocus Companion…) take slides without logging in.</p>
              <button className="btn" disabled={busy} onClick={() => run(async () => setToken(await rotateControlToken(id)))}>Create key</button>
            </> : <>
              <CopyRow label="Take URL" hint="change slide=… per button" url={takeUrl!} />
              <p className="help sub">
                <code>slide</code> takes a number (1 = first slide), the slide's name, or <code>next</code> / <code>prev</code>.
                Add <code>&amp;transition=</code>{transitions.slice(0, 3).map(t => <code key={t.id}>{t.id}</code>).reduce<React.ReactNode[]>((a, c, i) => (i ? [...a, ' / ', c] : [c]), [])} to pick a transition.
                Anyone with this URL can switch slides: keep it private.
              </p>
              <div className="mini-btns">
                <button className="btn" disabled={busy} onClick={() => { if (confirm('Make a new key? Buttons using the old one stop working.')) void run(async () => setToken(await rotateControlToken(id))) }}>New key</button>
                <button className="btn danger" disabled={busy} onClick={() => run(async () => setToken(await clearControlToken(id)))}>Turn off</button>
              </div>
            </>}
          </div>
          {err && <p className="help note live-err" role="alert">{err}</p>}
        </>}
      </div>
    </div>
  )
}
