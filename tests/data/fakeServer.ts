import type { Item, List, Profile } from '../../src/domain/types'
import { RpcError, type PullResult, type RpcErrorKind, type SyncServer } from '../../src/data/server'

/**
 * In-memory SyncServer for the engine tests. It applies nothing: RPC calls are
 * recorded, and pull returns whatever the test has put in `rows`, with the
 * visible ids derived from the rows that aren't deleted.
 */
export class FakeServer implements SyncServer {
  rows: { profiles: Profile[]; lists: List[]; items: Item[] } = { profiles: [], lists: [], items: [] }
  /** When true, every call fails with a 'network' RpcError and isn't recorded. */
  offline = false
  /** Every RPC that reached the server, failed ones included, in order. */
  calls: { name: string; args: Record<string, unknown> }[] = []
  /** The `since` argument of every pull that reached the server. */
  pulls: (string | null)[] = []
  serverTime = '2026-12-07T12:00:00.000Z'

  private failures: RpcErrorKind[] = []
  private failuresAt = new Map<number, RpcErrorKind>()
  private pokeListeners = new Set<() => void>()

  /** The next call (rpc or pull) fails with this kind. Queues up if called repeatedly. */
  failNext(kind: RpcErrorKind): void {
    this.failures.push(kind)
  }

  /** The RPC that will be calls[index] (0-based) fails with this kind. */
  failCall(index: number, kind: RpcErrorKind): void {
    this.failuresAt.set(index, kind)
  }

  /** Simulates a realtime change notification. */
  poke(): void {
    for (const cb of this.pokeListeners) cb()
  }

  get pokeListenerCount(): number {
    return this.pokeListeners.size
  }

  async rpc(name: string, args: Record<string, unknown>): Promise<void> {
    this.reach()
    this.calls.push({ name, args })
    const scripted = this.failuresAt.get(this.calls.length - 1)
    if (scripted) throw new RpcError(scripted, scripted)
    this.maybeFail()
  }

  async pull(since: string | null): Promise<PullResult> {
    this.reach()
    this.pulls.push(since)
    this.maybeFail()
    const { profiles, lists, items } = structuredClone(this.rows)
    return {
      server_time: this.serverTime,
      profiles,
      lists,
      items,
      visible_list_ids: lists.filter((l) => l.deleted_at === null).map((l) => l.id),
      visible_item_ids: items.filter((i) => i.deleted_at === null).map((i) => i.id),
    }
  }

  onPoke(cb: () => void): () => void {
    this.pokeListeners.add(cb)
    return () => {
      this.pokeListeners.delete(cb)
    }
  }

  private reach(): void {
    if (this.offline) throw new RpcError('network', 'offline')
  }

  private maybeFail(): void {
    const kind = this.failures.shift()
    if (kind) throw new RpcError(kind, kind)
  }
}
