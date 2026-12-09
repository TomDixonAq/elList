import { useEffect, useState } from 'react'
import { todayLocal } from '../domain/dates'

function msUntilMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return next.getTime() - now.getTime()
}

/**
 * Today's local date, kept current: refreshed when the page becomes visible or
 * focused again, and by a timer set for the next local midnight.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => todayLocal())

  useEffect(() => {
    const refresh = () => setToday(todayLocal())
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', refresh)
    // A second past midnight, so the date has certainly rolled over.
    const timer = setTimeout(refresh, msUntilMidnight(new Date()) + 1000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', refresh)
      clearTimeout(timer)
    }
  }, [today])

  return today
}
