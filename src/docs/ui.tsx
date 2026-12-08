import { useState, type ReactNode } from 'react'

/** Small controls shared by the docs demos. */

export function Seg<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string
}) {
  return (
    <div className="d-seg" role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button key={o.value} role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

export function Slider({ label, value, min, max, step = 0.01, onChange, unit = '', digits = 2 }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; unit?: string; digits?: number
}) {
  const pct = ((value - min) / (max - min)) * 100
  return (
    <label className="d-slider">
      <span className="d-lbl">{label}<b>{value.toFixed(digits)}{unit}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} style={{ ['--p' as string]: pct + '%' }}
        onChange={e => onChange(Number(e.target.value))} />
    </label>
  )
}

export function Toggle({ label, on, onChange }: { label: ReactNode; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={'d-toggle' + (on ? ' on' : '')} role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <i />{label}
    </button>
  )
}

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="d-color" title={label}>
      <input type="color" value={value} aria-label={label} onChange={e => onChange(e.target.value)} />
      <span style={{ background: value }} />
    </label>
  )
}

/** A demo card: stage on top (or left), controls below (or right). */
export function Demo({ title, hint, stage, children, wide }: { title: string; hint?: ReactNode; stage: ReactNode; children?: ReactNode; wide?: boolean }) {
  return (
    <figure className={'demo reveal' + (wide ? ' wide' : '')}>
      <figcaption><span className="demo-dot" />{title}<span className="demo-tag">Interactive</span></figcaption>
      <div className="demo-body">
        <div className="demo-stage">{stage}</div>
        {children && <div className="demo-controls">{children}</div>}
      </div>
      {hint && <p className="demo-hint">{hint}</p>}
    </figure>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="d-kbd">{children}</kbd>
}

/** In-page link that scrolls smoothly and keeps the address bar in sync. */
export function DocLink({ to, children }: { to: string; children: ReactNode }) {
  return <a href={'#' + to} onClick={e => { e.preventDefault(); document.getElementById(to)?.scrollIntoView({ behavior: 'smooth' }); history.replaceState(null, '', '#' + to) }}>{children}</a>
}

export function Steps({ items }: { items: { title: string; body: ReactNode }[] }) {
  return (
    <ol className="d-steps">
      {items.map((s, i) => (
        <li key={i} className="reveal" style={{ ['--i' as string]: i }}>
          <span className="d-step-n">{i + 1}</span>
          <div><b>{s.title}</b><div className="d-step-body">{s.body}</div></div>
        </li>
      ))}
    </ol>
  )
}

export function Callout({ kind = 'tip', title, children }: { kind?: 'tip' | 'note' | 'warn'; title?: string; children: ReactNode }) {
  return (
    <div className={'callout ' + kind + ' reveal'}>
      <span className="callout-ico">{kind === 'warn' ? '!' : kind === 'note' ? 'i' : '✦'}</span>
      <div>{title && <b>{title}</b>}{children}</div>
    </div>
  )
}

export function Accordion({ items }: { items: { q: string; a: ReactNode }[] }) {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="d-acc">
      {items.map((it, i) => (
        <div key={i} className={'d-acc-item reveal' + (open === i ? ' open' : '')}>
          <button aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{it.q}<i /></button>
          <div className="d-acc-panel"><div>{it.a}</div></div>
        </div>
      ))}
    </div>
  )
}

/** A 3D card that tilts towards the pointer. */
export function Tilt({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={'tilt ' + className}
      onPointerMove={e => {
        const r = e.currentTarget.getBoundingClientRect()
        const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5
        e.currentTarget.style.setProperty('--rx', `${(-y * 10).toFixed(2)}deg`)
        e.currentTarget.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`)
        e.currentTarget.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`)
        e.currentTarget.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(1)}%`)
      }}
      onPointerLeave={e => { e.currentTarget.style.setProperty('--rx', '0deg'); e.currentTarget.style.setProperty('--ry', '0deg') }}>
      {children}
    </div>
  )
}
