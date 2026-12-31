import { useEffect } from 'react'
import { addBackgroundToGroup, mergeSelected } from './lib/merge'
import { isBaseLayer } from './lib/layers'
import { selectedGroup, selectedLayer, useStore } from './store'
import { TopBar } from './components/TopBar'
import { LeftPanel } from './components/LeftPanel'
import { Stage } from './components/Stage'
import { Inspector } from './components/Inspector'
import { ResultModal } from './components/ResultModal'
import { ResetDialog } from './components/ResetDialog'
import { ReduceDialog } from './components/ReduceDialog'
import { BracketDialog } from './components/BracketDialog'
import { AdsDialog } from './components/AdsDialog'
import { EffectsDialog } from './components/EffectsDialog'
import { TransitionsDialog } from './components/TransitionsDialog'
import { TableDialog } from './components/TableDialog'
import { take } from './lib/slides'
import { startChatSync } from './lib/chatActions'
import { Toast } from './components/Toast'
import { selectedGenerator, stepCounter } from './lib/generator'
import { addImageElement, fillFrame, toggleMarked, toggleVisibility, pickAndOpenProject, restoreAutosave, saveProject, startAutosave } from './lib/actions'
import { resumeLive } from './lib/liveScene'
import { initAuth, useAuth } from './lib/auth'
import { LoginScreen } from './components/LoginScreen'

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState()
      const target = e.target as HTMLElement
      const typing = !!target.closest('input, textarea, select, [contenteditable="true"]')
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()

      if (e.key === 'Escape') {
        if (s.transitionsOpen) return s.setTransitionsOpen(false)
        if (s.resetOpen) return s.setResetOpen(false)
        if (s.resultOpen) return s.setResultOpen(false)
        if (typing) return
        if (s.editing) return s.setEditing(null)
        s.setTool('select'); s.select(null)
        return
      }
      if (mod && key === 's') { e.preventDefault(); saveProject(); return }
      if (mod && key === 'o') { e.preventDefault(); pickAndOpenProject(); return }
      if (mod && key === 'e') { e.preventDefault(); if (s.bg) s.setResultOpen(true); return }
      if (typing || s.resultOpen || s.resetOpen || s.transitionsOpen || s.tableOpen) return
      // slides: Ctrl+Enter takes the edited slide, Alt+1…9 takes slide N, Ctrl+PageUp / PageDown opens the previous / next one
      if (mod && e.key === 'Enter') { e.preventDefault(); take(s.slideId); return }
      if (e.altKey && !mod && /^Digit[1-9]$/.test(e.code)) {
        const air = s.slides.filter(x => x.role === 'slide')
        const x = air[Number(e.code.slice(5)) - 1]
        if (x) { e.preventDefault(); take(x.id) }
        return
      }
      if (mod && (e.key === 'PageUp' || e.key === 'PageDown')) {
        e.preventDefault()
        const i = s.slides.findIndex(x => x.id === s.slideId)
        const x = s.slides[i + (e.key === 'PageUp' ? -1 : 1)]
        if (x) s.switchSlide(x.id)
        return
      }
      if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) s.redo(); else s.undo(); return }
      if (mod && key === 'y') { e.preventDefault(); s.redo(); return }
      if (mod && key === 'b') {
        // bold on / off for the selected text layers
        const texts = s.doc.layers.filter(l => s.sel.includes(l.id) && l.kind === 'text')
        if (!texts.length) return
        e.preventDefault()
        const bold = !texts.every(l => l.kind === 'text' && l.bold)
        s.putLayers(texts.map(l => ({ ...l, bold })))
        s.commit()
        return
      }
      if (mod && key === 'd') { e.preventDefault(); if (s.sel.length) s.duplicateLayers(s.sel); return }
      if (mod && key === 'a' && s.bg) { e.preventDefault(); s.select(s.doc.layers.filter(l => l.visible).map(l => l.id)); return }
      if (mod && key === 'g') {
        e.preventDefault()
        const g = selectedGroup(s)
        // the background's row picked too: it becomes a layer and joins in
        const withBg = s.bgPicked && !!s.bg && !s.doc.layers.some(isBaseLayer)
        if (e.shiftKey) { if (g) { s.ungroup(g); s.showToast('Ungrouped.') } }
        else if (g && withBg) addBackgroundToGroup(g)
        // a whole group picked: a new group around it (nesting); several layers / groups: a group of them
        else if (g || s.sel.length + (withBg ? 1 : 0) > 1) s.groupLayers(s.sel)
        return
      }
      if (mod && key === 'e') { e.preventDefault(); void mergeSelected(); return }
      if (mod && e.shiftKey && key === 'h') { e.preventDefault(); if (s.sel.length) toggleVisibility(s.sel); return }
      if (!s.bg || mod) return
      if (e.key === ' ' && s.bg && s.bg.kind !== 'image') { e.preventDefault(); s.setPlaying(!s.playing); return }
      if (key === 'v') s.setTool('select')
      if (key === 't') s.setTool('text')
      if (!s.sel.length) return
      if (key === 'k') { e.preventDefault(); toggleMarked(s.sel); return }
      // generator selected: − counts down, = / + counts up
      const gen = selectedGenerator(s.doc, s.sel)
      if (gen && (e.key === '-' || e.key === '_')) { e.preventDefault(); stepCounter(gen, -1); return }
      if (gen && (e.key === '=' || e.key === '+')) { e.preventDefault(); stepCounter(gen, 1); return }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        const n = s.sel.length
        s.removeLayers(s.sel)
        s.showToast(`${n === 1 ? 'Layer' : `${n} layers`} deleted. Ctrl+Z to undo.`)
      }
      const l = selectedLayer(s)
      if (e.key === 'Enter' && l?.kind === 'text' && !l.locked) { e.preventDefault(); s.setEditing(l.id) }
      const step = e.shiftKey ? 10 : 1
      const mv = ({ arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] } as Record<string, number[]>)[key]
      // arrows nudge only from the canvas: with the focus on a button in a side panel or menu (right after
      // clicking the eye, a skull, a Replace field…) they scroll as usual instead of quietly moving the layer
      if (mv && !target.closest('aside, .menu, [role="dialog"], .timeline')) { e.preventDefault(); s.nudge(s.sel, mv[0], mv[1]) }
    }
    // Arrow nudges are grouped into one undo step once the key is released.
    const onKeyUp = (e: KeyboardEvent) => { if (e.key.startsWith('Arrow')) useStore.getState().commit() }
    // Paste an image from the clipboard as a new element (or as the background if there is none yet).
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return
      const file = [...(e.clipboardData?.files ?? [])].find(f => f.type.startsWith('image/'))
      if (!file) return
      e.preventDefault()
      // pasting while a frame is selected fills the frame
      const sel = selectedLayer(useStore.getState())
      if (sel?.kind === 'frame') fillFrame(sel.id, file, file.name || 'pasted-image.png')
      else addImageElement(file, file.name || 'pasted-image.png')
    }
    // Chrome steps a focused number field on every wheel tick under the pointer: scrolling the inspector
    // after typing in Y (or a glow size) kept nudging the layer. Scrolling over it now just scrolls.
    const onWheel = (e: WheelEvent) => {
      const t = e.target
      if (t instanceof HTMLInputElement && t.type === 'number' && t === document.activeElement) t.blur()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('paste', onPaste)
    window.addEventListener('wheel', onWheel, { capture: true, passive: true })
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true })
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('paste', onPaste)
    }
  }, [])
}

export default function App() {
  const hydrated = useStore(s => s.hydrated)
  const auth = useAuth(s => s.status)
  useShortcuts()
  useEffect(() => { void initAuth() }, [])
  useEffect(() => startChatSync(), [])
  useEffect(() => {
    let stop: (() => void) | undefined
    let cancelled = false
    restoreAutosave().then(() => { if (!cancelled) stop = startAutosave() })
    return () => { cancelled = true; stop?.() }
  }, [])
  // live mode needs an account, so it resumes once someone is logged in
  useEffect(() => { if (hydrated && auth === 'signed-in') resumeLive() }, [hydrated, auth])

  if (!hydrated || auth === 'loading') return <div className="boot">Loading…</div>
  if (auth === 'signed-out') return <LoginScreen />
  return (
    <div className="app">
      <TopBar />
      <LeftPanel />
      <Stage />
      <Inspector />
      <ResultModal />
      <ResetDialog />
      <BracketDialog />
      <AdsDialog />
      <EffectsDialog />
      <TransitionsDialog />
      <TableDialog />
      {/* last: it can open from inside another dialog (a stinger upload in Transitions) */}
      <ReduceDialog />
      <Toast />
    </div>
  )
}
