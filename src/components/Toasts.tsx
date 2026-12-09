import { db } from '../data/db'
import { useNotices } from '../data/hooks'
import { dismissToast, useToasts } from './toastStore'

export { showToast, dismissToast } from './toastStore'

/**
 * One stack above the bottom bar: transient toasts (newest last) and the
 * dismissible notices for changes the server refused (dismissing deletes them).
 */
export function Toasts() {
  const toasts = useToasts()
  const notices = useNotices()
  if (toasts.length === 0 && notices.length === 0) return null
  return (
    <div className="toasts">
      {notices.map((n) => (
        <div key={`n${n.id}`} className="toast" role="status">
          <span className="toast-text">
            {n.message}
            {(n.count ?? 1) > 1 && ` (${n.count})`}
          </span>
          <button type="button" className="toast-btn" onClick={() => void db.notices.delete(n.id!)}>
            Dismiss
          </button>
        </div>
      ))}
      {toasts.map((t) => (
        <div key={`t${t.id}`} className="toast" role="status">
          <span className="toast-text">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="toast-btn"
              onClick={() => {
                t.action!.run()
                dismissToast(t.id)
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
