import Dexie, { type Table } from 'dexie'
import type { Item, List, Profile } from '../domain/types'
import type { ItemRpc } from './server'

/** A local change waiting to reach the server. */
export interface OutboxRow {
  seq?: number
  mutationId: string
  rpc: ItemRpc
  /** Named arguments for the RPC, p_* names exactly as in the SQL function. */
  args: Record<string, unknown>
  /** Items a pull must not overwrite or remove while this row is queued. */
  itemIds: string[]
  attempts: number
}

export interface MetaRow {
  key: 'lastPulledAt' | 'userId'
  value: string | null
}

export interface Notice {
  id?: number
  message: string
  at: string
  /** How many refusals this notice stands for (identical ones are merged). Missing means 1. */
  count?: number
}

/** The local store. The UI renders only from here. */
export class BlossomDB extends Dexie {
  declare profiles: Table<Profile, string>
  declare lists: Table<List, string>
  declare items: Table<Item, string>
  declare outbox: Table<OutboxRow, number>
  declare meta: Table<MetaRow, string>
  declare notices: Table<Notice, number>

  constructor(name: string) {
    super(name)
    this.version(1).stores({
      profiles: 'id',
      lists: 'id',
      items: 'id, list_id, assignee_id',
      outbox: '++seq, *itemIds',
      meta: 'key',
      notices: '++id',
    })
  }
}

export const db = new BlossomDB('blossom')
