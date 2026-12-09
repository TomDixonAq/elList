import { useEffect, useState } from 'react'
import { useSyncStatus } from '../data/hooks'

/** True when the phone reports no connection or the sync engine can't reach the server. */
export function useOffline(): boolean {
  const status = useSyncStatus()
  const [navOffline, setNavOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false)
  useEffect(() => {
    const update = () => setNavOffline(navigator.onLine === false)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return navOffline || !status.online
}
