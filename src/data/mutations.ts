// Offline-capable item mutations. Each one applies the change to Dexie and
// appends the matching RPC to the outbox in a single transaction, so the UI
// updates at once and the sync engine sends the change when it can. The
// server re-checks everything and resolves clashes; this side is optimistic.

import { v4 as uuidv4 } from 'uuid'
import { todayLocal } from '../domain/dates'
import { nextDueDate, nextOccurrenceId } from '../domain/recurrence'
import { TAG_MAX } from '../domain/tags'
import type { Item, Repeat, RepeatAssign } from '../domain/types'
import { db as defaultDb, type ElListDB } from './db'
import type { ItemRpc } from './server'

export interface MutationOptions {
  db?: ElListDB
}

export type ItemPatch = Partial<Pick<Item, 'text' | 'assignee_id' | 'due_date' | 'repeat' | 'repeat_assign' | 'note' | 'tag'>>

const EDITABLE_FIELDS = ['text', 'assignee_id', 'due_date', 'repeat', 'repeat_assign', 'note', 'tag'] as const
const TEXT_MAX = 500
const NOTE_MAX = 1000

/** Length in characters (code points), as Postgres char_length counts it. */
const charLength = (s: string) => [...s].length

function cleanText(text: string): string {
  const trimmed = text.trim()
  if (trimmed === '') throw new Error('text is required')
  if (charLength(trimmed) > TEXT_MAX) throw new Error('text is too long')
  return trimmed
}

function cleanNote(note: string | null | undefined): string | null {
  const trimmed = (note ?? '').trim()
  if (charLength(trimmed) > NOTE_MAX) throw new Error('note is too long')
  return trimmed === '' ? null : trimmed
}

function cleanTag(tag: string | null | undefined): string | null {
  const trimmed = (tag ?? '').trim()
  if (charLength(trimmed) > TAG_MAX) throw new Error('tag is too long')
  return trimmed === '' ? null : trimmed
}

function checkRepeat(repeat: Repeat | null, dueDate: string | null): void {
  if (repeat !== null && dueDate === null) throw new Error('a repeat needs a due date')
}

/** Field clocks stamped with `ts`, the same marks the server leaves in field_clock. */
function clocks(fields: readonly string[], ts: string): Record<string, string> {
  return Object.fromEntries(fields.map((f) => [f, ts]))
}

interface Tx {
  db: ElListDB
  userId: string
  /** ISO timestamp of this mutation: the local timestamps and p_client_ts. */
  now: string
  getItem(id: string): Promise<Item>
  enqueue(rpc: ItemRpc, args: Record<string, unknown>, itemIds: string[]): Promise<void>
}

/** Runs `fn` in one rw transaction over items, outbox and meta. */
function mutate(opts: MutationOptions | undefined, fn: (tx: Tx) => Promise<void>): Promise<void> {
  const db = opts?.db ?? defaultDb
  return db.transaction('rw', [db.items, db.outbox, db.meta], async () => {
    const userId = (await db.meta.get('userId'))?.value
    if (!userId) throw new Error('not signed in')
    await fn({
      db,
      userId,
      now: new Date().toISOString(),
      async getItem(id) {
        const item = await db.items.get(id)
        if (!item) throw new Error('item not found')
        return item
      },
      async enqueue(rpc, args, itemIds) {
        const mutationId = uuidv4()
        await db.outbox.add({ mutationId, rpc, args: { p_mutation_id: mutationId, ...args }, itemIds, attempts: 0 })
      },
    })
  })
}

export async function addItem(
  input: {
    listId: string
    text: string
    assigneeId?: string | null
    dueDate?: string | null
    repeat?: Repeat | null
    repeatAssign?: RepeatAssign
    note?: string | null
    tag?: string | null
  },
  opts?: MutationOptions,
): Promise<string> {
  const text = cleanText(input.text)
  const note = cleanNote(input.note)
  const tag = cleanTag(input.tag)
  const assigneeId = input.assigneeId ?? null
  const dueDate = input.dueDate ?? null
  const repeat = input.repeat ?? null
  const repeatAssign = input.repeatAssign ?? 'same'
  checkRepeat(repeat, dueDate)
  const id = uuidv4()

  await mutate(opts, async ({ db, userId, now, enqueue }) => {
    await db.items.add({
      id,
      list_id: input.listId,
      text,
      assignee_id: assigneeId,
      due_date: dueDate,
      repeat,
      repeat_assign: repeatAssign,
      note,
      tag,
      completed_at: null,
      completed_by: null,
      created_by: userId,
      created_at: now,
      updated_at: now,
      deleted_at: null,
      field_clock: clocks(EDITABLE_FIELDS, now),
    })
    await enqueue(
      'add_item',
      {
        p_item_id: id,
        p_list_id: input.listId,
        p_text: text,
        p_assignee_id: assigneeId,
        p_due_date: dueDate,
        p_repeat: repeat,
        p_repeat_assign: repeatAssign,
        p_note: note,
        p_client_ts: now,
        // Sent only when set, so adding still works on a server from before tags.
        ...(tag !== null ? { p_tag: tag } : {}),
      },
      [id],
    )
  })
  return id
}

export async function patchItem(id: string, patch: ItemPatch, opts?: MutationOptions): Promise<void> {
  const clean: ItemPatch = {}
  for (const key of EDITABLE_FIELDS) {
    if (patch[key] === undefined) continue
    if (key === 'text') clean.text = cleanText(patch.text!)
    else if (key === 'note') clean.note = cleanNote(patch.note)
    else if (key === 'tag') clean.tag = cleanTag(patch.tag)
    else Object.assign(clean, { [key]: patch[key] })
  }
  const fields = Object.keys(clean)
  if (fields.length === 0) return

  await mutate(opts, async ({ db, now, getItem, enqueue }) => {
    const item = await getItem(id)
    if (item.deleted_at !== null) return // the server ignores edits to deleted items too
    const updated: Item = { ...item, ...clean }
    checkRepeat(updated.repeat, updated.due_date)
    updated.updated_at = now
    updated.field_clock = { ...item.field_clock, ...clocks(fields, now) }
    await db.items.put(updated)
    await enqueue('patch_item', { p_item_id: id, p_patch: clean, p_client_ts: now }, [id])
  })
}

/**
 * Ticks an item. A repeating item also gets its next occurrence straight away,
 * with the same deterministic id and due date the server will give it, so it
 * shows up offline and the server's copy later lands on top of it.
 */
export async function completeItem(id: string, opts?: MutationOptions): Promise<void> {
  await mutate(opts, async ({ db, userId, now, getItem, enqueue }) => {
    const item = await getItem(id)
    if (item.deleted_at !== null || item.completed_at !== null) return
    const today = todayLocal()
    await db.items.put({
      ...item,
      completed_at: now,
      completed_by: userId,
      updated_at: now,
      field_clock: { ...item.field_clock, completed: now },
    })

    const itemIds = [id]
    if (item.repeat !== null && item.due_date !== null) {
      const nextId = nextOccurrenceId(id)
      itemIds.push(nextId)
      if (!(await db.items.get(nextId))) {
        await db.items.add({
          id: nextId,
          list_id: item.list_id,
          text: item.text,
          assignee_id: item.repeat_assign === 'same' ? item.assignee_id : null,
          due_date: nextDueDate(item.due_date, item.repeat, today),
          repeat: item.repeat,
          repeat_assign: item.repeat_assign,
          note: item.note,
          tag: item.tag ?? null,
          completed_at: null,
          completed_by: null,
          created_by: item.created_by,
          created_at: now,
          updated_at: now,
          deleted_at: null,
          field_clock: {},
        })
      }
    }
    await enqueue('complete_item', { p_item_id: id, p_today: today, p_client_ts: now }, itemIds)
  })
}

export async function uncompleteItem(id: string, opts?: MutationOptions): Promise<void> {
  await mutate(opts, async ({ db, now, getItem, enqueue }) => {
    const item = await getItem(id)
    if (item.deleted_at !== null || item.completed_at === null) return
    await db.items.put({
      ...item,
      completed_at: null,
      completed_by: null,
      updated_at: now,
      field_clock: { ...item.field_clock, completed: now },
    })
    await enqueue('uncomplete_item', { p_item_id: id, p_client_ts: now }, [id])
  })
}

/**
 * Soft-deletes an item. Like the server, it also deletes the item's next
 * occurrence if that is still open and nobody has touched it.
 * delete_item takes no p_client_ts: a delete always wins.
 */
export async function deleteItem(id: string, opts?: MutationOptions): Promise<void> {
  await mutate(opts, async ({ db, now, getItem, enqueue }) => {
    const item = await getItem(id)
    if (item.deleted_at !== null) return
    await db.items.put({ ...item, deleted_at: now, updated_at: now })

    const itemIds = [id]
    const next = await db.items.get(nextOccurrenceId(id))
    if (
      next &&
      next.deleted_at === null &&
      next.completed_at === null &&
      Object.keys(next.field_clock ?? {}).length === 0
    ) {
      await db.items.put({ ...next, deleted_at: now, updated_at: now })
      itemIds.push(next.id)
    }
    await enqueue('delete_item', { p_item_id: id }, itemIds)
  })
}
