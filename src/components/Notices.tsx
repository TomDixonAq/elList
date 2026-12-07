import { db } from '../data/db'
import { useNotices } from '../data/hooks'

/** Dismissible toasts for changes the server refused. Dismissing deletes the notice. */
export function Notices() {
  const notices = useNotices()
  if (notices.length === 0) return null
  return (
    <div className="notices">
      {notices.map((n) => (
        <div key={n.id} className="notice" role="status">
          <span>
            {n.message}
            {(n.count ?? 1) > 1 && ` (${n.count})`}
          </span>
          <button type="button" aria-label="Dismiss" onClick={() => void db.notices.delete(n.id!)}>
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
