import type { ChatLayer, ChatSource, Doc } from '../types'
import { avatarImage, chatMessages, type ChatMsg } from './chatFeed'
import { layerX, layerY } from './geometry'

/**
 * Draws a chat layer: the newest comments stacked from the bottom of its box, each in an optional
 * bubble with avatar and name. A new comment slides the stack up; with a lifetime, old ones fade out.
 */

const ENTER = 0.35
const FADE = 0.6

const SAMPLES: Omit<ChatMsg, 'at'>[] = [
  { id: 's1', name: 'nova.gg', text: 'Let\'s gooo 🔥🔥', avatar: null, type: 'tiktok', nameColor: null },
  { id: 's2', name: 'rizky_live', text: 'That last round was insane', avatar: null, type: 'tiktok', nameColor: null },
  { id: 's3', name: 'anya', text: 'Hi from Jakarta! 👋', avatar: null, type: 'tiktok', nameColor: null },
  { id: 's4', name: 'mod_team', text: 'Remember to follow for the next match', avatar: null, type: 'tiktok', nameColor: null },
]

const PLATFORM_LABEL: Record<string, string> = { tiktok: 'TikTok', youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', facebook: 'Facebook', instagram: 'Instagram' }
const PLATFORM_COLOR: Record<string, string> = { tiktok: '#25f4ee', youtube: '#ff3b3b', twitch: '#a970ff', kick: '#53fc18', facebook: '#4b8bff', instagram: '#ff4fa3' }

/** whether a chat box shows comments from this platform ("youtube" also covers SSN's youtube variants) */
export const chatShows = (l: Pick<ChatLayer, 'platforms'>, type: string) =>
  l.platforms === 'all' || l.platforms.some(p => type === p || type.startsWith(p))

/** more than one platform on screen: worth labelling each comment */
export const multiPlatform = (l: Pick<ChatLayer, 'platforms'>) => l.platforms === 'all' || l.platforms.length > 1

export const sourceLabel = (p: ChatSource | string) => PLATFORM_LABEL[p] ?? p

/** comments this layer shows right now (oldest first) */
function visible(l: ChatLayer, now: number, placeholder: boolean): ChatMsg[] {
  let msgs = chatMessages(l.session).filter(m => chatShows(l, m.type))
  if (l.life > 0) msgs = msgs.filter(m => (now - m.at) / 1000 < l.life + FADE)
  msgs = msgs.slice(-Math.max(1, l.max))
  // the editor shows examples until real comments arrive, so the box can be styled
  if (!msgs.length && placeholder) {
    const pool = l.platforms === 'all' ? SAMPLES : SAMPLES.map((m, i) => ({ ...m, type: (l.platforms as ChatSource[])[i % l.platforms.length] }))
    return pool.slice(-Math.max(1, l.max)).map(m => ({ ...m, at: -1e9 }))
  }
  return msgs
}

/** true while a comment is still sliding in or fading out */
export function chatAnimating(doc: Doc, now = performance.now()) {
  return doc.layers.some(l => l.kind === 'chat' && l.visible && chatMessages(l.session).some(m => {
    const age = (now - m.at) / 1000
    return age < ENTER || (l.life > 0 && age < l.life + FADE)
  }))
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= width || !line) {
      // a single word wider than the box is cut by characters
      if (!line && ctx.measureText(word).width > width) {
        let part = ''
        for (const ch of word) {
          if (ctx.measureText(part + ch).width > width && part) { lines.push(part); part = '' }
          part += ch
        }
        line = part
      } else line = next
    } else {
      lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  return lines.slice(0, 6)
}

const hexA = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1, 7), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

export function drawChatLayer(ctx: CanvasRenderingContext2D, l: ChatLayer, W: number, H: number, opts: { placeholder: boolean; now?: number }) {
  const now = opts.now ?? performance.now()
  const msgs = visible(l, now, opts.placeholder)
  const X = layerX(l, W), Y = layerY(l, H)
  if (!msgs.length) {
    if (opts.placeholder) {
      ctx.save()
      ctx.strokeStyle = 'rgba(255,255,255,.35)'
      ctx.setLineDash([10, 8])
      ctx.lineWidth = 2
      ctx.strokeRect(X + 1, Y + 1, l.w - 2, l.h - 2)
      ctx.restore()
    }
    return
  }
  const s = l.size
  const pad = l.bubble ? Math.round(s * 0.55) : Math.round(s * 0.15)
  const av = l.avatar ? Math.round(s * 1.9) : 0
  const gapX = l.avatar ? Math.round(s * 0.55) : 0
  const lineH = Math.round(s * 1.3)
  const nameH = Math.round(s * 1.25)
  const between = Math.round(s * 0.45)
  const textW = Math.max(20, l.w - pad * 2 - av - gapX)
  const nameFont = `700 ${Math.round(s * 0.92)}px "${l.font}"`
  const textFont = `500 ${s}px "${l.font}"`

  ctx.save()
  ctx.beginPath()
  ctx.rect(X, Y, l.w, l.h)
  ctx.clip()
  ctx.textBaseline = 'top'

  // lay out from the newest (bottom) up
  const items = msgs.map(m => {
    ctx.font = textFont
    const lines = wrap(ctx, m.text, textW)
    const hgt = Math.max(av, nameH + lines.length * lineH) + pad * 2
    return { m, lines, hgt }
  })
  const newest = items[items.length - 1]
  const enterAge = (now - newest.m.at) / 1000
  const e = enterAge >= ENTER ? 1 : 1 - (1 - Math.max(0, enterAge / ENTER)) ** 3
  // the whole stack slides up by the new comment's height
  let bottom = Y + l.h + (1 - e) * (newest.hgt + between)

  for (let i = items.length - 1; i >= 0; i--) {
    const { m, lines, hgt } = items[i]
    const top = bottom - hgt
    if (bottom < Y) break
    const age = (now - m.at) / 1000
    let alpha = i === items.length - 1 ? e : 1
    if (l.life > 0 && age > l.life) alpha *= Math.max(0, 1 - (age - l.life) / FADE)
    if (alpha > 0) {
      ctx.globalAlpha = alpha
      // bubble hugs its content
      ctx.font = textFont
      const contentW = Math.max(...lines.map(t => ctx.measureText(t).width), measureName(ctx, m, l, nameFont, s))
      const bw = Math.min(l.w, pad * 2 + av + gapX + contentW)
      if (l.bubble) {
        ctx.fillStyle = hexA(l.bubbleC, l.bubbleA)
        ctx.beginPath()
        ctx.roundRect(X, top, bw, hgt, Math.min(l.radius, hgt / 2))
        ctx.fill()
      }
      if (l.avatar) drawAvatar(ctx, m, X + pad, top + pad, av, l.font)
      const tx = X + pad + av + gapX
      let ty = top + pad
      ctx.font = nameFont
      ctx.fillStyle = (l.nameColors && m.nameColor) || l.nameC
      ctx.fillText(m.name, tx, ty)
      if (l.badge && multiPlatform(l) && m.type) {
        const nx = tx + ctx.measureText(m.name).width + s * 0.4
        const key = Object.keys(PLATFORM_LABEL).find(k => m.type.startsWith(k)) ?? m.type
        const label = PLATFORM_LABEL[key] ?? m.type
        ctx.font = `700 ${Math.round(s * 0.6)}px "${l.font}"`
        const lw = ctx.measureText(label).width + s * 0.6
        ctx.fillStyle = hexA(PLATFORM_COLOR[key] ?? '#888888', 0.9)
        ctx.beginPath()
        ctx.roundRect(nx, ty + s * 0.1, lw, s * 0.85, s * 0.2)
        ctx.fill()
        ctx.fillStyle = '#0b0b0f'
        ctx.fillText(label, nx + s * 0.3, ty + s * 0.22)
      }
      ty += nameH
      ctx.font = textFont
      ctx.fillStyle = l.textC
      for (const t of lines) { ctx.fillText(t, tx, ty); ty += lineH }
    }
    bottom = top - between
  }
  ctx.restore()
}

function measureName(ctx: CanvasRenderingContext2D, m: ChatMsg, l: ChatLayer, font: string, s: number) {
  ctx.font = font
  const w = ctx.measureText(m.name).width
  return l.badge && multiPlatform(l) && m.type ? w + s * 4.5 : w
}

function drawAvatar(ctx: CanvasRenderingContext2D, m: ChatMsg, x: number, y: number, d: number, font: string) {
  const img = avatarImage(m.avatar)
  ctx.save()
  ctx.beginPath()
  ctx.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2)
  ctx.clip()
  if (img) ctx.drawImage(img, x, y, d, d)
  else {
    // no picture (or it can't be used): a coloured circle with the initial
    let h = 0
    for (const ch of m.name) h = (h * 31 + ch.charCodeAt(0)) % 360
    ctx.fillStyle = `hsl(${h} 55% 45%)`
    ctx.fillRect(x, y, d, d)
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 ${Math.round(d * 0.45)}px "${font}"`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText([...m.name][0]?.toUpperCase() ?? '?', x + d / 2, y + d / 2 + d * 0.03)
  }
  ctx.restore()
}
