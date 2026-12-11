import { useCallback, useEffect, useRef, useState } from 'react'
import { initAuth, logout, useAuth, usernameOf } from '../lib/auth'
import { liveChannel, supabase } from '../lib/supabase'
import { createPlayer, type PlayerState } from '../lib/deckPlayer'
import { airSlides } from '../lib/scene'
import { LoginScreen } from '../components/LoginScreen'
import { Icon } from '../components/icons'

/**
 * /control/<id>: the slide switcher for the link's owner and its operators (phone, tablet, or an
 * OBS Custom Browser Dock). A program monitor plays exactly what OBS shows; tap a slide to take it.
 * /control without an id lists the links this account can switch.
 */

const linkId = /^\/control\/([\w-]+)/.exec(location.pathname)?.[1] ?? null
const PREF = 'lyro.control'

interface Prefs { tapToTake: boolean; muted: boolean }
function readPrefs(): Prefs {
  try { return { tapToTake: true, muted: true, ...JSON.parse(localStorage.getItem(PREF) ?? '{}') } } catch { return { tapToTake: true, muted: true } }
}
function savePrefs(p: Prefs) { try { localStorage.setItem(PREF, JSON.stringify(p)) } catch { /* private mode */ } }

export function Control() {
  const auth = useAuth(s => s.status)
  useEffect(() => { void initAuth() }, [])
  if (!supabase) return <div className="boot">The switcher needs Supabase (live links).</div>
  if (auth === 'loading') return <div className="boot">Loading…</div>
  if (auth === 'signed-out') return <LoginScreen />
  return linkId ? <Switcher id={linkId} /> : <LinkList />
}

function Header({ title, children }: { title: string; children?: React.ReactNode }) {
  const user = useAuth(s => s.user)
  return (
    <header className="ctl-top">
      <a className="brand" href="/control"><div className="brand-mark">L</div><span className="hide-sm">Lyro</span></a>
      <div className="ctl-title">{title}</div>
      <div className="spacer" />
      {children}
      <button className="btn ghost" onClick={() => void logout()} title={`Logged in as ${usernameOf(user)}`}><Icon.logout /><span className="hide-sm">{usernameOf(user)}</span></button>
    </header>
  )
}

interface LinkRow { id: string; name: string; owner_name: string; is_owner: boolean; scene_at: string | null }

function LinkList() {
  const [rows, setRows] = useState<LinkRow[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    supabase!.rpc('my_links').then(({ data, error }) => {
      if (error) setErr(/does not exist|schema cache/i.test(error.message) ? 'The database needs supabase/migrations/0005_slides.sql.' : error.message)
      else setRows(data as LinkRow[])
    })
  }, [])
  return (
    <div className="ctl-page">
      <Header title="Switcher" />
      <main className="ctl-main">
        <h2 className="ctl-h">Your live links</h2>
        {err && <p className="live-err">{err}</p>}
        {rows == null && !err && <p className="help">Loading…</p>}
        {rows?.length === 0 && <p className="help">Nothing to switch yet. Go live from the editor, or ask an owner to add you as an operator.</p>}
        <div className="ctl-links">
          {rows?.map(r => (
            <a key={r.id} className="ctl-link" href={`/control/${r.id}`}>
              <b>{r.name}</b>
              <span className="dim">{r.is_owner ? 'Yours' : `Operator for ${r.owner_name}`}</span>
            </a>
          ))}
        </div>
      </main>
    </div>
  )
}

type PlayerApi = ReturnType<typeof createPlayer>

function Switcher({ id }: { id: string }) {
  const [access, setAccess] = useState<'checking' | 'ok' | 'denied' | 'missing'>('checking')
  const [state, setState] = useState<PlayerState>({ deck: null, take: null, onAir: null, transitioning: false })
  const [prefs, setPrefsState] = useState(readPrefs)
  const [picked, setPicked] = useState<string | null>(null)
  const [transition, setTransition] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const monitor = useRef<HTMLDivElement>(null)
  const player = useRef<PlayerApi | null>(null)
  const setPrefs = (p: Partial<Prefs>) => setPrefsState(cur => { const n = { ...cur, ...p }; savePrefs(n); return n })

  useEffect(() => {
    supabase!.rpc('control_link', { p_id: id }).then(({ error }) => {
      if (!error) return setAccess('ok')
      setAccess(/does not exist|schema cache/i.test(error.message) ? 'missing' : 'denied')
    })
  }, [id])

  useEffect(() => {
    if (access !== 'ok' || !monitor.current) return
    const box = monitor.current
    const p = createPlayer({
      id, muted: readPrefs().muted, onState: setState,
      mount: el => { el.className = 'ctl-out'; box.replaceChildren(el) },
    })
    player.current = p
    return () => { p.destroy(); player.current = null }
  }, [access, id])

  useEffect(() => { player.current?.setMuted(prefs.muted) }, [prefs.muted])

  const deck = state.deck
  const slides = deck ? airSlides(deck) : []
  const onAirName = slides.find(x => x.id === state.onAir)?.doc.name

  const doTake = useCallback(async (slide: string) => {
    setPending(slide)
    setErr(null)
    const { error } = await supabase!.rpc('take_slide', { p_id: id, p_slide: slide, p_transition: transition })
    setPending(null)
    if (error) return setErr(error.message)
    // fallback ping for players that can't join the private channel: they re-read the link
    void supabase!.channel(liveChannel(id)).httpSend('update', {}).catch(() => {})
    setPicked(null)
    // a transition picked here is for that take only: back to each slide's own
    setTransition(null)
  }, [id, transition])

  const press = (slide: string) => {
    if (prefs.tapToTake) void doTake(slide)
    else setPicked(p => (p === slide ? null : slide))
  }

  // 1–9 pick / take a slide, Enter takes the picked one
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return
      if (/^[1-9]$/.test(e.key)) { const x = slides[Number(e.key) - 1]; if (x) press(x.id) }
      if (e.key === 'Enter' && picked) void doTake(picked)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (access === 'checking') return <div className="boot">Loading…</div>
  if (access !== 'ok') {
    return (
      <div className="ctl-page">
        <Header title="Switcher" />
        <main className="ctl-main">
          <p className="live-err">{access === 'missing' ? 'The database needs supabase/migrations/0005_slides.sql.' : 'You can\'t switch this link. Ask its owner to add you as an operator.'}</p>
          <a className="btn" href="/control">Your links</a>
        </main>
      </div>
    )
  }

  return (
    <div className="ctl-page">
      <Header title={deck?.name ?? 'Loading…'}>
        <button className={'btn ghost' + (prefs.muted ? '' : ' on')} onClick={() => setPrefs({ muted: !prefs.muted })} title={prefs.muted ? 'Play transition sounds here' : 'Mute transition sounds here'} aria-pressed={!prefs.muted}>
          {prefs.muted ? <Icon.mute /> : <Icon.volume />}
        </button>
      </Header>
      <main className="ctl-main">
        <section className="ctl-program">
          <div className="ctl-monitor checker" ref={monitor} />
          <div className="ctl-status">
            <span className={'sb-onair' + (state.onAir ? ' on' : '')}><i />{onAirName ? <>On air: <b>{onAirName}</b></> : 'Nothing on air'}</span>
            {state.transitioning && <span className="pill auto">Transition…</span>}
            {state.take?.by && <span className="dim">by {state.take.by}</span>}
          </div>
        </section>

        <section className="ctl-controls">
          <div className="ctl-row">
            <span className="eyebrow" title="For the next take only">Next take</span>
            <div className="ctl-chips">
              <button className={'chip-btn' + (transition == null ? ' on' : '')} onClick={() => setTransition(null)} title="Each slide's own transitions (on start / on end), else the project default">Slide's own</button>
              {deck?.transitions.map(t => (
                <button key={t.id} className={'chip-btn' + (transition === t.id ? ' on' : '')} onClick={() => setTransition(t.id)}>{t.name}</button>
              ))}
            </div>
          </div>
          <div className="ctl-row">
            <span className="eyebrow">Mode</span>
            <div className="seg ctl-mode">
              <button className={prefs.tapToTake ? 'on' : ''} onClick={() => { setPrefs({ tapToTake: true }); setPicked(null) }}>Tap to take</button>
              <button className={prefs.tapToTake ? '' : 'on'} onClick={() => setPrefs({ tapToTake: false })}>Pick, then Take</button>
            </div>
          </div>
          {err && <p className="live-err" role="alert">{err}</p>}
        </section>

        <section className="ctl-grid">
          {slides.map((x, i) => (
            <button key={x.id} className={'ctl-tile' + (x.id === state.onAir ? ' onair' : '') + (x.id === picked ? ' picked' : '') + (x.id === pending ? ' pending' : '')}
              onClick={() => press(x.id)} disabled={!!pending}>
              <SlideThumb player={player} slideId={x.id} doc={x.doc} />
              <span className="ctl-tile-meta">
                {i < 9 && <kbd>{i + 1}</kbd>}
                <b>{x.doc.name}</b>
                {x.id === state.onAir && <span className="sb-badge air">ON AIR</span>}
              </span>
              <span className="dim ctl-tin" title="This slide's transitions: on start / on end">
                ▶ {x.transIn ? deck?.transitions.find(t => t.id === x.transIn)?.name ?? 'default' : 'default'} · ■ {x.transOut ? deck?.transitions.find(t => t.id === x.transOut)?.name ?? '—' : '—'}
              </span>
            </button>
          ))}
        </section>
        {!prefs.tapToTake && (
          <div className="ctl-takebar">
            <button className="btn primary ctl-take" disabled={!picked || !!pending} onClick={() => picked && void doTake(picked)}>
              <Icon.play />{picked ? `Take “${slides.find(x => x.id === picked)?.doc.name}”` : 'Pick a slide'}
            </button>
          </div>
        )}
      </main>
    </div>
  )
}

/** A still of a slide, drawn by the player that already loaded it (redrawn when the design changes). */
function SlideThumb({ player, slideId, doc }: { player: React.RefObject<PlayerApi | null>; slideId: string; doc: unknown }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let alive = true
    const tryDraw = async (n = 0) => {
      if (!alive || !ref.current) return
      const ok = await player.current?.drawThumb(slideId, ref.current)
      if (!ok && n < 20) setTimeout(() => void tryDraw(n + 1), 300)
    }
    void tryDraw()
    return () => { alive = false }
  }, [player, slideId, doc])
  return <canvas ref={ref} width={320} height={180} />
}
