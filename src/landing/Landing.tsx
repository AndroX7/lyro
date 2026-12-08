import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Backdrop } from '../site/Backdrop'
import { useCountUp, useReveal } from '../site/hooks'
import { DISCORD_USERNAME } from '../site/discord'
import { StudioScene } from './StudioScene'
import { THEMES, type Theme } from './themes'
import { RequestAccess } from './RequestAccess'

const NAV = [['features', 'Features'], ['how', 'How it works'], ['platforms', 'Platforms']] as const

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/** A card that tilts towards the pointer with a soft spotlight. */
function Tilt({ children, className = '', href }: { children: ReactNode; className?: string; href?: string }) {
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
    const s = e.currentTarget.style
    s.setProperty('--rx', `${((0.5 - y) * 8).toFixed(2)}deg`)
    s.setProperty('--ry', `${((x - 0.5) * 10).toFixed(2)}deg`)
    s.setProperty('--mx', `${(x * 100).toFixed(1)}%`)
    s.setProperty('--my', `${(y * 100).toFixed(1)}%`)
  }
  const leave = (e: React.PointerEvent<HTMLElement>) => { e.currentTarget.style.setProperty('--rx', '0deg'); e.currentTarget.style.setProperty('--ry', '0deg') }
  return href
    ? <a className={'tilt-card ' + className} href={href} onPointerMove={move} onPointerLeave={leave}>{children}</a>
    : <div className={'tilt-card ' + className} onPointerMove={move} onPointerLeave={leave}>{children}</div>
}

function Stat({ to, prefix = '', suffix = '', label, digits = 0 }: { to: number; prefix?: string; suffix?: string; label: string; digits?: number }) {
  const [ref, v] = useCountUp(to)
  return (
    <div className="stat reveal">
      <b ref={ref as React.RefObject<HTMLElement & HTMLDivElement>}>{prefix}{v.toFixed(digits)}{suffix}</b>
      <span>{label}</span>
    </div>
  )
}

/* ---------- feature visuals (pure CSS so the page stays light) ---------- */

function TypingViz() {
  return (
    <div className="viz-type">
      <div className="vt-editor"><span className="vt-lbl">Replace</span><div className="vt-field"><span className="vt-text">GRAND FINALS</span><i /></div></div>
      <div className="vt-wire"><i /><i /><i /></div>
      <div className="vt-obs"><span className="vt-lbl">On stream</span><div className="vt-screen"><span className="vt-text">GRAND FINALS</span></div></div>
    </div>
  )
}

const VIZ: Record<string, ReactNode> = {
  frames: <div className="viz-frame"><div className="vf-shape"><i /></div></div>,
  key: <div className="viz-key"><div className="vk-pic"><i /></div><div className="vk-wipe" /></div>,
  anim: <div className="viz-anim">{[0, 1, 2, 3].map(i => <div key={i} className="va-row"><i style={{ ['--d' as string]: i }} /></div>)}<div className="va-head" /></div>,
  tpl: <div className="viz-tpl"><div /><div /><div /></div>,
  export: <div className="viz-export">{['PNG', 'GIF', 'MP4'].map((f, i) => <span key={f} style={{ ['--i' as string]: i }}>{f}</span>)}<em>● live link</em></div>,
}

const FEATURES: { id: string; doc: string; title: string; text: string; wide?: boolean; full?: boolean }[] = [
  { id: 'type', doc: 'text', title: 'Live text that types itself onto your stream', text: 'Change a score, a name or the song title. It shows up in OBS and TikTok LIVE Studio in under half a second.', wide: true },
  { id: 'frames', doc: 'frames', title: 'Frames', text: 'Drop any photo: it fills the circle, hexagon or diamond and crops itself.' },
  { id: 'key', doc: 'green-screen', title: 'Green screen, gone', text: 'OBS-grade chroma key on images, GIFs and videos.' },
  { id: 'anim', doc: 'animations', title: 'Animations & loops', text: 'Ten entrances with timing, staggers and GIF-style loops.' },
  { id: 'tpl', doc: 'templates', title: 'Templates', text: 'Save a lower third once, drop it back at the same spot anywhere.' },
  { id: 'export', doc: 'export', title: 'Export or go live', text: 'PNG, GIF or MP4 straight from the browser, or one live URL that never changes and updates as you type.', full: true },
]

const STEPS = [
  { n: '01', title: 'Design', text: 'Import your overlay (PNG, GIF, MP4) or start a blank 16:9 or 9:16 canvas. Add text, frames and images, then animate them.' },
  { n: '02', title: 'Go live', text: 'Press Go live and copy one URL. Add it as a Browser Source in OBS or a Link source in TikTok LIVE Studio.' },
  { n: '03', title: 'Edit on air', text: 'Keep typing. Every change reaches your stream in under half a second, with animations, transparency and moving backgrounds intact.' },
]

export function Landing() {
  const [title, setTitle] = useState('Ranked Night')
  const [sub, setSub] = useState('live now · come say hi')
  const [theme, setTheme] = useState<Theme>('neon')
  const [replay, setReplay] = useState(0)
  const [access, setAccess] = useState(() => location.hash === '#request-access')
  const [scrolled, setScrolled] = useState(false)
  const [menu, setMenu] = useState(false)
  useReveal()

  useEffect(() => {
    const onScroll = () => setScrolled(scrollY > 24)
    onScroll()
    addEventListener('scroll', onScroll, { passive: true })
    const onHash = () => { if (location.hash === '#request-access') setAccess(true) }
    addEventListener('hashchange', onHash)
    return () => { removeEventListener('scroll', onScroll); removeEventListener('hashchange', onHash) }
  }, [])

  const openAccess = () => { setMenu(false); setAccess(true); history.replaceState(null, '', '#request-access') }
  const closeAccess = useCallback(() => { setAccess(false); history.replaceState(null, '', location.pathname) }, [])
  const go = (id: string) => (e: React.MouseEvent) => { e.preventDefault(); setMenu(false); scrollToId(id) }

  return (
    <div className="landing">
      <Backdrop />

      <header className={'nav' + (scrolled ? ' solid' : '') + (menu ? ' open' : '')}>
        <a className="nav-brand" href="/" aria-label="Lyro home"><span className="mark">L</span>Lyro</a>
        <nav className="nav-tabs" aria-label="Main">
          {NAV.map(([id, label]) => <a key={id} href={'#' + id} onClick={go(id)}>{label}</a>)}
          <a href="/docs">Docs</a>
          <button className="nav-access" onClick={openAccess}><i />Request access</button>
        </nav>
        <div className="nav-right">
          <a className="nav-login" href="/editor">Log in</a>
          <a className="l-btn primary sm" href="/editor">Open editor<span>→</span></a>
          <button className="nav-burger" onClick={() => setMenu(m => !m)} aria-label="Menu" aria-expanded={menu}><i /><i /></button>
        </div>
      </header>

      {/* ---------- hero ---------- */}
      <section className="hero">
        <StudioScene theme={theme} title={title} sub={sub} replay={replay} />
        <div className="hero-copy">
          <a className="pill" href="#platforms" onClick={go('platforms')}><i />Now with 9:16 for TikTok LIVE Studio<span>→</span></a>
          <h1>Type it.<br /><em>It's on stream.</em></h1>
          <p>Lyro is a browser editor for stream overlays. Design live text, photo frames and animations, then push every edit to OBS and TikTok LIVE Studio in under half a second.</p>
          <div className="hero-cta">
            <a className="l-btn primary lg" href="/editor">Open the editor<span>→</span></a>
            <button className="l-btn ghost lg" onClick={openAccess}>Request access</button>
          </div>

          <div className="try" aria-label="Try the live preview">
            <div className="try-h"><span className="rec" />Try it: this preview is live</div>
            <label className="try-field"><span>Title</span>
              <input value={title} maxLength={22} onChange={e => setTitle(e.target.value)} aria-label="Overlay title" />
            </label>
            <label className="try-field"><span>Subtitle</span>
              <input value={sub} maxLength={32} onChange={e => setSub(e.target.value)} aria-label="Overlay subtitle" />
            </label>
            <div className="try-row">
              <div className="try-themes" role="radiogroup" aria-label="Style">
                {(Object.keys(THEMES) as Theme[]).map(t => (
                  <button key={t} role="radio" aria-checked={t === theme} className={t === theme ? 'on' : ''} onClick={() => setTheme(t)}>
                    <i style={{ background: `linear-gradient(135deg, ${THEMES[t].bar[0]}, ${THEMES[t].bar[1]})` }} />{THEMES[t].label}
                  </button>
                ))}
              </div>
              <button className="try-replay" onClick={() => setReplay(r => r + 1)} aria-label="Replay animation" title="Replay animation">↻</button>
            </div>
          </div>
        </div>
        <button className="scroll-cue" onClick={() => scrollToId('platforms')} aria-label="Scroll down"><i /></button>
      </section>

      {/* ---------- platforms marquee ---------- */}
      <section className="marquee" aria-label="Works with">
        <span className="marquee-lbl">Works anywhere with a browser source</span>
        <div className="marquee-track">
          {[0, 1].map(k => (
            <div key={k} className="marquee-row" aria-hidden={k === 1}>
              {['OBS Studio', 'TikTok LIVE Studio', 'Streamlabs Desktop', 'Meld Studio', 'vMix', 'XSplit'].map(n => <span key={n}>{n}<i>✦</i></span>)}
            </div>
          ))}
        </div>
      </section>

      {/* ---------- features ---------- */}
      <section className="section" id="features">
        <div className="sec-intro reveal">
          <span className="kicker">Features</span>
          <h2>Everything an overlay needs.<br /><span>Nothing you have to install.</span></h2>
        </div>
        <div className="bento">
          {FEATURES.map((f, i) => (
            <Tilt key={f.id} href={'/docs#' + f.doc} className={'bento-card reveal' + (f.wide ? ' wide' : '') + (f.full ? ' full' : '')}>
              <div className="bento-viz" style={{ ['--i' as string]: i }}>{f.id === 'type' ? <TypingViz /> : VIZ[f.id]}</div>
              <div className="bento-text"><h3>{f.title}</h3><p>{f.text}</p><em>Learn how →</em></div>
            </Tilt>
          ))}
        </div>
      </section>

      {/* ---------- how it works ---------- */}
      <section className="section" id="how">
        <div className="sec-intro reveal">
          <span className="kicker">How it works</span>
          <h2>From idea to on-air<br /><span>in three steps.</span></h2>
        </div>
        <div className="steps">
          <div className="steps-line" aria-hidden="true"><i /></div>
          {STEPS.map((s, i) => (
            <div key={s.n} className="step reveal" style={{ ['--i' as string]: i }}>
              <span className="step-n">{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </div>
          ))}
        </div>
        <div className="stats">
          <Stat to={0.5} prefix="<" suffix="s" digits={1} label="from keystroke to stream" />
          <Stat to={10} label="entrance animations" />
          <Stat to={2} label="orientations: 16:9 & 9:16" />
          <Stat to={0} label="installs or plugins" />
        </div>
      </section>

      {/* ---------- platforms ---------- */}
      <section className="section" id="platforms">
        <div className="sec-intro reveal">
          <span className="kicker">Platforms</span>
          <h2>One link.<br /><span>Every streaming app.</span></h2>
        </div>
        <div className="plat">
          <Tilt className="plat-card reveal">
            <div className="plat-top"><span className="plat-ico wide" /><div><b>OBS Studio</b><span>Streamlabs · Meld · vMix · XSplit</span></div></div>
            <ol>
              <li>Sources → <b>+</b> → <b>Browser</b></li>
              <li>Paste your Lyro live URL</li>
              <li>Set width × height to your canvas (e.g. 1920 × 1080)</li>
            </ol>
            <code className="plat-url">https://lyro…/obs/<span>your-id</span></code>
          </Tilt>
          <Tilt className="plat-card reveal">
            <div className="plat-top"><span className="plat-ico tall" /><div><b>TikTok LIVE Studio</b><span>vertical 9:16 canvas</span></div></div>
            <ol>
              <li>Start a <b>1080 × 1920</b> canvas in Lyro</li>
              <li>Add source → <b>Link</b></li>
              <li>Paste the same live URL and fit it to the frame</li>
            </ol>
            <code className="plat-url">https://lyro…/obs/<span>your-id</span></code>
          </Tilt>
        </div>
      </section>

      {/* ---------- access ---------- */}
      <section className="section" id="access">
        <div className="access reveal">
          <div className="access-orb" aria-hidden="true"><i /><i /><i /></div>
          <span className="kicker">Invite only</span>
          <h2>Want in?</h2>
          <p>Lyro accounts are handed out personally. Send a DM on Discord and you'll get your own login.</p>
          <div className="access-row">
            <button className="l-btn primary lg" onClick={openAccess}>Request access<span>↗</span></button>
            <span className="access-user">Discord <code>@{DISCORD_USERNAME}</code></span>
          </div>
          <p className="access-small">Already have an account? <a href="/editor">Log in →</a></p>
        </div>
      </section>

      <footer className="foot">
        <div className="foot-brand"><span className="mark">L</span>Lyro<small>Live overlays for streamers.</small></div>
        <nav>
          <a href="/editor">Editor</a>
          <a href="/docs">Docs</a>
          <button onClick={openAccess}>Request access</button>
        </nav>
      </footer>

      {access && <RequestAccess onClose={closeAccess} />}
    </div>
  )
}
