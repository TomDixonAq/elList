import type { SupabaseClient } from '@supabase/supabase-js'
import { v4 as uuidv4 } from 'uuid'
import type { Item, List, Profile } from '../domain/types'

/** The offline-capable item RPCs (supabase/migrations/0003_item_rpcs.sql). */
export type ItemRpc = 'add_item' | 'patch_item' | 'complete_item' | 'uncomplete_item' | 'delete_item'

/** Exactly what pull_changes returns (supabase/migrations/0004_list_rpcs.sql). */
export interface PullResult {
  server_time: string
  profiles: Profile[]
  lists: List[]
  items: Item[]
  visible_list_ids: string[]
  visible_item_ids: string[]
}

export interface SyncServer {
  rpc(name: string, args: Record<string, unknown>): Promise<void>
  pull(since: string | null): Promise<PullResult>
  /** Calls `cb` whenever the server says something changed. Returns an unsubscribe function. */
  onPoke(cb: () => void): () => void
}

export type RpcErrorKind = 'forbidden' | 'not_found' | 'invalid' | 'network'

/**
 * A failed server call. 'network' means "try again later"; every other kind
 * means the server has refused the call for good.
 */
export class RpcError extends Error {
  readonly kind: RpcErrorKind

  constructor(kind: RpcErrorKind, message: string = kind) {
    super(message)
    this.name = 'RpcError'
    this.kind = kind
  }
}

const SERVER_KINDS: readonly string[] = ['forbidden', 'not_found', 'invalid']

/**
 * Maps an error returned by supabase-js to an RpcError. The server raises
 * exactly 'forbidden', 'not_found' or 'invalid'. A status of 0 is a fetch that
 * never got an answer; 401 is an expired token that supabase-js refreshes, so
 * it is worth retrying, as are 408, 429 and 5xx. Anything else would fail the
 * same way every time, so it is 'invalid' (dropped, not retried forever).
 */
export function rpcErrorFrom(error: { message?: string | null }, status: number): RpcError {
  const message = error.message ?? ''
  if (SERVER_KINDS.includes(message)) return new RpcError(message as RpcErrorKind, message)
  if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) {
    return new RpcError('network', message || `HTTP ${status}`)
  }
  return new RpcError('invalid', message || `HTTP ${status}`)
}

/** The real server. Kept thin: everything it does is tested through the engine with a fake. */
export class SupabaseServer implements SyncServer {
  constructor(private readonly client: SupabaseClient) {}

  async rpc(name: string, args: Record<string, unknown>): Promise<void> {
    await this.call(name, args)
  }

  async pull(since: string | null): Promise<PullResult> {
    return (await this.call('pull_changes', { p_since: since })) as PullResult
  }

  onPoke(cb: () => void): () => void {
    // A unique topic: supabase-js hands back an existing channel with the same
    // topic, and removeChannel is async, so a quick stop/start (React
    // StrictMode) would otherwise reuse a subscribed channel and throw.
    const channel = this.client
      .channel(`blossom-poke-${uuidv4()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lists' }, () => cb())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, () => cb())
      .subscribe()
    return () => {
      void this.client.removeChannel(channel)
    }
  }

  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    let result: { data: unknown; error: { message?: string | null } | null; status: number }
    try {
      result = await this.client.rpc(name, args)
    } catch (e) {
      // supabase-js only throws for transport failures (aborts, timeouts).
      // Most of those come back as status 0 instead, which rpcErrorFrom
      // also treats as 'network'.
      throw new RpcError('network', e instanceof Error ? e.message : String(e))
    }
    if (result.error) throw rpcErrorFrom(result.error, result.status)
    return result.data
  }
}
