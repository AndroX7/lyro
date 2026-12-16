import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { setTab, subscribeTabs, tabOf, tabsVersion } from '../lib/inspectorTab'

/**
 * One tab of the inspector. `render` runs only for the open tab, so the settings of the others are not
 * built at all: a big panel (a bracket's matches, a table's rows) costs nothing while you work elsewhere.
 */
export type InspectorTab = {
  id: string
  label: string
  render: () => ReactNode
  /** a small dot on the tab: something is set in there (an animation, a loop…) */
  dot?: boolean
}

/**
 * An inspector with tabs: `head` (a layer's name, eye, duplicate, delete) and the tab bar stay on top
 * while the open tab scrolls; `bar` sits right under them. `kind` is what the open tab is remembered by.
 */
export function InspectorTabs({ kind, head, bar, tabs }: { kind: string; head: ReactNode; bar?: ReactNode; tabs: (InspectorTab | false | null | undefined)[] }) {
  const list = tabs.filter((t): t is InspectorTab => !!t)
  useSyncExternalStore(subscribeTabs, tabsVersion)
  const open = tabOf(kind)
  const tab = list.find(t => t.id === open) ?? list[0]
  const bodyRef = useRef<HTMLDivElement>(null)
  // a new tab starts at its top (the header and the tab bar stay where they are)
  useLayoutEffect(() => {
    const scroller = bodyRef.current?.closest('.scroll')
    if (scroller) scroller.scrollTop = 0
  }, [tab.id])
  return (
    <>
      <div className="insp-top">
        {head}
        <div className="itabs" role="tablist" aria-label="Settings">
          {list.map(t => (
            <button key={t.id} role="tab" id={`itab-${t.id}`} aria-selected={t === tab} aria-controls="itab-panel" className={'itab' + (t === tab ? ' on' : '')}
              onClick={() => setTab(kind, t.id)}>
              {t.label}{t.dot && <i className="itab-dot" aria-label="(set)" />}
            </button>
          ))}
        </div>
      </div>
      {bar}
      <div ref={bodyRef} className="itab-panel" id="itab-panel" role="tabpanel" aria-labelledby={`itab-${tab.id}`}>
        {tab.render()}
      </div>
    </>
  )
}
