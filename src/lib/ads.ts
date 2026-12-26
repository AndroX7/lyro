import type { AdBreak, Doc, Layer } from '../types'
import { inGroup } from './groups'
import { layerHeight } from './geometry'

/**
 * Ad break drawing: how far the break is in (0 = off, 1 = on), the transform that shrinks the main
 * picture into the top-right corner, and which layers are the ad panels (shown in the space it leaves).
 *
 * The progress is timed locally, like the eliminated marks: a state seen for the first time (opening
 * the project, OBS loading, switching slides) is already settled; a change seen later animates from
 * where it was, so the editor and OBS each play it in full when it reaches them, whatever the delay.
 * Nothing is written to the layers while it plays: it is a canvas transform, cheap and exact.
 */

export const AD_DEFAULTS = { scale: 0.84, duration: 0.8 }
export const AD_SCALE = { min: 0.6, max: 0.95 }

const states = new Map<string, { on: boolean; at: number; dur: number }>()

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)

/** the doc's ad break, if its panels' group still exists */
export const adBreakOf = (doc: Doc): AdBreak | null => (doc.ads && doc.groups[doc.ads.group] ? doc.ads : null)

/** 0..1 how far the break is in, eased; `instant` (exports, thumbnails) gives the settled state without touching the timing */
export function adProgress(ads: AdBreak, instant: boolean): number {
  if (instant) return ads.on ? 1 : 0
  const now = performance.now()
  const ms = Math.max(0.05, ads.duration) * 1000
  let s = states.get(ads.group)
  if (!s) {
    if (states.size > 200) states.clear()
    s = { on: ads.on, at: -Infinity, dur: ms }
    states.set(ads.group, s)
  } else if (s.on !== ads.on) {
    // reversing halfway continues from where it was
    const done = Math.min(1, (now - s.at) / s.dur)
    s.at = now - (1 - done) * ms
    s.dur = ms
    s.on = ads.on
  }
  const k = Math.min(1, Math.max(0, (now - s.at) / s.dur))
  return ease(ads.on ? k : 1 - k)
}

/** true while a break is still sliding in or out (the editor and OBS keep redrawing until it settles) */
export const adsAnimating = () => {
  const now = performance.now()
  for (const s of states.values()) if (now - s.at < s.dur) return true
  return false
}

/** the ad panels' layer ids, worked out once per layer list */
const panelCache = new WeakMap<Layer[], Set<string>>()
function panelIds(doc: Doc, group: string) {
  let ids = panelCache.get(doc.layers)
  if (!ids) {
    ids = new Set(doc.layers.filter(l => inGroup(doc, l, group)).map(l => l.id))
    panelCache.set(doc.layers, ids)
  }
  return ids
}

export interface AdFrame {
  /** 0..1 eased progress */
  p: number
  /** scale of the main picture and where its top-left corner goes */
  k: number
  x: number
  y: number
  isPanel: (l: Layer) => boolean
  /** an ad's own media that belongs to another ad than the one on (not drawn) */
  otherAd: (l: Layer) => boolean
  /**
   * Where an ad panel shows now (applied to the canvas): only in the space the shrinking picture has
   * left, so the blocks are uncovered as it shrinks and covered again as it grows, never leaving a
   * see-through gap; a frame around the picture follows the picture's edge.
   */
  placePanel: (c: CanvasRenderingContext2D, l: Layer) => void
}

export function adFrame(doc: Doc, instant: boolean): AdFrame | null {
  const ads = adBreakOf(doc)
  if (!ads) return null
  const { width: W, height: H } = doc
  const p = adProgress(ads, instant)
  const k = 1 - (1 - ads.scale) * p
  const ids = panelIds(doc, ads.group)
  const colW = W * (1 - ads.scale)
  const x = W - W * k
  return {
    p, k, x, y: 0,
    isPanel: l => ids.has(l.id),
    otherAd: l => isOtherAd(ads, l),
    placePanel: (c, l) => {
      // an ad's own picture / video can sit anywhere (over the picture too): it fades with the break
      if (l.kind === 'image' && l.ad) { c.globalAlpha *= p; return }
      // a frame around the picture: from where the picture ends up to where it is now
      if (l.w > W / 2 && layerHeight(l) > H / 2) {
        c.globalAlpha *= p
        const m = k / ads.scale
        c.translate(x - colW * m, 0)
        c.scale(m, m)
        return
      }
      if (p >= 1) return
      c.beginPath()
      c.rect(0, 0, W, H)
      c.rect(x, 0, W * k, H * k)
      c.clip('evenodd')
    },
  }
}

/** the id of the ad on show (an older break without a list: its one ad) */
export const currentAdId = (ads: AdBreak) => ads.variants?.[Math.min(ads.variants.length - 1, Math.max(0, ads.current ?? 0))]?.id ?? 'ad0'

/** an ad's own picture / video while another ad is on */
const isOtherAd = (ads: AdBreak, l: Layer) => l.kind === 'image' && !!l.ad && l.ad !== currentAdId(ads)

/** Whether a layer is off the stage for editing: ad panels while the break is off (and other ads' media), everything else while it is on. */
export function hiddenByAds(doc: Doc, l: Layer): boolean {
  const ads = adBreakOf(doc)
  if (!ads) return false
  const panel = panelIds(doc, ads.group).has(l.id)
  return panel !== ads.on || (panel && isOtherAd(ads, l))
}

/**
 * Whether a layer's media need not keep the picture moving because of the break: an ad panel while the
 * break is off (sliding out it is still redrawn, as the break animates), or another ad's own media.
 */
export function offByAds(doc: Doc, l: Layer): boolean {
  const ads = adBreakOf(doc)
  if (!ads || !panelIds(doc, ads.group).has(l.id)) return false
  return !ads.on || isOtherAd(ads, l)
}
