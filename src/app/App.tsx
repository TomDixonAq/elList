import { useKeyboardInset } from './useKeyboardInset'
import { useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../data/db'
import { getEngine, startEngine, useMe } from '../data/hooks'
import { useSession, clearLocalData } from '../auth/useSession'
import { SignIn } from '../auth/SignIn'
import { ProfileSetup } from '../auth/ProfileSetup'
import { WelcomeScreen } from '../auth/WelcomeScreen'
import { Today } from '../screens/Today'
import { Lists } from '../screens/Lists'
import { ListScreen } from '../screens/ListScreen'
import { OfflineBadge } from '../components/OfflineBadge'
import { Toasts } from '../components/Toasts'
import { BottomBar } from '../components/BottomBar'
import { SheetHost } from './SheetHost'
import { useClearSheetOnLoad } from './sheets'

export function App() {
  const { userId, loading } = useSession()
  if (loading) return <Loading />
  if (!userId) return <SignIn />
  return <Signed userId={userId} />
}

function Loading() {
  return (
    <WelcomeScreen>
      <p className="loading">Loading…</p>
    </WelcomeScreen>
  )
}

function Signed({ userId }: { userId: string }) {
  const [ready, setReady] = useState(false)
  const me = useMe()

  useEffect(() => {
    let cancelled = false
    let stopRef: (() => void) | null = null
    setReady(false)
    ;(async () => {
      // No row: a fresh store. A row for someone else, or null (a sign-out
      // that was interrupted before its wipe): clear it all first.
      const stored = await db.meta.get('userId')
      if (cancelled) return
      if (stored && stored.value !== userId) await clearLocalData()
      if (cancelled) return
      await db.meta.put({ key: 'userId', value: userId })
      if (cancelled) return
      const stop = startEngine()
      stopRef = stop
      // Starting the engine already runs a first sync in the background. With
      // a profile stored on the phone, show it now rather than wait on the
      // network; only a first-ever sign-in has nothing to show until it lands.
      if (!(await db.profiles.get(userId))) {
        try {
          await getEngine().syncNow()
        } catch {
          // Offline: carry on with whatever is already stored.
        }
      }
      if (!cancelled) setReady(true)
    })()
    return () => {
      cancelled = true
      stopRef?.()
    }
  }, [userId])

  const profile = useLiveQuery(async () => (await db.profiles.get(userId)) ?? null, [userId])

  if (!ready || me !== userId || profile === undefined) return <Loading />
  if (!profile) {
    return (
      <WelcomeScreen>
        <div className="welcome-card">
          <p>We couldn't load your profile. Check your connection and try again.</p>
          <button type="button" className="primary" onClick={() => getEngine().syncNow().catch(() => {})}>
            Try again
          </button>
        </div>
      </WelcomeScreen>
    )
  }
  if (profile.display_name === null) return <ProfileSetup />

  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  )
}

/** Inside the router: routes, the bottom bar (top-level screens only), sheets and toasts. */
export function Shell() {
  useClearSheetOnLoad()
  useKeyboardInset()
  const { pathname } = useLocation()
  const bar = pathname === '/' || pathname === '/lists'
  return (
    <div className="shell" data-bar={bar}>
      <OfflineBadge />
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/lists" element={<Lists />} />
        <Route path="/list/:id" element={<ListScreen />} />
        <Route path="/list/:id/settings" element={<ListSettingsRedirect />} />
        {/* Magic-link tokens arrive in the hash; land on Today once the session is picked up. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {bar && <BottomBar />}
      <SheetHost />
      <Toasts />
    </div>
  )
}

/** The old list settings page is gone; its address leads to the list. */
function ListSettingsRedirect() {
  const { id = '' } = useParams()
  return <Navigate to={`/list/${id}`} replace />
}
