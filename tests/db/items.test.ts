// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite'
import { v4 as uuidv4, v5 as uuidv5 } from 'uuid'
import { beforeAll, describe, expect, it } from 'vitest'
import cases from '../fixtures/recurrence-cases.json'
import { STRANGER, USER_A, USER_B, addUser, asUser, createTestDb } from './harness'

const L = '10000000-0000-4000-8000-000000000001' // B's private list
const S = '10000000-0000-4000-8000-000000000002' // B's shared list
const i1 = '20000000-0000-4000-8000-000000000001' // on L, assigned to A
const i2 = '20000000-0000-4000-8000-000000000002' // on L, unassigned

const NEXT_NS = '6ba7b811-9dad-11d1-80b4-00c04fd430c8'
const nextId = (itemId: string) => uuidv5(`${itemId}:next`, NEXT_NS)

const T0 = '2026-12-07T09:00:00Z'
const T1 = '2026-12-07T10:00:00Z'
const T2 = '2026-12-07T11:00:00Z'
const T3 = '2026-12-07T12:00:00Z'

type ItemRow = {
  id: string
  list_id: string
  text: string
  assignee_id: string | null
  due_date: string | null
  repeat: string | null
  repeat_assign: string
  note: string | null
  completed_at: Date | null
  completed_by: string | null
  created_by: string
  deleted_at: Date | null
  field_clock: Record<string, string>
}

type NewItem = {
  item?: string
  list?: string
  text?: string | null
  assignee?: string | null
  due?: string | null
  repeat?: string | null
  repeatAssign?: string | null
  note?: string | null
  ts?: string
}

let db: PGlite

async function rpc(user: string | null, sql: string, params: unknown[]): Promise<void> {
  await asUser(db, user, () => db.query(sql, params))
}

/** Calls add_item and returns the item id. Pass `mutation` to replay a specific mutation. */
async function addItem(user: string | null, o: NewItem = {}, mutation = uuidv4()): Promise<string> {
  const item = o.item ?? uuidv4()
  await rpc(user, 'select add_item($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
    mutation,
    item,
    o.list ?? S,
    o.text === undefined ? 'thing' : o.text,
    o.assignee ?? null,
    o.due ?? null,
    o.repeat ?? null,
    o.repeatAssign === undefined ? 'same' : o.repeatAssign,
    o.note ?? null,
    o.ts ?? T0,
  ])
  return item
}

const patchItem = (user: string | null, item: string, patch: unknown, ts: string, mutation = uuidv4()) =>
  rpc(user, 'select patch_item($1, $2, $3::jsonb, $4)', [mutation, item, JSON.stringify(patch), ts])

const completeItem = (user: string | null, item: string, today = '2026-12-01', mutation = uuidv4(), ts = T1) =>
  rpc(user, 'select complete_item($1, $2, $3, $4)', [mutation, item, today, ts])

const uncompleteItem = (user: string | null, item: string, mutation = uuidv4(), ts = T2) =>
  rpc(user, 'select uncomplete_item($1, $2, $3)', [mutation, item, ts])

const deleteItem = (user: string | null, item: string, mutation = uuidv4()) =>
  rpc(user, 'select delete_item($1, $2)', [mutation, item])

async function row(id: string): Promise<ItemRow | undefined> {
  const res = await db.query<ItemRow>(
    `select id, list_id, text, assignee_id, due_date::text as due_date, repeat, repeat_assign, note,
            completed_at, completed_by, created_by, deleted_at, field_clock
       from items where id = $1`,
    [id],
  )
  return res.rows[0]
}

async function count(sql: string, params: unknown[]): Promise<number> {
  const res = await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)
  return res.rows[0].n
}

beforeAll(async () => {
  db = await createTestDb()
  await addUser(db, USER_A, 'A')
  await addUser(db, USER_B, 'B')
  // A signed-in non-member: in auth.users but without a profile.
  await db.query('insert into auth.users (id) values ($1)', [STRANGER])
  await db.query('delete from profiles where id = $1', [STRANGER])

  await db.query(
    `insert into lists (id, name, owner_id, is_household, is_shared) values
       ($1, 'Private', $3, false, false),
       ($2, 'Shared',  $3, false, true)`,
    [L, S, USER_B],
  )
  await db.query(
    `insert into items (id, list_id, text, assignee_id, created_by) values
       ($1, $3, 'assigned to A', $4::uuid, $5::uuid),
       ($2, $3, 'unassigned',    null,     $5::uuid)`,
    [i1, i2, L, USER_A, USER_B],
  )
})

describe('next_due_date', () => {
  it.each(cases)('next_due_date $due $repeat today=$today → $expected', async (c) => {
    const r = await db.query<{ d: string }>('select next_due_date($1, $2, $3)::text d', [c.due, c.repeat, c.today])
    expect(r.rows[0].d).toBe(c.expected)
  })

  it('rejects an unknown repeat', async () => {
    await expect(db.query("select next_due_date('2026-12-01', 'hourly', '2026-12-01')")).rejects.toThrow(/invalid/)
  })
})

describe('add_item', () => {
  it('add_item replayed with the same mutation id inserts once', async () => {
    const mutation = uuidv4()
    const item = uuidv4()
    await addItem(USER_A, { item, text: '  milk  ', note: '   ' }, mutation)
    await addItem(USER_A, { item, text: 'changed on replay' }, mutation)
    expect(await count('select 1 from items where id = $1', [item])).toBe(1)
    expect(await row(item)).toMatchObject({ text: 'milk', note: null, list_id: S, created_by: USER_A })
  })

  it('stores a trimmed note and stamps every field with the client time', async () => {
    const item = await addItem(USER_A, { note: '  semi-skimmed  ', ts: T0 })
    const r = await row(item)
    expect(r?.note).toBe('semi-skimmed')
    expect(Object.keys(r!.field_clock).sort()).toEqual(
      ['assignee_id', 'due_date', 'note', 'repeat', 'repeat_assign', 'tag', 'text'].sort(),
    )
    expect(new Date(r!.field_clock.text).toISOString()).toBe(new Date(T0).toISOString())
  })

  it('add_item into partner private list is forbidden', async () => {
    await expect(addItem(USER_A, { list: L })).rejects.toThrow(/forbidden/)
  })

  it('add_item into a list that does not exist is forbidden', async () => {
    await expect(addItem(USER_A, { list: uuidv4() })).rejects.toThrow(/forbidden/)
  })

  it('owner may add to their private list and assign it to the partner', async () => {
    const item = await addItem(USER_B, { list: L, assignee: USER_A })
    expect(await row(item)).toMatchObject({ list_id: L, assignee_id: USER_A })
  })

  it('rejects bad input as invalid', async () => {
    const bad: NewItem[] = [
      { text: '   ' },
      { text: null },
      { text: 'x'.repeat(501) },
      { note: 'x'.repeat(1001) },
      { repeat: 'weekly' }, // repeat needs a due date
      { repeat: 'hourly', due: '2026-12-01' },
      { repeatAssign: 'other' },
      { assignee: STRANGER }, // not a member
    ]
    for (const o of bad) {
      await expect(addItem(USER_A, o), JSON.stringify(o)).rejects.toThrow(/invalid/)
    }
  })

  it('sets created_at to the client time, so items added offline keep their order', async () => {
    const first = await addItem(USER_A, { text: 'first', ts: '2026-12-01T08:00:00Z' })
    const second = await addItem(USER_A, { text: 'second', ts: '2026-12-01T08:00:05Z' })
    const res = await db.query<{ id: string; created_at: Date }>(
      'select id, created_at from items where id = any($1::uuid[]) order by created_at',
      [[first, second]],
    )
    expect(res.rows.map((r) => r.id)).toEqual([first, second])
    expect(res.rows[0].created_at.toISOString()).toBe('2026-12-01T08:00:00.000Z')
  })

  it('a failed call does not consume its mutation id', async () => {
    const mutation = uuidv4()
    await expect(addItem(USER_A, { text: ' ' }, mutation)).rejects.toThrow(/invalid/)
    const item = await addItem(USER_A, { text: 'retry' }, mutation)
    expect((await row(item))?.text).toBe('retry')
  })
})

describe('patch_item', () => {
  it('older patch does not overwrite a newer field', async () => {
    const item = await addItem(USER_A, { text: 'original', ts: T0 })
    await patchItem(USER_A, item, { text: 'new' }, T2)
    await patchItem(USER_B, item, { text: 'old', note: 'from B' }, T1)
    const r = await row(item)
    expect(r?.text).toBe('new')
    expect(r?.note).toBe('from B')
    expect(new Date(r!.field_clock.text).toISOString()).toBe(new Date(T2).toISOString())
    expect(new Date(r!.field_clock.note).toISOString()).toBe(new Date(T1).toISOString())
  })

  it('applies every allowed field, trimming text and note', async () => {
    const item = await addItem(USER_A, { ts: T0 })
    await patchItem(
      USER_A,
      item,
      {
        text: '  bins out ',
        assignee_id: USER_B,
        due_date: '2026-12-10',
        repeat: 'weekly',
        repeat_assign: 'anyone',
        note: '  green bin  ',
      },
      T1,
    )
    expect(await row(item)).toMatchObject({
      text: 'bins out',
      assignee_id: USER_B,
      due_date: '2026-12-10',
      repeat: 'weekly',
      repeat_assign: 'anyone',
      note: 'green bin',
    })
    await patchItem(USER_A, item, { note: ' ', repeat: null, assignee_id: null }, T2)
    expect(await row(item)).toMatchObject({ note: null, repeat: null, assignee_id: null })
  })

  it('patch replayed with the same mutation id applies once', async () => {
    const item = await addItem(USER_A, { ts: T0 })
    const mutation = uuidv4()
    await patchItem(USER_A, item, { text: 'first' }, T3, mutation)
    await db.query("update items set text = 'reset', field_clock = '{}' where id = $1", [item])
    await patchItem(USER_A, item, { text: 'first' }, T3, mutation)
    expect((await row(item))?.text).toBe('reset')
  })

  it('assignee-only can edit note but not text, and cannot delete', async () => {
    await patchItem(USER_A, i1, { note: 'on my way' }, T1)
    expect((await row(i1))?.note).toBe('on my way')
    for (const patch of [{ text: 'x' }, { note: 'y', text: 'x' }, { assignee_id: null }, { due_date: null }]) {
      await expect(patchItem(USER_A, i1, patch, T2), JSON.stringify(patch)).rejects.toThrow(/forbidden/)
    }
    await expect(deleteItem(USER_A, i1)).rejects.toThrow(/forbidden/)
    expect(await row(i1)).toMatchObject({ text: 'assigned to A', assignee_id: USER_A, deleted_at: null })
  })

  it('patch with unknown key is invalid', async () => {
    const item = await addItem(USER_A)
    await expect(patchItem(USER_A, item, { colour: 'red' }, T1)).rejects.toThrow(/invalid/)
  })

  it('patch with a bad value or a non-object patch is invalid', async () => {
    const item = await addItem(USER_A, { ts: T0 })
    const bad: unknown[] = [
      { text: '  ' },
      { text: null },
      { text: 5 },
      { repeat: 'hourly' },
      { repeat: 'weekly' }, // no due date
      { repeat_assign: null },
      { due_date: 'not a date' },
      { assignee_id: 'not a uuid' },
      { assignee_id: STRANGER },
      ['text'],
      'text',
    ]
    for (const patch of bad) {
      await expect(patchItem(USER_A, item, patch, T1), JSON.stringify(patch)).rejects.toThrow(/invalid/)
    }
  })

  it('a stale patch with a bad value is still invalid', async () => {
    const item = await addItem(USER_A, { ts: T2 })
    const bad: unknown[] = [
      { due_date: 'garbage' },
      { assignee_id: 'not a uuid' },
      { assignee_id: STRANGER },
      { repeat: 'hourly' },
      { repeat_assign: 'other' },
      { text: '   ' },
      { text: 'x'.repeat(501) },
      { note: 'x'.repeat(1001) },
    ]
    for (const patch of bad) {
      // T1 is older than every field's clock (T2), so none of these would apply.
      await expect(patchItem(USER_A, item, patch, T1), JSON.stringify(patch)).rejects.toThrow(/invalid/)
    }
  })

  it('an item the caller cannot see is not found', async () => {
    await expect(patchItem(USER_A, i2, { note: 'x' }, T1)).rejects.toThrow(/not_found/)
    await expect(patchItem(USER_A, uuidv4(), { note: 'x' }, T1)).rejects.toThrow(/not_found/)
    await expect(completeItem(USER_A, i2)).rejects.toThrow(/not_found/)
    await expect(uncompleteItem(USER_A, i2)).rejects.toThrow(/not_found/)
    await expect(deleteItem(USER_A, i2)).rejects.toThrow(/not_found/)
  })
})

describe('complete_item and uncomplete_item', () => {
  it('completing a repeating item twice creates exactly one next occurrence', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly', note: 'blue bin', text: 'Bins' })
    const m1 = uuidv4()
    await completeItem(USER_A, item, '2026-12-01', m1, T1)
    await completeItem(USER_B, item, '2026-12-01', uuidv4(), T2)
    await completeItem(USER_A, item, '2026-12-01', m1, T1)

    expect(await count('select 1 from items where list_id = $1 and text = $2', [S, 'Bins'])).toBe(2)
    const original = await row(item)
    expect(original?.completed_at?.toISOString()).toBe(new Date(T1).toISOString())
    expect(original?.completed_by).toBe(USER_A)

    const next = await row(nextId(item))
    expect(next).toMatchObject({
      list_id: S,
      text: 'Bins',
      due_date: '2026-12-08',
      repeat: 'weekly',
      repeat_assign: 'same',
      note: 'blue bin',
      completed_at: null,
      completed_by: null,
      created_by: USER_A,
      deleted_at: null,
    })
  })

  it('the next occurrence keeps the original creator, not the completer', async () => {
    const item = await addItem(USER_B, { due: '2026-12-01', repeat: 'daily' })
    await completeItem(USER_A, item, '2026-12-05')
    expect(await row(nextId(item))).toMatchObject({ created_by: USER_B, due_date: '2026-12-05' })
  })

  it('repeat_assign anyone makes the next occurrence unassigned', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly', repeatAssign: 'anyone', assignee: USER_B })
    await completeItem(USER_B, item)
    expect((await row(nextId(item)))?.assignee_id).toBeNull()
  })

  it('repeat_assign same keeps the assignee', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly', repeatAssign: 'same', assignee: USER_B })
    await completeItem(USER_B, item)
    expect((await row(nextId(item)))?.assignee_id).toBe(USER_B)
  })

  it('completing a non-repeating item creates nothing else', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01' })
    await completeItem(USER_A, item)
    expect(await row(nextId(item))).toBeUndefined()
    expect((await row(item))?.completed_by).toBe(USER_A)
  })

  it('uncomplete clears the tick and leaves the next occurrence alone', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly' })
    await completeItem(USER_A, item)
    await uncompleteItem(USER_B, item)
    expect(await row(item)).toMatchObject({ completed_at: null, completed_by: null })
    expect(await row(nextId(item))).toMatchObject({ due_date: '2026-12-08', deleted_at: null })

    // Ticking again does not make a second next occurrence.
    await completeItem(USER_A, item, '2026-12-01', uuidv4(), T3)
    expect(await count('select 1 from items where id = $1', [nextId(item)])).toBe(1)
  })

  it('a replayed complete does not undo a later uncomplete', async () => {
    const item = await addItem(USER_A)
    const m1 = uuidv4()
    await completeItem(USER_A, item, '2026-12-01', m1)
    await uncompleteItem(USER_A, item)
    // Clear the clock so only the mutation ledger can stop the replay.
    await db.query("update items set field_clock = '{}' where id = $1", [item])
    await completeItem(USER_A, item, '2026-12-01', m1)
    expect((await row(item))?.completed_at).toBeNull()
  })

  it('an untick with an older timestamp does not clear a newer tick', async () => {
    const item = await addItem(USER_A)
    await completeItem(USER_B, item, '2026-12-01', uuidv4(), T2)
    await uncompleteItem(USER_A, item, uuidv4(), T1)
    const r = await row(item)
    expect(r?.completed_at?.toISOString()).toBe(new Date(T2).toISOString())
    expect(r?.completed_by).toBe(USER_B)
    expect(new Date(r!.field_clock.completed).toISOString()).toBe(new Date(T2).toISOString())
  })

  it('a tick with an older timestamp does not override a newer untick', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly' })
    await completeItem(USER_A, item, '2026-12-01', uuidv4(), T1)
    await uncompleteItem(USER_B, item, uuidv4(), T3)
    await completeItem(USER_A, item, '2026-12-01', uuidv4(), T2)
    const r = await row(item)
    expect(r).toMatchObject({ completed_at: null, completed_by: null })
    expect(new Date(r!.field_clock.completed).toISOString()).toBe(new Date(T3).toISOString())
    expect(await count('select 1 from items where id = $1', [nextId(item)])).toBe(1)
  })

  it('a stale tick on a never-ticked item does not create a next occurrence', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly' })
    await uncompleteItem(USER_B, item, uuidv4(), T3) // nothing to clear, but it stamps the clock
    await completeItem(USER_A, item, '2026-12-01', uuidv4(), T2)
    expect((await row(item))?.completed_at).toBeNull()
    expect(await row(nextId(item))).toBeUndefined()
  })

  it('a newer tick on an already ticked item keeps the first tick and makes no second occurrence', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly' })
    await completeItem(USER_A, item, '2026-12-01', uuidv4(), T1)
    await completeItem(USER_B, item, '2026-12-01', uuidv4(), T2)
    const r = await row(item)
    expect(r?.completed_at?.toISOString()).toBe(new Date(T1).toISOString())
    expect(r?.completed_by).toBe(USER_A)
    expect(new Date(r!.field_clock.completed).toISOString()).toBe(new Date(T2).toISOString())
    expect(await count('select 1 from items where id = $1', [nextId(item)])).toBe(1)
  })

  it('assignee-only can tick and untick an item on the partner private list', async () => {
    await completeItem(USER_A, i1)
    expect((await row(i1))?.completed_by).toBe(USER_A)
    await uncompleteItem(USER_A, i1)
    expect(await row(i1)).toMatchObject({ completed_at: null, completed_by: null })
  })
})

describe('delete_item', () => {
  it('delete wins over a later complete', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly' })
    await deleteItem(USER_B, item)
    await completeItem(USER_A, item)
    const r = await row(item)
    expect(r?.deleted_at).not.toBeNull()
    expect(r?.completed_at).toBeNull()
    expect(await row(nextId(item))).toBeUndefined()
  })

  it('deleting a ticked repeating item also deletes its untouched next occurrence', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly' })
    await completeItem(USER_A, item)
    await deleteItem(USER_B, item)
    expect((await row(item))?.deleted_at).not.toBeNull()
    expect((await row(nextId(item)))?.deleted_at).not.toBeNull()
  })

  it('a next occurrence someone has edited survives deleting the original', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly' })
    await completeItem(USER_A, item)
    await patchItem(USER_B, nextId(item), { note: 'bring the blue bin too' }, T2)
    await deleteItem(USER_A, item)
    expect((await row(item))?.deleted_at).not.toBeNull()
    expect(await row(nextId(item))).toMatchObject({ deleted_at: null, note: 'bring the blue bin too' })
  })

  it('a next occurrence that was ticked and unticked survives deleting the original', async () => {
    const item = await addItem(USER_A, { due: '2026-12-01', repeat: 'weekly' })
    await completeItem(USER_A, item)
    await completeItem(USER_B, nextId(item), '2026-12-01', uuidv4(), T2)
    await uncompleteItem(USER_B, nextId(item), uuidv4(), T3)
    await deleteItem(USER_A, item)
    expect((await row(nextId(item)))?.deleted_at).toBeNull()
  })

  it('every other call on a deleted item is a silent no-op', async () => {
    const item = await addItem(USER_A, { text: 'keep', ts: T0 })
    await completeItem(USER_A, item)
    await deleteItem(USER_A, item)
    const deletedAt = (await row(item))?.deleted_at
    await patchItem(USER_B, item, { text: 'changed', note: 'n' }, T3)
    await uncompleteItem(USER_B, item)
    await deleteItem(USER_B, item)
    const r = await row(item)
    expect(r).toMatchObject({ text: 'keep', note: null, deleted_at: deletedAt })
    expect(r?.completed_at).not.toBeNull()
  })
})

describe('access', () => {
  it('a signed-in non-member is forbidden from every function', async () => {
    const item = await addItem(USER_A)
    const calls: [string, () => Promise<unknown>][] = [
      ['add_item', () => addItem(STRANGER)],
      ['patch_item', () => patchItem(STRANGER, item, { note: 'x' }, T1)],
      ['complete_item', () => completeItem(STRANGER, item)],
      ['uncomplete_item', () => uncompleteItem(STRANGER, item)],
      ['delete_item', () => deleteItem(STRANGER, item)],
    ]
    for (const [name, call] of calls) {
      await expect(call(), name).rejects.toThrow(/forbidden/)
    }
  })

  it('anonymous users cannot call any item function', async () => {
    const item = await addItem(USER_A)
    const calls: [string, () => Promise<unknown>][] = [
      ['add_item', () => addItem(null)],
      ['patch_item', () => patchItem(null, item, { note: 'x' }, T1)],
      ['complete_item', () => completeItem(null, item)],
      ['uncomplete_item', () => uncompleteItem(null, item)],
      ['delete_item', () => deleteItem(null, item)],
      ['next_due_date', () => rpc(null, "select next_due_date('2026-12-01', 'daily', '2026-12-01')", [])],
    ]
    for (const [name, call] of calls) {
      await expect(call(), name).rejects.toThrow(/permission denied for function/)
    }
  })

  it('only the public client functions are executable by authenticated users', async () => {
    const res = await db.query<{ proname: string }>(
      `select p.proname
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and has_function_privilege('authenticated', p.oid, 'execute')
          and p.proname not in ('is_member', 'can_see_list', 'can_edit_item')
          -- uuid-ossp lives in public in the harness (extensions on Supabase)
          and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
        order by 1`,
    )
    expect(res.rows.map((r) => r.proname)).toEqual([
      'add_item',
      'complete_item',
      'create_list',
      'delete_item',
      'delete_list',
      'next_due_date',
      'patch_item',
      'pull_changes',
      'rename_list',
      'set_list_shared',
      'uncomplete_item',
      'update_profile',
    ])
  })
})
