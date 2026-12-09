import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { supabase } from '../lib/supabase'
import type { Item, List, Profile } from '../domain/types'
import { db, type Notice } from './db'
import { SupabaseServer } from './server'
import { SyncEngine, type SyncStatus } from './sync'

let engine: SyncEngine | null = null
let stopEngine: (() => void) | null = null

/** The single sync engine, created on first use. */
export function getEngine(): SyncEngine {
  engine ??= new SyncEngine(db, new SupabaseServer(supabase))
  return engine
}

/** Replaces the engine (tests only). Pass null to reset. */
export function setEngineForTests(e: SyncEngine | null): void {
  stopEngine?.()
  stopEngine = null
  engine = e
}

/** Starts the engine's background syncing. Returns a function that stops it. */
export function startEngine(): () => void {
  stopEngine?.()
  const stop = getEngine().start()
  const wrapped = () => {
    stop()
    if (stopEngine === wrapped) stopEngine = null
  }
  stopEngine = wrapped
  return wrapped
}

/** Stops background syncing, if it is running. */
export function haltEngine(): void {
  stopEngine?.()
}

/** The signed-in user's id, null if unknown, undefined while loading. */
export function useMe(): string | null {
  return useLiveQuery(async () => (await db.meta.get('userId'))?.value ?? null, [], null) ?? null
}

export function useProfiles(): Profile[] {
  return useLiveQuery(() => db.profiles.toArray(), [], [] as Profile[])
}

export function useLists(): List[] {
  return useLiveQuery(() => db.lists.toArray(), [], [] as List[])
}

export function useItems(): Item[] {
  return useLiveQuery(() => db.items.toArray(), [], [] as Item[])
}

/** Everything a screen needs, read in one go so it is never half loaded. undefined until it has. */
export function useStore(): { me: string | null; profiles: Profile[]; lists: List[]; items: Item[] } | undefined {
  return useLiveQuery(async () => {
    const [me, profiles, lists, items] = await Promise.all([
      db.meta.get('userId'),
      db.profiles.toArray(),
      db.lists.toArray(),
      db.items.toArray(),
    ])
    return { me: me?.value ?? null, profiles, lists, items }
  }, [])
}

export function useNotices(): Notice[] {
  return useLiveQuery(() => db.notices.toArray(), [], [] as Notice[])
}

export function useSyncStatus(): SyncStatus {
  const e = getEngine()
  const [status, setStatus] = useState<SyncStatus>(e.status)
  useEffect(() => {
    setStatus(e.status)
    return e.subscribe(setStatus)
  }, [e])
  return status
}
