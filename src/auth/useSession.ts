import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { db } from '../data/db'
import { getEngine, haltEngine } from '../data/hooks'

export function useSession(): { session: Session | null; loading: boolean } {
  const [state, setState] = useState<{ session: Session | null; loading: boolean }>({ session: null, loading: true })

  useEffect(() => {
    let active = true
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return
      if (event === 'SIGNED_OUT') haltEngine()
      setState({ session, loading: false })
    })
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (active) setState((s) => (s.loading ? { session, loading: false } : s))
      })
      .catch(() => {
        if (active) setState((s) => (s.loading ? { session: null, loading: false } : s))
      })
    return () => {
      active = false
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

/** Signs out, stops syncing and wipes the local database. */
export async function signOut(): Promise<void> {
  haltEngine()
  try {
    await getEngine().idle()
    await supabase.auth.signOut()
  } finally {
    await clearLocalData()
  }
}
