import { useSyncStatus } from '../data/hooks'

/**
 * The offline strip: "Offline" (plus " · n waiting" when changes are queued) while offline, otherwise nothing.
 * It takes space in the layout, so it only shows for a state that lasts. A
 * sync pass runs on every tick and add; showing "Syncing…" here would push
 * the screen down and back up each time and cause mis-taps.
 */
export function OfflineBadge() {
  const status = useSyncStatus()
  const offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || !status.online
  if (!offline) return null
  return (
    <div className="offline-badge" role="status">
      {status.pending > 0 ? `Offline · ${status.pending} waiting` : 'Offline'}
    </div>
  )
}
