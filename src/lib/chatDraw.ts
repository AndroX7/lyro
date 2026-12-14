import type { ChatLayer, ChatSource, Doc } from '../types'
import { avatarImage, chatMessages, type ChatMsg } from './chatFeed'
import { layerX, layerY } from './geometry'
import { fillAligned, lineStart } from './textAlign'

/**
 * Draws a chat layer: the newest comments stacked from the bottom of its box, each in an optional
 * bubble with avatar and name. A new comment arrives (slide / pop / from the side / fade), pushes
 * the stack up, and lights up for a moment. Older comments get dimmer the higher they are, fade
 * softly at the top edge, and with a lifetime fade out on their own.
 */

const ENTER = 0.42
const FADE = 0.6
/** how long a new comment stays highlighted, then its glow fades over the last part */
const HIGHLIGHT = 2.6
const HIGHLIGHT_OUT = 0.9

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
    return age < ENTER || (l.highlight && age < HIGHLIGHT) || (l.life > 0 && age < l.life + FADE)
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
  // comments sit at the box's left, centre or right; justified ones at the left, their wrapped lines spread
  const align = l.align ?? 'left', side = align === 'justify' ? 'left' : align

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
  const p = Math.min(1, Math.max(0, enterAge / ENTER))
  const e = 1 - (1 - p) ** 3
  // the whole stack slides up by the new comment's height (a fade just appears in place)
  let bottom = Y + l.h + (l.enter === 'fade' ? 0 : (1 - e) * (newest.hgt + between))
  // older comments dim by how far up they are: newest 100%, the oldest slot `fadeOld`
  const span = Math.max(1, l.max - 1)
  const fadeZone = l.topFade ? Math.min(l.h * 0.3, s * 4) : 0

  for (let i = items.length - 1; i >= 0; i--) {
    const { m, lines, hgt } = items[i]
    const top = bottom - hgt
    if (bottom < Y) break
    const isNew = i === items.length - 1
    const age = (now - m.at) / 1000
    // rank 0 = newest; while a comment arrives the others ease into their new rank
    const rank = items.length - 1 - i - (isNew ? 0 : 1 - e)
    let alpha = l.opacity * (1 - (1 - l.fadeOld) * Math.min(1, Math.max(0, rank) / span))
    if (isNew && l.enter !== 'slide') alpha *= e
    if (l.life > 0 && age > l.life) alpha *= Math.max(0, 1 - (age - l.life) / FADE)
    if (fadeZone > 0 && top < Y + fadeZone) alpha *= Math.max(0, (top - Y + hgt * 0.35) / (fadeZone + hgt * 0.35))
    if (alpha > 0.003) {
      ctx.save()
      ctx.globalAlpha = alpha
      // bubble hugs its content (justified lines fill the whole text width)
      ctx.font = textFont
      const nameW = measureName(ctx, m, l, nameFont, s)
      const contentW = align === 'justify' && lines.length > 1 ? textW : Math.max(...lines.map(t => ctx.measureText(t).width), nameW)
      const bw = Math.min(l.w, pad * 2 + av + gapX + contentW)
      const bx = lineStart(side, X, l.w, bw)
      // the newest one's own entrance (from its own side, growing from its own corner)
      if (isNew && p < 1) {
        if (l.enter === 'side') ctx.translate((side === 'right' ? 1 : -1) * (1 - e) * Math.min(l.w, 240), 0)
        if (l.enter === 'pop') {
          const k = 0.7 + 0.3 * backOut(p), ox = side === 'right' ? bx + bw : side === 'center' ? bx + bw / 2 : bx
          ctx.translate(ox, top + hgt)
          ctx.scale(k, k)
          ctx.translate(-ox, -(top + hgt))
        }
      }
      const r = Math.min(l.radius, hgt / 2)
      // a fresh comment glows for a moment
      const glow = isNew && l.highlight && age < HIGHLIGHT ? Math.min(1, (HIGHLIGHT - age) / HIGHLIGHT_OUT) : 0
      if (l.bubble) {
        ctx.fillStyle = hexA(l.bubbleC, l.bubbleA)
        ctx.beginPath()
        ctx.roundRect(bx, top, bw, hgt, r)
        if (glow > 0) { ctx.shadowColor = hexA(l.highlightC, 0.55 * glow); ctx.shadowBlur = s * 0.9 }
        ctx.fill()
        ctx.shadowColor = 'transparent'
        if (glow > 0) {
          ctx.strokeStyle = hexA(l.highlightC, 0.9 * glow)
          ctx.lineWidth = Math.max(1.5, s * 0.08)
          ctx.stroke()
        }
      } else if (glow > 0) {
        // no bubble: a short bar marks the new one
        ctx.fillStyle = hexA(l.highlightC, glow)
        ctx.beginPath()
        ctx.roundRect(bx, top + pad, Math.max(3, s * 0.14), hgt - pad * 2, 2)
        ctx.fill()
      }
      const indent = !l.bubble && glow > 0 ? s * 0.4 : 0
      // without a bubble, a soft shadow keeps the text readable on any background
      const shadow = () => { if (!l.bubble) { ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = s * 0.3; ctx.shadowOffsetY = s * 0.06 } }
      if (l.avatar) drawAvatar(ctx, m, bx + pad + indent, top + pad, av, l.font)
      const tx = bx + pad + av + gapX + indent, cw = Math.max(0, Math.min(contentW, bx + bw - pad - tx))
      const nx0 = lineStart(side, tx, cw, nameW)
      let ty = top + pad
      ctx.font = nameFont
      ctx.fillStyle = (l.nameColors && m.nameColor) || l.nameC
      shadow()
      ctx.fillText(m.name, nx0, ty)
      ctx.shadowColor = 'transparent'
      if (l.badge && multiPlatform(l) && m.type) {
        const nx = nx0 + ctx.measureText(m.name).width + s * 0.4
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
      shadow()
      lines.forEach((t, li) => { fillAligned(ctx, t, tx, cw, ty, align, li < lines.length - 1); ty += lineH })
      ctx.restore()
    }
    bottom = top - between
  }
  ctx.restore()
}

/** overshoots a little, then settles (the pop entrance) */
function backOut(p: number) {
  const c = 1.9
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2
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
