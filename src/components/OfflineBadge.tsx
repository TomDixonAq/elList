import { useSyncStatus } from '../data/hooks'

/** Small status pill: offline with a count of waiting changes, or syncing. */
export function OfflineBadge() {
  const status = useSyncStatus()
  const offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || !status.online
  if (offline) {
    return (
      <div className="offline-badge" role="status">
        Offline · {status.pending} waiting
      </div>
    )
  }
  if (status.syncing) {
    return (
      <div className="offline-badge" role="status">
        Syncing…
      </div>
    )
  }
  return null
}
