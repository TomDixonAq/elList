// The sync engine: push the outbox, then pull. One pass runs at a time; calls
// made while a pass is running are merged into one extra pass afterwards.

import { liveQuery } from 'dexie'
import type { BlossomDB, OutboxRow } from './db'
import { RpcError, type PullResult, type RpcErrorKind, type SyncServer } from './server'

export interface SyncStatus {
  online: boolean
  /** Changes waiting in the outbox. */
  pending: number
  syncing: boolean
}

const POKE_DEBOUNCE_MS = 500
const INTERVAL_MS = 60_000

const defaultIsOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine)

function noticeFor(kind: Exclude<RpcErrorKind, 'network'>, text: string | undefined): string {
  const what = text ? `“${text}”` : 'an item'
  switch (kind) {
    case 'forbidden':
      return `A change to ${what} wasn't saved: you can no longer edit it.`
    case 'not_found':
      return `A change to ${what} wasn't saved: it's no longer available.`
    case 'invalid':
      return `A change to ${what} couldn't be saved.`
  }
}

export class SyncEngine {
  status: SyncStatus

  private readonly listeners = new Set<(s: SyncStatus) => void>()
  private running: Promise<void> | null = null
  private rerun = false

  constructor(
    private readonly db: BlossomDB,
    private readonly server: SyncServer,
    private readonly isOnline: () => boolean = defaultIsOnline,
  ) {
    this.status = { online: isOnline(), pending: 0, syncing: false }
  }

  /** Calls `cb` with the new status whenever it changes. Returns an unsubscribe function. */
  subscribe(cb: (s: SyncStatus) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  /** Resolves once any running sync pass has finished (never rejects). */
  idle(): Promise<void> {
    return this.running ? this.running.catch(() => {}) : Promise.resolve()
  }

  /** Runs a sync pass, or, if one is running, makes sure one more pass follows it. */
  syncNow(): Promise<void> {
    if (this.running) {
      this.rerun = true
      return this.running
    }
    this.running = this.runPasses()
    return this.running
  }

  /**
   * Syncs right away, then on the `online` event, when the page becomes
   * visible, on every poke (debounced), every minute, and whenever a new
   * local change lands in the outbox. Returns a function that stops it all.
   */
  start(): () => void {
    const trigger = () => {
      this.syncNow().catch((e: unknown) => console.error('Sync failed', e))
    }
    const onOnline = () => trigger()
    const onOffline = () => this.setStatus({ online: false })
    const onVisibility = () => {
      if (document.visibilityState === 'visible') trigger()
    }

    let pokeTimer: ReturnType<typeof setTimeout> | undefined
    const stopPokes = this.server.onPoke(() => {
      clearTimeout(pokeTimer)
      pokeTimer = setTimeout(trigger, POKE_DEBOUNCE_MS)
    })
    const interval = setInterval(trigger, INTERVAL_MS)
    // seq only ever grows, so a higher last seq means a new local change
    // (deletes by the push and attempts updates don't count).
    let lastSeq = -Infinity
    const outboxWatch = liveQuery(async () => ({
      count: await this.db.outbox.count(),
      last: (await this.db.outbox.orderBy('seq').lastKey()) as number | undefined,
    })).subscribe({
      next: ({ count, last }) => {
        this.setStatus({ pending: count })
        if (last !== undefined && last > lastSeq) {
          lastSeq = last
          trigger()
        }
      },
      error: (e: unknown) => console.error('Outbox watch failed', e),
    })
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisibility)

    trigger()

    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisibility)
      outboxWatch.unsubscribe()
      clearInterval(interval)
      clearTimeout(pokeTimer)
      stopPokes()
    }
  }

  /**
   * Sends the outbox in seq order. A refused row ('forbidden', 'not_found',
   * 'invalid') is dropped with a notice and the pull cursor is reset, so the
   * next pull is a full one and puts the local copy right. Returns false if it
   * stopped on a network failure.
   */
  async push(): Promise<boolean> {
    const rows = await this.db.outbox.orderBy('seq').toArray()
    for (const row of rows) {
      const kind = await this.send(row)
      if (kind === null) {
        await this.db.outbox.delete(row.seq!)
      } else if (kind === 'network') {
        await this.db.outbox.update(row.seq!, { attempts: row.attempts + 1 })
        return false
      } else {
        await this.drop(row, kind)
      }
    }
    return true
  }

  /** Pulls changes since the last pull and applies them. Throws RpcError on failure. */
  async pull(): Promise<void> {
    const since = (await this.db.meta.get('lastPulledAt'))?.value ?? null
    const result = await this.server.pull(since)
    await this.apply(result)
  }

  private async runPasses(): Promise<void> {
    this.setStatus({ syncing: true })
    try {
      do {
        this.rerun = false
        await this.pass()
      } while (this.rerun)
    } finally {
      // Same microtask as the last rerun check, so no call can slip between.
      this.running = null
      this.setStatus({ syncing: false })
    }
  }

  private async pass(): Promise<void> {
    try {
      if (!this.isOnline()) {
        this.setStatus({ online: false })
        return
      }
      if (!(await this.push())) {
        this.setStatus({ online: false })
        return
      }
      try {
        await this.pull()
      } catch (e) {
        if (e instanceof RpcError && e.kind === 'network') {
          this.setStatus({ online: false })
          return
        }
        throw e
      }
      this.setStatus({ online: true })
    } finally {
      this.setStatus({ pending: await this.db.outbox.count() })
    }
  }

  /** Sends one row. Returns null on success, otherwise the error kind. */
  private async send(row: OutboxRow): Promise<RpcErrorKind | null> {
    try {
      await this.server.rpc(row.rpc, row.args)
      return null
    } catch (e) {
      if (e instanceof RpcError) return e.kind
      throw e
    }
  }

  private async drop(row: OutboxRow, kind: Exclude<RpcErrorKind, 'network'>): Promise<void> {
    const { db } = this
    await db.transaction('rw', [db.outbox, db.notices, db.meta, db.items], async () => {
      const text = row.itemIds.length > 0 ? (await db.items.get(row.itemIds[0]))?.text : undefined
      await db.outbox.delete(row.seq!)
      await db.notices.add({ message: noticeFor(kind, text), at: new Date().toISOString() })
      await db.meta.put({ key: 'lastPulledAt', value: null })
    })
  }

  /**
   * Applies a pull in one transaction. Items that still have outbox rows are
   * protected: never overwritten, never removed, so a pending local change is
   * not rolled back. If a pulled item had to be skipped, the cursor stays put
   * so the item comes again in the next pull, after its rows have been sent.
   */
  private async apply(result: PullResult): Promise<void> {
    const { db } = this
    await db.transaction('rw', [db.profiles, db.lists, db.items, db.outbox, db.meta], async () => {
      const protectedIds = new Set((await db.outbox.orderBy('itemIds').uniqueKeys()) as string[])

      await db.profiles.bulkPut(result.profiles)
      await db.lists.bulkPut(result.lists)
      const items = result.items.filter((i) => !protectedIds.has(i.id))
      await db.items.bulkPut(items)

      const visibleLists = new Set(result.visible_list_ids)
      const goneLists = (await db.lists.toCollection().primaryKeys()).filter((id) => !visibleLists.has(id))
      await db.lists.bulkDelete(goneLists)

      const visibleItems = new Set(result.visible_item_ids)
      const goneItems = (await db.items.toCollection().primaryKeys()).filter(
        (id) => !visibleItems.has(id) && !protectedIds.has(id),
      )
      await db.items.bulkDelete(goneItems)

      if (items.length === result.items.length) {
        await db.meta.put({ key: 'lastPulledAt', value: result.server_time })
      }
    })
  }

  private setStatus(patch: Partial<SyncStatus>): void {
    const next = { ...this.status, ...patch }
    if (next.online === this.status.online && next.pending === this.status.pending && next.syncing === this.status.syncing) {
      return
    }
    this.status = next
    for (const cb of this.listeners) cb(next)
  }
}
