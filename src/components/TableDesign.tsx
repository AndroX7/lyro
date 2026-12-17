import { useState } from 'react'
import { useStore } from '../store'
import type { Align, RowIntro, TableLayer, TableStyle, TableTextRole, TextFx, TextLook } from '../types'
import { NumIn, Swatch, Toggle } from './Inspector'
import { Icon } from './icons'
import { BUILTIN_FONTS, WEIGHT_NAMES, weightsFor } from '../lib/fonts'
import { pickAndAddFont, pickScreenMedia } from '../lib/actions'
import { TEXT_FX, fxInfo, fxNeedsGlow } from '../lib/textfx'
import { TEXT_ROLES, alignOf, defaultLook } from '../lib/tableDraw'
import { updateTable } from '../lib/tableActions'

/**
 * A table's own design: every part of its text styled like a text box (font, size, gradient, outline,
 * glow, looping effects), its panel and rows (gradients, a picture, border, glow, shadow…), and its
 * rows' entrance when the slide goes on air.
 */

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
/** `a` moved `t` of the way towards `b` (a second gradient colour that goes with the first) */
function mix(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) || 0)
  const [x, y] = [p(a), p(b)]
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')
}

function Range({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  const commit = useStore.getState().commit
  return (
    <div className="field">
      <div className="lbl"><span>{label}</span><span className="mono">{Math.round(value * 100) / 100}{unit}</span></div>
      <div className="range-row"><input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={e => onChange(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} /></div>
    </div>
  )
}

/* ---------- text ---------- */

export function TableTextSection({ l }: { l: TableLayer }) {
  const [role, setRole] = useState<TableTextRole>('name')
  const look = l.looks?.[role]
  const info = TEXT_ROLES.find(r => r.id === role)!
  const setLooks = (looks: TableLayer['looks'], now: boolean) => updateTable(l.id, { looks }, now)
  const patch = (p: Partial<TextLook>, now = false) => look && setLooks({ ...l.looks, [role]: { ...look, ...p } }, now)
  const toggle = () => {
    const next = { ...l.looks }
    if (look) delete next[role]
    else next[role] = defaultLook(l, role)
    setLooks(next, true)
  }
  const copyToAll = () => {
    if (!look) return
    // the same font, colours and effects everywhere; each part keeps its own size
    const next: TableLayer['looks'] = {}
    for (const r of TEXT_ROLES) next[r.id] = { ...look, size: (l.looks?.[r.id] ?? defaultLook(l, r.id)).size, upper: r.id === 'head' ? true : look.upper }
    setLooks(next, true)
  }
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Text styles</span>{Object.keys(l.looks ?? {}).length > 0 && <span className="pill auto">{Object.keys(l.looks ?? {}).length} custom</span>}</div>
      <div className="role-tabs" role="tablist" aria-label="Part of the table">
        {TEXT_ROLES.map(r => (
          <button key={r.id} role="tab" aria-selected={role === r.id} className={'role-tab' + (role === r.id ? ' on' : '') + (l.looks?.[r.id] ? ' custom' : '')} title={r.hint} onClick={() => setRole(r.id)}>
            {r.label}{l.looks?.[r.id] && <i />}
          </button>
        ))}
      </div>
      <RoleAlign l={l} role={role} />
      <div className="field">
        <div className="lbl fx"><span>Custom {info.label.toLowerCase()} style</span><Toggle label={`Custom ${info.label} style`} on={!!look} onClick={toggle} /></div>
        {!look && <p className="help sub">{info.hint}: the template's style. Turn on to style it like a text box: font, size, gradient, outline, glow and effects.</p>}
      </div>
      {look && <>
        <TextLookEditor look={look} onChange={patch} />
        <div className="mini-btns">
          <button className="btn" onClick={copyToAll} title="Use this font, colours and effects for every part of the table">Apply to all parts</button>
          <button className="btn" onClick={() => setLooks({ ...l.looks, [role]: defaultLook(l, role) }, true)}>Reset</button>
        </div>
      </>}
    </div>
  )
}

const ALIGN_ICONS: [Align, () => React.ReactElement][] = [['left', Icon.alignLeft], ['center', Icon.alignCenter], ['right', Icon.alignRight], ['justify', Icon.alignJustify]]

/** How one part of the table lines up: its columns' / the template's own (Auto), or one for the whole part. */
function RoleAlign({ l, role }: { l: TableLayer; role: TableTextRole }) {
  const own = l.aligns?.[role]
  const set = (a: Align | null) => {
    const next = { ...l.aligns }
    if (a) next[role] = a
    else delete next[role]
    updateTable(l.id, { aligns: Object.keys(next).length ? next : undefined }, true)
  }
  const auto = role === 'title' ? 'the template' : 'each column'
  return (
    <div className="field">
      <div className="lbl"><span>Alignment</span>{!own && <span className="rmeta">from {auto}</span>}</div>
      <div className="seg role-align" role="radiogroup" aria-label="Alignment">
        <button role="radio" aria-checked={!own} className={!own ? 'on' : ''} onClick={() => set(null)} title={`Follow ${auto}`}>Auto</button>
        {ALIGN_ICONS.map(([a, Ico]) => {
          // Auto shows where the text lines up now, dimmed
          const on = own === a, shown = !own && alignOf(l, role) === a && role === 'title'
          return (
            <button key={a} role="radio" aria-checked={on} className={(on ? 'on' : '') + (shown ? ' auto' : '')} onClick={() => set(a)}
              title={a === 'justify' ? 'Justify: spread the words from edge to edge' : `Align ${a}`} aria-label={a === 'justify' ? 'Justify' : `Align ${a}`}><Ico /></button>
          )
        })}
      </div>
    </div>
  )
}

/** The text box's typography and effects, for any look. */
export function TextLookEditor({ look, onChange, noSize = false }: { look: TextLook; onChange: (p: Partial<TextLook>, now?: boolean) => void; noSize?: boolean }) {
  const fonts = useStore(s => s.fonts)
  const commit = useStore.getState().commit
  const weights = weightsFor(look.font, fonts)
  const info = fxInfo(look.fx)
  const groups = [...new Set(TEXT_FX.map(x => x.group).filter(Boolean))]
  const pickFx = (fx: TextFx) => {
    const next = fxInfo(fx)
    onChange({ fx, ...(next.color ? { fxC: next.color } : {}), ...(fxNeedsGlow(fx) ? { glow: true, glowB: look.glowB || 14 } : {}) }, true)
  }
  return <>
    <div className="field grid2">
      <div>
        <div className="lbl">Font</div>
        <select className="sel-in" value={look.font} aria-label="Font" onChange={e => {
          if (e.target.value === '__upload') { pickAndAddFont(); return }
          const font = e.target.value, ws = weightsFor(font, fonts)
          onChange({ font, weight: ws.includes(look.weight) ? look.weight : ws[Math.min(2, ws.length - 1)] }, true)
        }}>
          {BUILTIN_FONTS.map(f => <option key={f.family}>{f.family}</option>)}
          {fonts.length > 0 && <optgroup label="Your fonts">{fonts.map(f => <option key={f.family}>{f.family}</option>)}</optgroup>}
          {!BUILTIN_FONTS.some(f => f.family === look.font) && !fonts.some(f => f.family === look.font) && <option value={look.font}>{look.font}</option>}
          <option value="__upload">Upload font…</option>
        </select>
      </div>
      <div>
        <div className="lbl">Weight</div>
        <select className="sel-in" value={look.weight} aria-label="Weight" onChange={e => onChange({ weight: Number(e.target.value) }, true)}>
          {(weights.includes(look.weight) ? weights : [...weights, look.weight]).map(w => <option key={w} value={w}>{WEIGHT_NAMES[w] ?? w}</option>)}
        </select>
      </div>
    </div>
    {!noSize && <div className="field">
      <div className="lbl">Size</div>
      <div className="range-row">
        <input type="range" min={6} max={120} value={Math.min(120, look.size)} aria-label="Size" onChange={e => onChange({ size: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} />
        <input className="in" type="number" min={4} max={300} value={look.size} aria-label="Size in pixels" onChange={e => e.target.value && onChange({ size: clamp(Number(e.target.value), 4, 300) })} onBlur={commit} />
      </div>
    </div>}
    <div className="field">
      <div className="style-row">
        <div className="seg">
          <button className={look.bold ? 'on' : ''} aria-pressed={look.bold} title="Bold" aria-label="Bold" onClick={() => onChange({ bold: !look.bold }, true)}><Icon.bold /></button>
          <button className={look.upper ? 'on' : ''} aria-pressed={look.upper} title="Capital letters" onClick={() => onChange({ upper: !look.upper }, true)}>AA</button>
        </div>
        <div className="numin-inline"><NumIn k="↔" label="Letter spacing" step={0.5} value={look.track} onChange={v => onChange({ track: clamp(v ?? 0, -20, 60) })} /></div>
      </div>
    </div>
    <div className="field">
      <div className="seg">
        <button className={look.fill === 'solid' ? 'on' : ''} onClick={() => onChange({ fill: 'solid' }, true)}>Solid</button>
        <button className={look.fill === 'gradient' ? 'on' : ''} onClick={() => onChange({ fill: 'gradient' }, true)}>Gradient</button>
      </div>
    </div>
    <div className={'field' + (look.fill === 'gradient' ? ' grid2' : '')}>
      <Swatch label={look.fill === 'gradient' ? 'Top colour' : 'Colour'} value={look.c1} onChange={c1 => onChange({ c1 })} />
      {look.fill === 'gradient' && <Swatch label="Bottom colour" value={look.c2} onChange={c2 => onChange({ c2 })} />}
    </div>
    <div className="field">
      <div className="lbl fx"><span>Glow</span><Toggle label="Glow" on={look.glow} onClick={() => onChange({ glow: !look.glow }, true)} /></div>
      {look.glow && <div className="grid2 subfx"><Swatch label="Glow colour" value={look.glowC} onChange={glowC => onChange({ glowC })} /><NumIn k="B" label="Glow blur" min={0} max={200} value={look.glowB} onChange={v => onChange({ glowB: clamp(v ?? 0, 0, 200) })} /></div>}
    </div>
    <div className="field">
      <div className="lbl fx"><span>Outline</span><Toggle label="Outline" on={look.stroke} onClick={() => onChange({ stroke: !look.stroke }, true)} /></div>
      {look.stroke && <div className="grid2 subfx"><Swatch label="Outline colour" value={look.strokeC} onChange={strokeC => onChange({ strokeC })} /><NumIn k="W" label="Outline width" min={1} max={60} value={look.strokeW} onChange={v => onChange({ strokeW: clamp(v ?? 0, 0, 60) })} /></div>}
    </div>
    <div className="field">
      <div className="lbl fx"><span>Text effect</span>{look.fx !== 'none' && <span className="pill auto">Loops</span>}</div>
      <select className="sel-in" value={look.fx} aria-label="Text effect" onChange={e => pickFx(e.target.value as TextFx)}>
        <option value="none">None</option>
        {groups.map(g => <optgroup key={g} label={g}>{TEXT_FX.filter(x => x.group === g).map(x => <option key={x.fx} value={x.fx}>{x.label}</option>)}</optgroup>)}
      </select>
      {look.fx !== 'none' && <>
        <p className="help sub">{info.hint}</p>
        <div className="grid2 subfx">
          <div><div className="lbl">Seconds per cycle</div><NumIn k="s" label="Seconds per cycle" step={0.1} min={0.3} max={20} value={look.fxSpeed} onChange={v => onChange({ fxSpeed: clamp(v ?? 2, 0.3, 20) })} /></div>
          {info.color && <div><div className="lbl">Effect colour</div><Swatch label="Effect colour" value={look.fxC} onChange={fxC => onChange({ fxC })} /></div>}
        </div>
      </>}
    </div>
  </>
}

/* ---------- panel & rows ---------- */

export function TableDesignSection({ l }: { l: TableLayer }) {
  const st = l.style
  const img = useStore(s => (st.panelImg ? s.assets[st.panelImg] : undefined))
  const set = (p: Partial<TableStyle>, now = false) => updateTable(l.id, { style: { ...l.style, ...p } }, now)
  const unset = (keys: (keyof TableStyle)[]) => { const next = { ...l.style }; for (const k of keys) delete next[k]; updateTable(l.id, { style: next }, true) }
  const fill = st.panelFill ?? 'template'
  const border = st.border == null ? 'template' : st.border ? 'on' : 'off'
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Table design</span></div>

      <div className="field">
        <div className="lbl">Background</div>
        <div className="seg">
          {(['template', 'solid', 'linear', 'radial'] as const).map(k => (
            <button key={k} className={fill === k ? 'on' : ''} aria-pressed={fill === k}
              onClick={() => (k === 'template' ? unset(['panelFill', 'panel2', 'panelAngle']) : set({ panelFill: k, panel2: st.panel2 ?? mix(st.panel, st.accent, 0.3), panelA: Math.max(st.panelA, 0.6) }, true))}>
              {k === 'template' ? 'Template' : k === 'linear' ? 'Linear' : k === 'radial' ? 'Radial' : 'Solid'}
            </button>
          ))}
        </div>
      </div>
      <div className="field grid2">
        <Swatch label="Background colour" value={st.panel} onChange={panel => set({ panel })} />
        {(fill === 'linear' || fill === 'radial') && <Swatch label="Second colour" value={st.panel2 ?? mix(st.panel, st.accent, 0.3)} onChange={panel2 => set({ panel2 })} />}
      </div>
      {fill === 'linear' && <Range label="Direction" value={st.panelAngle ?? 90} min={0} max={359} unit="°" onChange={panelAngle => set({ panelAngle })} />}
      <Range label="Background opacity" value={Math.round(st.panelA * 100)} min={0} max={100} unit="%" onChange={v => set({ panelA: v / 100 })} />

      <div className="field">
        <div className="lbl"><span>Background picture</span>{img && <span className="dim">{img.name}</span>}</div>
        <div className="tbl-img">
          <button className={'ks-thumb' + (img ? '' : ' empty')} title="Choose a picture or GIF" onClick={async () => { const id = await pickScreenMedia(); if (id) set({ panelImg: id, panelImgA: st.panelImgA ?? 1 }, true) }}>
            {img ? <img src={img.url} alt="" /> : <Icon.upload />}
          </button>
          <div className="mini-btns">
            <button className="btn" onClick={async () => { const id = await pickScreenMedia(); if (id) set({ panelImg: id, panelImgA: st.panelImgA ?? 1 }, true) }}>{img ? 'Replace…' : 'Choose…'}</button>
            {img && <button className="btn" onClick={() => unset(['panelImg', 'panelImgA'])}>Remove</button>}
          </div>
        </div>
      </div>
      {img && <Range label="Picture opacity" value={Math.round((st.panelImgA ?? 1) * 100)} min={0} max={100} unit="%" onChange={v => set({ panelImgA: v / 100 })} />}

      <div className="field">
        <div className="lbl">Border</div>
        <div className="seg">
          {(['template', 'on', 'off'] as const).map(k => (
            <button key={k} className={border === k ? 'on' : ''} aria-pressed={border === k}
              onClick={() => (k === 'template' ? unset(['border', 'borderC', 'borderW']) : set({ border: k === 'on', borderC: st.borderC ?? st.accent, borderW: st.borderW ?? 2 }, true))}>
              {k === 'template' ? 'Template' : k === 'on' ? 'Custom' : 'None'}
            </button>
          ))}
        </div>
        {border === 'on' && <div className="grid2 subfx"><Swatch label="Border colour" value={st.borderC ?? st.accent} onChange={borderC => set({ borderC })} /><NumIn k="W" label="Border width" min={0.5} max={40} step={0.5} value={st.borderW ?? 2} onChange={v => set({ borderW: clamp(v ?? 2, 0.5, 40) })} /></div>}
      </div>
      <div className="field">
        <div className="lbl fx"><span>Glow</span><Toggle label="Table glow" on={st.glow ?? l.theme === 'neon'} onClick={() => set({ glow: !(st.glow ?? l.theme === 'neon'), glowC: st.glowC ?? st.accent, glowB: st.glowB ?? 24 }, true)} /></div>
        {(st.glow ?? l.theme === 'neon') && <div className="grid2 subfx"><Swatch label="Glow colour" value={st.glowC ?? st.accent} onChange={glowC => set({ glowC })} /><NumIn k="B" label="Glow size" min={2} max={120} value={st.glowB ?? 24} onChange={v => set({ glowB: clamp(v ?? 24, 2, 120) })} /></div>}
      </div>
      <div className="field"><div className="lbl fx"><span>Drop shadow</span><Toggle label="Drop shadow" on={!!st.shadow} onClick={() => set({ shadow: !st.shadow }, true)} /></div></div>

      <div className="field">
        <div className="lbl">Rows</div>
        <div className="seg">
          <button className={st.rowFill !== 'linear' ? 'on' : ''} onClick={() => unset(['rowFill', 'row2'])}>Solid</button>
          <button className={st.rowFill === 'linear' ? 'on' : ''} onClick={() => set({ rowFill: 'linear', row2: st.row2 ?? mix(st.row, st.accent, 0.3), rowA: Math.max(st.rowA, 0.3) }, true)}>Gradient</button>
        </div>
      </div>
      <div className="field grid2">
        <Swatch label="Row colour" value={st.row} onChange={row => set({ row })} />
        {st.rowFill === 'linear' && <Swatch label="Row second colour" value={st.row2 ?? mix(st.row, st.accent, 0.3)} onChange={row2 => set({ row2 })} />}
      </div>
      <div className="field"><div className="lbl fx"><span>Row outline</span><Toggle label="Row outline" on={!!st.rowBorder} onClick={() => set({ rowBorder: !st.rowBorder }, true)} /></div>
        {st.rowBorder && <div className="subfx"><Swatch label="Line colour" value={st.line} onChange={line => set({ line })} /></div>}
      </div>
      <Range label="Space between rows" value={st.gap ?? (st.rowStyle === 'flat' ? 0 : 8)} min={0} max={40} unit="px" onChange={gap => set({ gap })} />
      <div className="field">
        <div className="lbl fx"><span>Header bar</span><Toggle label="Header bar" on={!!st.headBar} onClick={() => set({ headBar: st.headBar ? null : st.accent }, true)} /></div>
        {st.headBar && <div className="subfx"><Swatch label="Header bar colour" value={st.headBar} onChange={headBar => set({ headBar })} /></div>}
      </div>
    </div>
  )
}

/* ---------- rows coming in ---------- */

const INTROS: { id: RowIntro['type'] | 'none'; label: string }[] = [{ id: 'none', label: 'None' }, { id: 'fade', label: 'Fade' }, { id: 'slide', label: 'Slide' }, { id: 'rise', label: 'Rise' }, { id: 'pop', label: 'Pop' }]

export function RowIntroSection({ l }: { l: TableLayer }) {
  const r = l.rowIntro
  const set = (p: Partial<RowIntro> | null, now = true) => updateTable(l.id, { rowIntro: p === null ? null : { ...(r ?? { type: 'slide', stagger: 0.12, duration: 0.5, delay: 0.2 }), ...p } }, now)
  const preview = () => useStore.getState().setAnimPreview(true)
  return (
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Rows entrance</span>{r && <span className="pill auto">On air</span>}</div>
      <div className="seg intro-seg">
        {INTROS.map(x => (
          <button key={x.id} className={(r?.type ?? 'none') === x.id ? 'on' : ''} aria-pressed={(r?.type ?? 'none') === x.id}
            onClick={() => { if (x.id === 'none') set(null); else { set({ type: x.id }); setTimeout(preview, 30) } }}>{x.label}</button>
        ))}
      </div>
      {!r && <p className="help sub">The rows come in one after another when the slide goes on air.</p>}
      {r && <>
        <div className="field grid2">
          <div><div className="lbl">Between rows</div><NumIn k="s" label="Seconds between rows" step={0.02} min={0} max={3} value={r.stagger} onChange={v => set({ stagger: clamp(v ?? 0.12, 0, 3) }, false)} /></div>
          <div><div className="lbl">Each row</div><NumIn k="s" label="Seconds each row" step={0.05} min={0.05} max={5} value={r.duration} onChange={v => set({ duration: clamp(v ?? 0.5, 0.05, 5) }, false)} /></div>
        </div>
        <div className="field grid2">
          <div><div className="lbl">Start after</div><NumIn k="s" label="Delay" step={0.1} min={0} max={30} value={r.delay} onChange={v => set({ delay: clamp(v ?? 0, 0, 30) }, false)} /></div>
          <div><div className="lbl">&nbsp;</div><button className="btn" onClick={preview}><Icon.play />Preview</button></div>
        </div>
      </>}
    </div>
  )
}
