import { useEffect, useState, useSyncExternalStore } from 'react'
import { useStore } from '../store'
import type { Align, ChatEnter, ChatLayer, ChatSource, LayerPatch } from '../types'
import { LayerTabs, NumIn, PositionSection, Swatch, Toggle } from './Inspector'
import { BUILTIN_FONTS } from '../lib/fonts'
import { pickAndAddFont } from '../lib/actions'
import { chatDemoOn, chatMessages, chatStatus, chatVersion, onChat, pushTestComment, setChatDemo, validSession } from '../lib/chatFeed'
import { chatShows, multiPlatform, sourceLabel } from '../lib/chatDraw'
import { CHAT_SOURCES } from '../lib/layers'
import { Icon } from './icons'

/** where to open each platform's chat so Social Stream can read it */
const SETUP: Record<ChatSource, React.ReactNode> = {
  tiktok: <>while you are live, open your <b>TikTok LIVE</b> page (or its pop-out chat) in that browser and turn Social Stream on for it.</>,
  youtube: <>open your stream's <b>pop-out chat</b> (in the chat menu ⋮ → <i>Pop-out chat</i>, or <code>youtube.com/live_chat?v=VIDEO_ID</code>) in that browser and turn Social Stream on for it.</>,
  twitch: <>open your channel's <b>pop-out chat</b> (<code>twitch.tv/popout/CHANNEL/chat</code>) in that browser and turn Social Stream on for it.</>,
  kick: <>open your channel's <b>chat</b> on kick.com (the pop-out chat from the chat menu works best) in that browser and turn Social Stream on for it.</>,
}
/** one-click looks: they set the bubble, colours and highlight together */
const PRESETS: { name: string; patch: Partial<ChatLayer> }[] = [
  { name: 'Glass', patch: { bubble: true, bubbleC: '#0b0d12', bubbleA: 0.55, radius: 18, nameC: '#ffd166', textC: '#ffffff', highlightC: '#ffd166', avatar: true } },
  { name: 'Solid', patch: { bubble: true, bubbleC: '#15181d', bubbleA: 0.95, radius: 8, nameC: '#9be8b0', textC: '#f4f6f8', highlightC: '#9be8b0', avatar: true } },
  { name: 'Minimal', patch: { bubble: false, nameC: '#ffffff', textC: '#e9ecf1', highlightC: '#ff6b3d', avatar: true } },
  { name: 'Neon', patch: { bubble: true, bubbleC: '#0e1020', bubbleA: 0.8, radius: 40, nameC: '#19e3ff', textC: '#eaf6ff', highlightC: '#ff2bd6', avatar: true } },
]
const ENTERS: { id: ChatEnter; label: string }[] = [{ id: 'slide', label: 'Slide up' }, { id: 'pop', label: 'Pop' }, { id: 'side', label: 'From side' }, { id: 'fade', label: 'Fade' }]

/** a 0..1 value as a percentage slider */
function Percent({ label, value, min = 0, onChange, onDone, hint }: { label: string; value: number; min?: number; onChange: (v: number) => void; onDone: () => void; hint?: string }) {
  return (
    <div className="field">
      <div className="lbl"><span title={hint}>{label}</span><span className="mono">{Math.round(value * 100)}%</span></div>
      <div className="range-row"><input type="range" min={Math.round(min * 100)} max={100} value={Math.round(value * 100)} aria-label={label} title={hint}
        onChange={e => onChange(Number(e.target.value) / 100)} onPointerUp={onDone} onKeyUp={onDone} /></div>
    </div>
  )
}

const TESTER: Record<ChatSource, string> = { tiktok: 'lyro_tester', youtube: 'yt_tester', twitch: 'twitch_tester', kick: 'kick_tester' }

const STATUS = {
  none: { label: 'Not set up', cls: 'auto' },
  connecting: { label: 'Connecting…', cls: 'auto' },
  live: { label: 'Connected', cls: 'manual' },
  error: { label: 'Can\'t connect, retrying', cls: 'auto' },
} as const

/** live comments box: where the comments come from, and how they look */
export function ChatInspector({ l }: { l: ChatLayer }) {
  useSyncExternalStore(onChat, chatVersion)
  const fonts = useStore(s => s.fonts)
  const { setLayer, commit } = useStore.getState()
  const set = (patch: LayerPatch) => setLayer(l.id, patch)
  const setNow = (patch: LayerPatch) => { setLayer(l.id, patch); commit() }
  const [show, setShow] = useState(false)
  const [guide, setGuide] = useState(!l.session)
  const demo = chatDemoOn()
  // the demo belongs to this panel: it stops when another layer is picked
  useEffect(() => () => setChatDemo(false), [])
  const status = !validSession(l.session) ? 'none' : chatStatus(l.session) ?? 'connecting'
  const all = chatMessages(l.session)
  const shown = all.filter(m => chatShows(l, m.type))
  const sources: ChatSource[] = l.platforms === 'all' ? [...CHAT_SOURCES] : l.platforms
  const has = (p: ChatSource) => l.platforms !== 'all' && l.platforms.includes(p)
  // turn one platform on / off (at least one stays on)
  const flip = (p: ChatSource) => {
    const cur = l.platforms === 'all' ? [] : l.platforms
    const next = cur.includes(p) ? cur.filter(x => x !== p) : [...cur, p]
    if (next.length) setNow({ platforms: next })
  }
  const test = () => {
    const type = sources[Math.floor(Math.random() * sources.length)]
    pushTestComment(l.session, { type, name: TESTER[type] })
  }

  return (
    <LayerTabs l={l} tabs={[
      { id: 'chat', label: 'Chat', render: () => <>
        <div className="sec">
          <div className="sec-h"><span className="eyebrow">Live comments</span><span className={'pill ' + STATUS[status].cls}>{status === 'live' && <i className="chat-live" />}{STATUS[status].label}</span></div>
          <div className="field">
            <div className="lbl"><span>Social Stream Ninja session ID</span><button className="linkbtn" onClick={() => setShow(v => !v)}>{show ? 'Hide' : 'Show'}</button></div>
            <input className="in mono" type={show ? 'text' : 'password'} value={l.session} placeholder="Paste your session ID" autoComplete="off" spellCheck={false}
              onChange={e => set({ session: e.target.value.trim() })} onBlur={commit} aria-label="Social Stream Ninja session ID" />
            {l.session && !validSession(l.session) && <p className="help sub live-err">That doesn't look like a session ID (letters, numbers, - and _).</p>}
          </div>
          {status !== 'none' && (
            <p className="help sub">
              {all.length ? `${shown.length} comment${shown.length === 1 ? '' : 's'} received${all.length !== shown.length ? ` (${all.length - shown.length} from other platforms hidden)` : ''}.` : status === 'live' ? 'Connected. Waiting for the first comment…' : ''}
            </p>
          )}
          <div className="mini-btns">
            <button className="btn" disabled={status === 'none'} onClick={test} title="Shows a made-up comment here and in OBS on this computer only">Test comment</button>
            <button className="btn" onClick={() => setGuide(g => !g)}>{guide ? 'Hide setup' : 'How to set up'}</button>
          </div>
          {guide && (
            <ol className="chat-guide">
              <li>Install <b>Social Stream Ninja</b> (free) from <a href="https://socialstream.ninja" target="_blank" rel="noopener noreferrer">socialstream.ninja</a>: the Chrome extension or the desktop app.</li>
              {sources.map(p => <li key={p}><b>{sourceLabel(p)}:</b> {SETUP[p]} Keep the tab open.</li>)}
              <li>In Social Stream's settings → <i>Global settings → Mechanics</i>, turn on <b>Enable remote API control of extension</b> and <b>Send chat messages to API server</b>.</li>
              <li>Copy your <b>session ID</b> (shown in the Social Stream popup, or after <code>?session=</code> in its dock link) and paste it above.</li>
              <li>Press <b>Test comment</b> to check the look, then go live: OBS shows the comments by itself.</li>
            </ol>
          )}
          <p className="help sub">One session ID covers every platform you open in Social Stream. It is part of the OBS link's data: keep your OBS link private. Lyro only reads comments; nothing is posted.</p>
          <div className="field">
            <div className="lbl">Show comments from</div>
            <div className="seg">
              {CHAT_SOURCES.map(p => <button key={p} className={has(p) ? 'on' : ''} aria-pressed={has(p)} onClick={() => flip(p)}>{sourceLabel(p)}</button>)}
              <button className={l.platforms === 'all' ? 'on' : ''} aria-pressed={l.platforms === 'all'} onClick={() => setNow({ platforms: l.platforms === 'all' ? ['tiktok'] : 'all' })} title="Every platform Social Stream captures (Facebook, Instagram…)">All</button>
            </div>
            <p className="help sub">{l.platforms === 'all' ? 'Every platform Social Stream captures, also Facebook, Instagram and others.' : `Showing ${sources.map(sourceLabel).join(' + ')}. Pick several to mix them in one box.`}</p>
          </div>
        </div>
        <div className="sec">
          <div className="sec-h"><span className="eyebrow">Comments</span></div>
          <div className="field grid2">
            <div><div className="lbl">At most</div><NumIn k="#" label="Most comments on screen" value={l.max} min={1} max={30} onChange={v => set({ max: Math.min(30, Math.max(1, Math.round(v ?? l.max))) })} /></div>
            <div><div className="lbl" title="0 = stays until newer comments push it out">Fade after (s)</div><NumIn k="s" label="Fade after seconds" value={l.life} min={0} max={600} placeholder="never" onChange={v => set({ life: Math.min(600, Math.max(0, v ?? 0)) })} /></div>
          </div>
          <p className="help sub">New comments appear at the bottom and push older ones up. Fade after 0 = they stay until pushed out.</p>
        </div>
      </> },
      { id: 'style', label: 'Style', render: () => <>
        <div className="sec chat-style">
          <div className="sec-h"><span className="eyebrow">Style</span>
            <button className={'btn chat-demo' + (demo ? ' on' : '')} onClick={() => setChatDemo(!demo, sources)} title="Made-up comments keep arriving so you can see the animations and fading (only here, never in OBS)">
              {demo ? <><i className="chat-live" />Stop demo</> : <>▶ Play demo</>}
            </button>
          </div>
          <div className="chat-presets">
            {PRESETS.map(pr => {
              const on = (Object.keys(pr.patch) as (keyof ChatLayer)[]).every(k => l[k] === pr.patch[k])
              return (
                <button key={pr.name} className={'chat-preset' + (on ? ' on' : '')} onClick={() => setNow(pr.patch)} aria-pressed={on}>
                  <span className={'chat-swatch ' + pr.name.toLowerCase()} style={{ ['--b' as string]: pr.patch.bubbleC ?? 'transparent', ['--n' as string]: pr.patch.nameC, ['--h' as string]: pr.patch.highlightC }}>
                    <i /><i /><i />
                  </span>
                  {pr.name}
                </button>
              )
            })}
          </div>
        </div>
        <div className="sec">
          <div className="sec-h"><span className="eyebrow">Look</span></div>
          <div className="field grid2">
            <div>
              <div className="lbl">Font</div>
              <select className="sel-in" value={l.font} aria-label="Font" onChange={e => { if (e.target.value === '__upload') { pickAndAddFont(); return } setNow({ font: e.target.value }) }}>
                {BUILTIN_FONTS.map(f => <option key={f.family}>{f.family}</option>)}
                {fonts.length > 0 && <optgroup label="Your fonts">{fonts.map(f => <option key={f.family}>{f.family}</option>)}</optgroup>}
                <option value="__upload">Upload font…</option>
              </select>
            </div>
            <div><div className="lbl">Text size</div><NumIn k="px" label="Text size" value={l.size} min={8} max={200} onChange={v => set({ size: Math.min(200, Math.max(8, Math.round(v ?? l.size))) })} /></div>
          </div>
          <div className="field">
            <div className="lbl">Alignment</div>
            <div className="seg" role="radiogroup" aria-label="Alignment">
              {([['left', Icon.alignLeft], ['center', Icon.alignCenter], ['right', Icon.alignRight], ['justify', Icon.alignJustify]] as [Align, () => React.ReactElement][]).map(([a, Ico]) => (
                <button key={a} role="radio" aria-checked={(l.align ?? 'left') === a} className={(l.align ?? 'left') === a ? 'on' : ''} onClick={() => setNow({ align: a === 'left' ? undefined : a })}
                  title={a === 'justify' ? 'Justify: long comments spread their wrapped lines edge to edge' : `Comments on the ${a}`} aria-label={a === 'justify' ? 'Justify' : `Align ${a}`}><Ico /></button>
              ))}
            </div>
          </div>
          <div className="field grid2">
            <div><div className="lbl">Names</div><Swatch label="Name colour" value={l.nameC} onChange={nameC => set({ nameC })} /></div>
            <div><div className="lbl">Comments</div><Swatch label="Comment colour" value={l.textC} onChange={textC => set({ textC })} /></div>
          </div>
          <div className="field"><div className="lbl fx"><span>Use each viewer's name colour (when the platform has one)</span><Toggle label="Platform name colours" on={l.nameColors} onClick={() => setNow({ nameColors: !l.nameColors })} /></div></div>
          <div className="field"><div className="lbl fx"><span>Profile pictures</span><Toggle label="Profile pictures" on={l.avatar} onClick={() => setNow({ avatar: !l.avatar })} /></div></div>
          {multiPlatform(l) && <div className="field"><div className="lbl fx"><span>Platform label</span><Toggle label="Platform label" on={l.badge} onClick={() => setNow({ badge: !l.badge })} /></div></div>}
          <div className="field"><div className="lbl fx"><span>Bubble behind each comment</span><Toggle label="Bubble" on={l.bubble} onClick={() => setNow({ bubble: !l.bubble })} /></div></div>
          {l.bubble && <>
            <div className="field grid2">
              <div><div className="lbl">Bubble colour</div><Swatch label="Bubble colour" value={l.bubbleC} onChange={bubbleC => set({ bubbleC })} /></div>
              <div><div className="lbl">Corners</div><NumIn k="r" label="Corner radius" value={l.radius} min={0} max={200} onChange={v => set({ radius: Math.min(200, Math.max(0, Math.round(v ?? 0))) })} /></div>
            </div>
            <div className="field">
              <div className="lbl"><span>Bubble opacity</span><span className="mono">{Math.round(l.bubbleA * 100)}%</span></div>
              <div className="range-row"><input type="range" min={0} max={100} value={Math.round(l.bubbleA * 100)} aria-label="Bubble opacity" onChange={e => set({ bubbleA: Number(e.target.value) / 100 })} onPointerUp={commit} onKeyUp={commit} /></div>
            </div>
          </>}
        </div>
        <div className="sec">
          <div className="sec-h"><span className="eyebrow">Fading</span></div>
          <Percent label="Box opacity" value={l.opacity} min={0.1} onChange={opacity => set({ opacity })} onDone={commit} hint="How see-through the whole chat box is" />
          <Percent label="Older comments fade to" value={l.fadeOld} onChange={fadeOld => set({ fadeOld })} onDone={commit}
            hint="The newest comment is always fully visible; each older one is dimmer, down to this for the oldest" />
          <div className="chat-fade-preview" aria-hidden="true">
            {Array.from({ length: 5 }, (_, i) => <i key={i} style={{ opacity: l.opacity * (1 - (1 - l.fadeOld) * (4 - i) / 4) }} />)}
            <span>oldest → newest</span>
          </div>
          <div className="field"><div className="lbl fx"><span title="Comments fade out as they reach the top of the box">Soft top edge</span><Toggle label="Soft top edge" on={l.topFade} onClick={() => setNow({ topFade: !l.topFade })} /></div></div>
        </div>
      </> },
      { id: 'motion', label: 'Motion', render: () => <>
        <div className="sec">
          <div className="sec-h"><span className="eyebrow">Comment animation</span></div>
          <div className="field">
            <div className="lbl">New comments</div>
            <div className="seg">
              {ENTERS.map(x => <button key={x.id} className={l.enter === x.id ? 'on' : ''} onClick={() => setNow({ enter: x.id })}>{x.label}</button>)}
            </div>
          </div>
          <div className="field"><div className="lbl fx"><span>Highlight the newest comment</span><Toggle label="Highlight the newest comment" on={l.highlight} onClick={() => setNow({ highlight: !l.highlight })} /></div></div>
          {l.highlight && <div className="field"><div className="lbl">Highlight colour</div><Swatch label="Highlight colour" value={l.highlightC} onChange={highlightC => set({ highlightC })} /></div>}
        </div>
      </> },
      { id: 'layout', label: 'Layout', render: () => <>
        <PositionSection l={l}>
          <div className="field grid2">
            <div><div className="lbl">Width</div><NumIn k="W" label="Width" value={l.w} min={40} onChange={v => set({ w: Math.max(40, Math.round(v ?? l.w)) })} /></div>
            <div><div className="lbl">Height</div><NumIn k="H" label="Height" value={l.h} min={40} onChange={v => set({ h: Math.max(40, Math.round(v ?? l.h)) })} /></div>
          </div>
        </PositionSection>
      </> },
    ]} />
  )
}
