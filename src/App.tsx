import { useEffect } from 'react'
import { useStore } from './store'
import { TopBar } from './components/TopBar'
import { LeftPanel } from './components/LeftPanel'
import { Stage } from './components/Stage'
import { Inspector } from './components/Inspector'
import { ResultModal } from './components/ResultModal'
import { ResetDialog } from './components/ResetDialog'
import { Toast } from './components/Toast'
import { addImageElement, pickAndOpenProject, restoreAutosave, saveProject, startAutosave } from './lib/actions'
import { resumeLive } from './lib/liveScene'

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState()
      const target = e.target as HTMLElement
      const typing = !!target.closest('input, textarea, select, [contenteditable="true"]')
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()

      if (e.key === 'Escape') {
        if (s.resetOpen) return s.setResetOpen(false)
        if (s.resultOpen) return s.setResultOpen(false)
        if (!typing) { s.setTool('select'); s.select(null) }
        return
      }
      if (mod && key === 's') { e.preventDefault(); saveProject(); return }
      if (mod && key === 'o') { e.preventDefault(); pickAndOpenProject(); return }
      if (mod && key === 'e') { e.preventDefault(); if (s.bg) s.setResultOpen(true); return }
      if (typing || s.resultOpen || s.resetOpen) return
      if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) s.redo(); else s.undo(); return }
      if (mod && key === 'y') { e.preventDefault(); s.redo(); return }
      if (mod && key === 'd') { e.preventDefault(); if (s.sel) s.duplicateLayer(s.sel); return }
      if (!s.bg || mod) return
      if (e.key === ' ' && s.bg && s.bg.kind !== 'image') { e.preventDefault(); s.setPlaying(!s.playing); return }
      if (key === 'v') s.setTool('select')
      if (key === 't') s.setTool('text')
      const l = s.doc.layers.find(x => x.id === s.sel)
      if (!l) return
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); s.removeLayer(l.id); s.showToast('Layer deleted. Ctrl+Z to undo.') }
      if (e.key === 'Enter' && l.kind === 'text' && !l.locked) { e.preventDefault(); s.setEditing(l.id) }
      const step = e.shiftKey ? 10 : 1
      const mv = ({ arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] } as Record<string, number[]>)[key]
      if (mv && !l.locked) { e.preventDefault(); s.nudge(l.id, mv[0], mv[1]) }
    }
    // Arrow nudges are grouped into one undo step once the key is released.
    const onKeyUp = (e: KeyboardEvent) => { if (e.key.startsWith('Arrow')) useStore.getState().commit() }
    // Paste an image from the clipboard as a new element (or as the background if there is none yet).
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return
      const file = [...(e.clipboardData?.files ?? [])].find(f => f.type.startsWith('image/'))
      if (file) { e.preventDefault(); addImageElement(file, file.name || 'pasted-image.png') }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('paste', onPaste)
    }
  }, [])
}

export default function App() {
  const hydrated = useStore(s => s.hydrated)
  useShortcuts()
  useEffect(() => {
    let stop: (() => void) | undefined
    let cancelled = false
    restoreAutosave().then(() => { if (!cancelled) { stop = startAutosave(); resumeLive() } })
    return () => { cancelled = true; stop?.() }
  }, [])

  if (!hydrated) return <div className="boot">Loading…</div>
  return (
    <div className="app">
      <TopBar />
      <LeftPanel />
      <Stage />
      <Inspector />
      <ResultModal />
      <ResetDialog />
      <Toast />
    </div>
  )
}
