import { useState, useSyncExternalStore } from 'react'
import { useStore } from '../store'
import type { ChatLayer, ChatSource, LayerPatch } from '../types'
import { InspectorHead, NumIn, PositionSection, Swatch, Toggle } from './Inspector'
import { BUILTIN_FONTS } from '../lib/fonts'
import { pickAndAddFont } from '../lib/actions'
import { chatMessages, chatStatus, chatVersion, onChat, pushTestComment, validSession } from '../lib/chatFeed'
import { chatShows, multiPlatform, sourceLabel } from '../lib/chatDraw'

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
  const status = !validSession(l.session) ? 'none' : chatStatus(l.session) ?? 'connecting'
  const all = chatMessages(l.session)
  const shown = all.filter(m => chatShows(l, m.type))
  const sources: ChatSource[] = l.platforms === 'all' ? ['tiktok', 'youtube'] : l.platforms
  const has = (p: ChatSource) => l.platforms !== 'all' && l.platforms.includes(p)
  // turn one platform on / off (at least one stays on)
  const flip = (p: ChatSource) => {
    const cur = l.platforms === 'all' ? [] : l.platforms
    const next = cur.includes(p) ? cur.filter(x => x !== p) : [...cur, p]
    if (next.length) setNow({ platforms: next })
  }
  const test = () => {
    const type = sources[Math.floor(Math.random() * sources.length)]
    pushTestComment(l.session, { type, name: type === 'youtube' ? 'yt_tester' : 'lyro_tester' })
  }

  return (
    <>
      <InspectorHead l={l} />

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
            {sources.includes('tiktok') && <li><b>TikTok:</b> while you are live, open your <b>TikTok LIVE</b> page (or its pop-out chat) in that browser and turn Social Stream on for it.</li>}
            {sources.includes('youtube') && <li><b>YouTube:</b> open your stream's <b>pop-out chat</b> (in the chat menu ⋮ → <i>Pop-out chat</i>, or <code>youtube.com/live_chat?v=VIDEO_ID</code>) in that browser and turn Social Stream on for it. Keep the tab open.</li>}
            <li>In Social Stream's settings → <i>Global settings → Mechanics</i>, turn on <b>Enable remote API control of extension</b> and <b>Send chat messages to API server</b>.</li>
            <li>Copy your <b>session ID</b> (shown in the Social Stream popup, or after <code>?session=</code> in its dock link) and paste it above.</li>
            <li>Press <b>Test comment</b> to check the look, then go live: OBS shows the comments by itself.</li>
          </ol>
        )}
        <p className="help sub">One session ID covers every platform you open in Social Stream. It is part of the OBS link's data: keep your OBS link private. Lyro only reads comments; nothing is posted.</p>
        <div className="field">
          <div className="lbl">Show comments from</div>
          <div className="seg">
            <button className={has('tiktok') ? 'on' : ''} aria-pressed={has('tiktok')} onClick={() => flip('tiktok')}>TikTok</button>
            <button className={has('youtube') ? 'on' : ''} aria-pressed={has('youtube')} onClick={() => flip('youtube')}>YouTube</button>
            <button className={l.platforms === 'all' ? 'on' : ''} aria-pressed={l.platforms === 'all'} onClick={() => setNow({ platforms: l.platforms === 'all' ? ['tiktok'] : 'all' })} title="Also Twitch, Kick… whatever Social Stream captures">All</button>
          </div>
          <p className="help sub">{l.platforms === 'all' ? 'Every platform Social Stream captures (Twitch, Kick… too).' : `Showing ${sources.map(sourceLabel).join(' + ')}. Pick both to mix them in one box.`}</p>
        </div>
      </div>

      <PositionSection l={l}>
        <div className="field grid2">
          <div><div className="lbl">Width</div><NumIn k="W" label="Width" value={l.w} min={40} onChange={v => set({ w: Math.max(40, Math.round(v ?? l.w)) })} /></div>
          <div><div className="lbl">Height</div><NumIn k="H" label="Height" value={l.h} min={40} onChange={v => set({ h: Math.max(40, Math.round(v ?? l.h)) })} /></div>
        </div>
      </PositionSection>

      <div className="sec">
        <div className="sec-h"><span className="eyebrow">Comments</span></div>
        <div className="field grid2">
          <div><div className="lbl">At most</div><NumIn k="#" label="Most comments on screen" value={l.max} min={1} max={30} onChange={v => set({ max: Math.min(30, Math.max(1, Math.round(v ?? l.max))) })} /></div>
          <div><div className="lbl" title="0 = stays until newer comments push it out">Fade after (s)</div><NumIn k="s" label="Fade after seconds" value={l.life} min={0} max={600} placeholder="never" onChange={v => set({ life: Math.min(600, Math.max(0, v ?? 0)) })} /></div>
        </div>
        <p className="help sub">New comments appear at the bottom and push older ones up. Fade after 0 = they stay until pushed out.</p>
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
    </>
  )
}
