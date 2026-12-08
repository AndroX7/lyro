import { useEffect, useMemo, useRef, useState } from 'react'
import { Hero3D } from './Hero3D'
import { Backdrop } from '../site/Backdrop'
import { SECTIONS } from './content'
import { MOD } from './kit'

const GROUPS = [...new Set(SECTIONS.map(s => s.group))]

/** Section the reader is in: the last one whose top passed a line 30% down the screen. */
function useActiveSection() {
  const [active, setActive] = useState(SECTIONS[0].id)
  useEffect(() => {
    const onScroll = () => {
      const line = innerHeight * 0.3
      let cur = SECTIONS[0].id
      for (const s of SECTIONS) {
        const el = document.getElementById(s.id)
        if (el && el.getBoundingClientRect().top <= line) cur = s.id
      }
      setActive(cur)
    }
    onScroll()
    addEventListener('scroll', onScroll, { passive: true })
    return () => removeEventListener('scroll', onScroll)
  }, [])
  return active
}

/** Fades elements with `.reveal` in as they scroll into view (data attribute, so React re-renders don't undo it). */
function useReveal() {
  useEffect(() => {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) { (e.target as HTMLElement).dataset.in = ''; io.unobserve(e.target) }
    }, { rootMargin: '0px 0px -8% 0px' })
    const watch = (root: ParentNode) => root.querySelectorAll<HTMLElement>('.reveal:not([data-in])').forEach(el => io.observe(el))
    watch(document)
    const mo = new MutationObserver(() => watch(document))
    mo.observe(document.body, { childList: true, subtree: true })
    return () => { io.disconnect(); mo.disconnect() }
  }, [])
}

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  history.replaceState(null, '', '#' + id)
}

/** Mounted only while open, so every opening starts with an empty query. */
function Search({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return SECTIONS
    return SECTIONS
      .map(s => {
        const hay = `${s.title} ${s.keywords} ${s.summary} ${s.group}`.toLowerCase()
        const score = words.reduce((n, w) => n + (hay.includes(w) ? (s.title.toLowerCase().includes(w) ? 3 : 1) : -100), 0)
        return { s, score }
      })
      .filter(r => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .map(r => r.s)
  }, [q])
  const pick = (id: string) => { onClose(); setTimeout(() => scrollToId(id), 30) }
  return (
    <div className="palette-back" onPointerDown={onClose}>
      <div className="palette" role="dialog" aria-label="Search the docs" onPointerDown={e => e.stopPropagation()}>
        <div className="palette-in">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input autoFocus value={q} placeholder="Search features, e.g. “loop”, “green screen”, “OBS”…" aria-label="Search"
            onChange={e => { setQ(e.target.value); setI(0) }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI(v => Math.min(results.length - 1, v + 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setI(v => Math.max(0, v - 1)) }
              if (e.key === 'Enter' && results[i]) pick(results[i].id)
              if (e.key === 'Escape') onClose()
            }} />
          <kbd className="d-kbd">Esc</kbd>
        </div>
        <div className="palette-list" role="listbox">
          {results.map((s, n) => (
            <button key={s.id} role="option" aria-selected={n === i} className={n === i ? 'on' : ''} onPointerEnter={() => setI(n)} onClick={() => pick(s.id)}>
              <span className="pg">{s.group}</span><b>{s.title}</b><span className="ps">{s.summary}</span>
            </button>
          ))}
          {!results.length && <div className="palette-none">Nothing found for “{q}”.</div>}
        </div>
      </div>
    </div>
  )
}

export function DocsApp() {
  const active = useActiveSection()
  const [progress, setProgress] = useState(0)
  const [merge, setMerge] = useState(0)
  const [pinned, setPinned] = useState<'apart' | 'merged' | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const heroRef = useRef<HTMLElement>(null)
  useReveal()

  useEffect(() => {
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - innerHeight
      setProgress(max > 0 ? scrollY / max : 0)
      const h = heroRef.current?.offsetHeight ?? innerHeight
      setMerge(Math.min(1, Math.max(0, scrollY / (h * 0.6))))
    }
    onScroll()
    addEventListener('scroll', onScroll, { passive: true })
    return () => removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [tabindex="0"]')
      if ((e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); setSearchOpen(true) }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  // deep links: /docs#frames
  useEffect(() => {
    const id = location.hash.slice(1)
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView(), 60)
  }, [])

  const activeIndex = SECTIONS.findIndex(s => s.id === active)

  return (
    <div className="docs">
      <Backdrop grid={0.5} aurora={0.5} quality={0.5} />
      <div className="progress" style={{ transform: `scaleX(${progress})` }} />
      <header className="dh">
        <button className="dh-menu" onClick={() => setNavOpen(o => !o)} aria-label="Menu" aria-expanded={navOpen}><i /><i /><i /></button>
        <a className="dh-brand" href="/" title="Lyro home">
          <span className="dh-mark">L</span>Lyro<span className="dh-pill">Docs</span>
        </a>
        <nav className="dh-links" aria-label="Site">
          <a href="/">Home</a>
          <a href="/#features">Features</a>
          <a className="dh-access" href="/#request-access"><i />Request access</a>
        </nav>
        <button className="dh-search" onClick={() => setSearchOpen(true)}>
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <span>Search docs</span><kbd className="d-kbd">{MOD} K</kbd>
        </button>
        <a className="dh-cta" href="/editor">Open editor <span>→</span></a>
      </header>

      <section className="hero" id="top" ref={heroRef}>
        <Hero3D merge={merge} pinned={pinned} />
        <div className="hero-copy">
          <span className="hero-eyebrow"><i />Documentation</span>
          <h1>Every layer,<br /><em>pulled apart.</em></h1>
          <p>Learn every feature by playing with it: the demos on this page run on Lyro's real renderer, so what you try here is exactly what you'll get in the editor and in OBS.</p>
          <div className="hero-actions">
            <button className="btn-p" onClick={() => scrollToId('quick-start')}>Quick start</button>
            <button className="btn-s" onClick={() => setSearchOpen(true)}>Find a feature <kbd className="d-kbd">{MOD} K</kbd></button>
          </div>
          <div className="hero-toggle" role="radiogroup" aria-label="3D layers">
            {([['apart', 'Pull apart'], ['merged', 'Merge'], [null, 'Follow scroll']] as const).map(([v, label]) => (
              <button key={label} role="radio" aria-checked={pinned === v} className={pinned === v ? 'on' : ''} onClick={() => setPinned(v)}>{label}</button>
            ))}
          </div>
          <div className="hero-stats">
            <div><b>10</b><span>animations</span></div><div><b>5</b><span>frame shapes</span></div><div><b>3</b><span>export formats</span></div><div><b>1</b><span>live URL</span></div>
          </div>
        </div>
        <div className="hero-hint" aria-hidden="true">drag to rotate · scroll to merge</div>
      </section>

      <div className="layout">
        <nav className={'side-nav' + (navOpen ? ' open' : '')} aria-label="Docs sections">
          {GROUPS.map(g => (
            <div key={g} className="nav-group">
              <div className="nav-h">{g}</div>
              {SECTIONS.filter(s => s.group === g).map(s => (
                <a key={s.id} href={'#' + s.id} className={s.id === active ? 'on' : ''}
                  onClick={e => { e.preventDefault(); setNavOpen(false); scrollToId(s.id) }}>{s.title}</a>
              ))}
            </div>
          ))}
          <div className="nav-progress"><span style={{ width: `${((activeIndex + 1) / SECTIONS.length) * 100}%` }} />{activeIndex + 1} / {SECTIONS.length}</div>
        </nav>
        {navOpen && <div className="nav-scrim" onClick={() => setNavOpen(false)} />}

        <main className="content">
          {SECTIONS.map((s, i) => (
            <section key={s.id} id={s.id} className="doc-sec">
              <div className="sec-head reveal">
                <span className="sec-n">{String(i + 1).padStart(2, '0')}</span>
                <div>
                  <span className="sec-g">{s.group}</span>
                  <h2><span className="sec-title">{s.title}</span><a className="sec-link" href={'#' + s.id} aria-label={`Link to ${s.title}`}
                    onClick={e => { e.preventDefault(); void navigator.clipboard?.writeText(location.origin + location.pathname + '#' + s.id); scrollToId(s.id) }}>#</a></h2>
                </div>
              </div>
              <div className="sec-body">{s.body()}</div>
            </section>
          ))}
          <footer className="doc-foot reveal">
            <div><b>Ready to build?</b><span>Everything here is one click away in the editor. No account yet? Request one on Discord.</span></div>
            <div className="foot-actions">
              <button className="btn-s" onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}>Back to top ↑</button>
              <a className="btn-s discord" href="/#request-access">Request access</a>
              <a className="btn-p" href="/editor">Open the editor →</a>
            </div>
          </footer>
        </main>
      </div>
      {searchOpen && <Search onClose={() => setSearchOpen(false)} />}
    </div>
  )
}
