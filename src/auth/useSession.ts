import { useEffect, useState } from 'react'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { db } from '../data/db'
import { getEngine, haltEngine } from '../data/hooks'

export interface SessionState {
  /** The user to show, or null for the sign-in screen. */
  userId: string | null
  loading: boolean
}

/** Mounted useSession hooks, told when this device signs out (whatever the network did). */
const signedOutListeners = new Set<() => void>()

/**
 * The user to keep showing when there is no session but only because of the
 * network: the access token expired and the refresh couldn't reach Supabase.
 * auth-js keeps the session in storage then, yet reports null with a
 * retryable error (and sends no SIGNED_OUT). The stored user carries on
 * local-only; the engine keeps retrying, and the real session arrives with
 * TOKEN_REFRESHED. Null with no error means no session is stored at all (a
 * real sign-out), so being offline is not enough. A sign-out also sets
 * meta.userId to null first, so an interrupted one stays signed out.
 */
async function offlineUser(error: unknown): Promise<string | null> {
  if (!isAuthRetryableFetchError(error)) return null
  try {
    return (await db.meta.get('userId'))?.value ?? null
  } catch {
    return null
  }
}

export function useSession(): SessionState {
  const [state, setState] = useState<SessionState>({ userId: null, loading: true })

  useEffect(() => {
    let active = true
    // Bumped by every decisive auth event, so slower async checks that
    // started before it don't overwrite it.
    let gen = 0
    let localOnly = false

    const show = (userId: string | null) => {
      if (active) setState({ userId, loading: false })
    }
    const withSession = (session: Session) => {
      gen++
      const recovered = localOnly
      localOnly = false
      show(session.user.id)
      // Back from local-only: send what queued up without waiting for a trigger.
      if (recovered) getEngine().syncNow().catch(() => {})
    }
    const signedOut = () => {
      gen++
      localOnly = false
      haltEngine()
      show(null)
    }
    const noSession = async (error: unknown) => {
      const mine = gen
      const userId = await offlineUser(error)
      if (!active || mine !== gen) return
      localOnly = userId !== null
      show(userId)
    }

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return
      if (session) withSession(session)
      else if (event === 'SIGNED_OUT') signedOut()
      // INITIAL_SESSION with null carries no error; getSession below decides.
    })
    supabase.auth.getSession().then(
      ({ data: { session }, error }) => {
        if (!active || gen !== 0) return
        if (session) withSession(session)
        else void noSession(error)
      },
      (e: unknown) => {
        if (active && gen === 0) void noSession(e)
      },
    )

    // Local-only and the signal is back: if the session turns out to be
    // really gone (not just unreachable), show sign-in.
    const onOnline = () => {
      if (!localOnly) return
      const mine = gen
      supabase.auth.getSession().then(
        ({ data: { session }, error }) => {
          if (!active || mine !== gen || !localOnly) return
          if (session) withSession(session)
          else if (!isAuthRetryableFetchError(error)) signedOut()
        },
        () => {},
      )
    }
    window.addEventListener('online', onOnline)
    signedOutListeners.add(signedOut)

    return () => {
      active = false
      window.removeEventListener('online', onOnline)
      signedOutListeners.delete(signedOut)
      data.subscription.unsubscribe()
    }
  }, [])

  return state
}

/** Stops syncing, waits for any running pass to finish, then removes every locally stored row. */
export async function clearLocalData(): Promise<void> {
  haltEngine()
  await getEngine().idle()
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((t) => t.clear()))
  })
}

/**
 * Signs this device out and wipes the local database. Unsynced changes would
 * be lost, so it asks first; returns false if the user cancelled. Works
 * offline: the 'local' scope drops the session before any request is made.
 * With `force` the caller has already asked, so the browser dialog is skipped.
 */
export async function signOut(opts: { force?: boolean } = {}): Promise<boolean> {
  const pending = await db.outbox.count()
  if (!opts.force && pending > 0 && !window.confirm(`${pending} change(s) haven't synced yet and will be lost. Sign out anyway?`)) {
    return false
  }
  for (const cb of signedOutListeners) cb()
  // Mark the local data as signed out before the revoke request: if the app
  // is killed while it hangs, the next start must not bring this user back,
  // and the next sign-in wipes the leftovers (Signed compares meta.userId).
  await db.meta.put({ key: 'userId', value: null })
  try {
    await supabase.auth.signOut({ scope: 'local' })
  } catch {
    // Signed out of this device regardless; the server revoke is best effort.
  }
  await clearLocalData()
  return true
}
