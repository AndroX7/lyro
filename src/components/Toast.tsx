import { useStore } from '../store'

export function Toast() {
  const toast = useStore(s => s.toast)
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toast && <div key={toast.id} className="toast">{toast.msg}</div>}
    </div>
  )
}
