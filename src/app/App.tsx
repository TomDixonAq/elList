import { useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../data/db'
import { getEngine, startEngine, useMe } from '../data/hooks'
import { useSession, clearLocalData } from '../auth/useSession'
import { SignIn } from '../auth/SignIn'
import { ProfileSetup } from '../auth/ProfileSetup'
import { WelcomeScreen } from '../auth/WelcomeScreen'
import { Home } from '../screens/Home'
import { ListScreen } from '../screens/ListScreen'
import { ListSettings } from '../screens/ListSettings'
import { OfflineBadge } from '../components/OfflineBadge'
import { Notices } from '../components/Notices'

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
      <OfflineBadge />
      <Notices />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/list/:id" element={<ListScreen />} />
        <Route path="/list/:id/settings" element={<ListSettings />} />
        {/* Magic-link tokens arrive in the hash; land on Home once the session is picked up. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  )
}
