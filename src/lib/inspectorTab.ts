import type { Layer } from '../types'

/**
 * The inspector tab open for each kind of layer ('text', 'bracket', 'canvas'…), kept across visits:
 * picking another text opens where you were working. Actions can open a tab too (Add weather opens the
 * canvas's Scene tab, where the weather settings are).
 */
const STORE_KEY = 'lyro.inspectorTab'

const tabs: Record<string, string> = (() => {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') ?? {} } catch { return {} }
})()
let version = 0
const subs = new Set<() => void>()

export const tabOf = (kind: string): string | undefined => tabs[kind]

export function setTab(kind: string, tab: string) {
  if (tabs[kind] === tab) return
  tabs[kind] = tab
  try { localStorage.setItem(STORE_KEY, JSON.stringify(tabs)) } catch { /* private mode: kept for this visit */ }
  version++
  for (const f of subs) f()
}

export const subscribeTabs = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const tabsVersion = () => version

/** the Motion tab's dot: this layer has an entrance animation (or another motion: `more`) */
export const moving = (l: Layer, more = false) => !!l.anim || more
