import { currentSlides, useStore } from '../store'
import type { ChatSource } from '../types'
import { newChatLayer } from './layers'
import { syncChatFeeds } from './chatFeed'
import { sourceLabel } from './chatDraw'

/**
 * The TikTok / YouTube / Twitch / Kick chat buttons: add a live comments box at the bottom right of the slide.
 * If the slide already has one, that platform is added to it, so both can share one box.
 * Comments come from Social Stream Ninja; the inspector walks through the setup.
 */
export function addChatBox(source: ChatSource) {
  const s = useStore.getState()
  const existing = s.doc.layers.find(l => l.kind === 'chat')
  if (existing?.kind === 'chat') {
    s.select(existing.id)
    if (existing.platforms === 'all' || existing.platforms.includes(source)) {
      s.showToast(`This slide's chat box already shows ${sourceLabel(source)} comments: its settings are on the right.`)
    } else {
      const platforms = [...existing.platforms, source]
      s.setLayer(existing.id, { platforms, name: /^(TikTok|YouTube|Twitch|Kick) chat$/.test(existing.name) ? 'Live chat' : existing.name })
      s.commit()
      s.showToast(`${sourceLabel(source)} comments added to your chat box (${platforms.map(sourceLabel).join(' + ')}).`)
    }
    return
  }
  const { width: W, height: H } = s.doc
  const k = Math.min(W / 1920, H / 1080)
  const w = Math.round(560 * k), h = Math.round(520 * k), m = Math.round(40 * k)
  // reuse the session of a chat box on another slide, so a second one works straight away
  const session = currentSlides(s).flatMap(x => x.doc.layers).find(l => l.kind === 'chat' && l.session)
  const l = newChatLayer({
    w, h, x: W - w - m, y: H - h - m, size: Math.max(12, Math.round(26 * k)), session: session?.kind === 'chat' ? session.session : '',
    platforms: [source], name: `${sourceLabel(source)} chat`,
  }, s.doc.layers.length)
  s.insertLayers([l], {})
  s.showToast(l.session ? 'Chat box added with your session ID. Drag it into place.' : `Chat box added. Paste your Social Stream Ninja session ID on the right to show ${sourceLabel(source)} comments.`)
}

/** Keep a Social Stream Ninja connection for every chat box in the project, so the canvas shows real comments. */
export function startChatSync() {
  const sync = () => {
    const sessions = currentSlides(useStore.getState()).flatMap(x => x.doc.layers).flatMap(l => (l.kind === 'chat' && l.session ? [l.session] : []))
    syncChatFeeds(sessions)
  }
  sync()
  const unsub = useStore.subscribe((st, p) => { if (st.doc !== p.doc || st.slides !== p.slides) sync() })
  return () => { unsub(); syncChatFeeds([]) }
}
