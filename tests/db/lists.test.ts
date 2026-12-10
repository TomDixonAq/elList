// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite'
import { v4 as uuidv4 } from 'uuid'
import { beforeAll, describe, expect, it } from 'vitest'
import seedRealtime from '../../supabase/migrations/0005_seed_realtime.sql?raw'
import { STRANGER, USER_A, USER_B, addUser, asUser, createTestDb } from './harness'

const SHOPPING = '00000000-0000-4000-8000-000000000001'
const TODO = '00000000-0000-4000-8000-000000000002'

const LIST_COLUMNS = ['created_at', 'deleted_at', 'id', 'is_household', 'is_shared', 'name', 'owner_id', 'updated_at']
const ITEM_COLUMNS = [
  'assignee_id',
  'completed_at',
  'completed_by',
  'created_at',
  'created_by',
  'deleted_at',
  'due_date',
  'field_clock',
  'id',
  'list_id',
  'note',
  'repeat',
  'repeat_assign',
  'tag',
  'text',
  'updated_at',
]

type Row = Record<string, unknown> & { id: string }

type PullResult = {
  server_time: string
  profiles: Row[]
  lists: Row[]
  items: Row[]
  visible_list_ids: string[]
  visible_item_ids: string[]
}

type ListRow = {
  id: string
  name: string
  owner_id: string | null
  is_household: boolean
  is_shared: boolean
  deleted_at: Date | null
  updated_at: Date
}

let db: PGlite

async function rpc(user: string | null, sql: string, params: unknown[] = []): Promise<void> {
  await asUser(db, user, () => db.query(sql, params))
}

const createList = (user: string | null, id: string, name: unknown, isShared?: boolean | null) =>
  isShared === undefined
    ? rpc(user, 'select create_list($1, $2)', [id, name])
    : rpc(user, 'select create_list($1, $2, $3)', [id, name, isShared])
const renameList = (user: string | null, id: string, name: unknown) =>
  rpc(user, 'select rename_list($1, $2)', [id, name])
const setListShared = (user: string | null, id: string, isShared: boolean | null) =>
  rpc(user, 'select set_list_shared($1, $2)', [id, isShared])
const deleteList = (user: string | null, id: string) => rpc(user, 'select delete_list($1)', [id])
const updateProfile = (user: string | null, name: unknown) => rpc(user, 'select update_profile($1)', [name])

async function pullFrom(target: PGlite, user: string | null, since: string | null): Promise<PullResult> {
  const res = await asUser(target, user, () =>
    target.query<{ p: PullResult }>('select pull_changes($1::timestamptz) p', [since]),
  )
  return res.rows[0].p
}
const pull = (user: string | null, since: string | null = null) => pullFrom(db, user, since)

async function list(id: string): Promise<ListRow | undefined> {
  const res = await db.query<ListRow>(
    'select id, name, owner_id, is_household, is_shared, deleted_at, updated_at from lists where id = $1',
    [id],
  )
  return res.rows[0]
}

/** Inserts an item directly (as the migration owner) and returns its id. */
async function insertItem(listId: string, o: { assignee?: string | null; createdBy?: string } = {}): Promise<string> {
  const id = uuidv4()
  await db.query('insert into items (id, list_id, text, assignee_id, created_by) values ($1, $2, $3, $4, $5)', [
    id,
    listId,
    'thing',
    o.assignee ?? null,
    o.createdBy ?? USER_B,
  ])
  return id
}

async function itemDeletedAt(id: string): Promise<Date | null> {
  const res = await db.query<{ deleted_at: Date | null }>('select deleted_at from items where id = $1', [id])
  return res.rows[0].deleted_at
}

/** Sets updated_at without the trigger overwriting it. */
async function backdate(table: 'lists' | 'items', id: string, at: Date): Promise<void> {
  await db.exec(`alter table ${table} disable trigger ${table}_set_updated_at`)
  try {
    await db.query(`update ${table} set updated_at = $2 where id = $1`, [id, at.toISOString()])
  } finally {
    await db.exec(`alter table ${table} enable trigger ${table}_set_updated_at`)
  }
}

const ids = (rows: Row[]) => rows.map((r) => r.id)

beforeAll(async () => {
  db = await createTestDb()
  await addUser(db, USER_A, 'A')
  await addUser(db, USER_B, 'B')
  // A signed-in non-member: in auth.users but without a profile.
  await db.query('insert into auth.users (id) values ($1)', [STRANGER])
  await db.query('delete from profiles where id = $1', [STRANGER])
})

describe('create_list', () => {
  it('create_list defaults to shared and owned by caller', async () => {
    const id = uuidv4()
    await createList(USER_A, id, '  Garden  ')
    expect(await list(id)).toMatchObject({
      name: 'Garden',
      owner_id: USER_A,
      is_household: false,
      is_shared: true,
      deleted_at: null,
    })

    const secret = uuidv4()
    await createList(USER_B, secret, 'Presents', false)
    expect(await list(secret)).toMatchObject({ owner_id: USER_B, is_shared: false })
  })

  it('rejects bad input, including an id that already exists, as invalid', async () => {
    const existing = uuidv4()
    await createList(USER_B, existing, 'Mine', false)
    const bad: [string, () => Promise<void>][] = [
      ['blank name', () => createList(USER_A, uuidv4(), '   ')],
      ['null name', () => createList(USER_A, uuidv4(), null)],
      ['long name', () => createList(USER_A, uuidv4(), 'x'.repeat(81))],
      ['null shared', () => createList(USER_A, uuidv4(), 'x', null)],
      ['duplicate id', () => createList(USER_A, existing, 'Again')],
      ['household id', () => createList(USER_A, TODO, 'Again')],
    ]
    for (const [name, call] of bad) {
      await expect(call(), name).rejects.toThrow(/invalid/)
    }
    expect(await list(existing)).toMatchObject({ name: 'Mine', owner_id: USER_B })
    expect(await list(TODO)).toMatchObject({ is_household: true, owner_id: null })
  })

  it('accepts a name of exactly 80 characters after trimming', async () => {
    const id = uuidv4()
    await createList(USER_A, id, `  ${'x'.repeat(80)}  `)
    expect((await list(id))?.name).toHaveLength(80)
  })
})

describe('rename_list, set_list_shared and delete_list', () => {
  it('the owner can rename, change privacy and delete their list', async () => {
    const id = uuidv4()
    await createList(USER_B, id, 'Old')
    await renameList(USER_B, id, '  New  ')
    expect((await list(id))?.name).toBe('New')
    await setListShared(USER_B, id, false)
    expect((await list(id))?.is_shared).toBe(false)
    await setListShared(USER_B, id, true)
    expect((await list(id))?.is_shared).toBe(true)
    await deleteList(USER_B, id)
    expect((await list(id))?.deleted_at).not.toBeNull()
  })

  it('non-owner cannot rename, delete or change privacy of a list', async () => {
    const id = uuidv4()
    await createList(USER_B, id, 'Shared by B')
    const calls: [string, () => Promise<void>][] = [
      ['rename_list', () => renameList(USER_A, id, 'Mine now')],
      ['set_list_shared false', () => setListShared(USER_A, id, false)],
      ['set_list_shared true', () => setListShared(USER_A, id, true)],
      ['delete_list', () => deleteList(USER_A, id)],
    ]
    for (const [name, call] of calls) {
      await expect(call(), name).rejects.toThrow(/forbidden/)
    }
    expect(await list(id)).toMatchObject({ name: 'Shared by B', is_shared: true, deleted_at: null })
  })

  it("a list the caller can't see, or that doesn't exist, is not found", async () => {
    const hidden = uuidv4()
    await createList(USER_B, hidden, 'Private', false)
    for (const id of [hidden, uuidv4()]) {
      await expect(renameList(USER_A, id, 'x'), id).rejects.toThrow(/not_found/)
      await expect(setListShared(USER_A, id, true), id).rejects.toThrow(/not_found/)
      await expect(deleteList(USER_A, id), id).rejects.toThrow(/not_found/)
    }
    expect(await list(hidden)).toMatchObject({ name: 'Private', is_shared: false, deleted_at: null })
  })

  it('a deleted list is not found, even for its owner', async () => {
    const id = uuidv4()
    await createList(USER_B, id, 'Gone')
    await deleteList(USER_B, id)
    const deletedAt = (await list(id))?.deleted_at
    await expect(renameList(USER_B, id, 'Back')).rejects.toThrow(/not_found/)
    await expect(setListShared(USER_B, id, false)).rejects.toThrow(/not_found/)
    await expect(deleteList(USER_B, id)).rejects.toThrow(/not_found/)
    expect(await list(id)).toMatchObject({ name: 'Gone', is_shared: true, deleted_at: deletedAt })
  })

  it('rename and set_list_shared reject bad input as invalid', async () => {
    const id = uuidv4()
    await createList(USER_B, id, 'Fine')
    for (const name of ['  ', null, 'x'.repeat(81)]) {
      await expect(renameList(USER_B, id, name), String(name)).rejects.toThrow(/invalid/)
    }
    await expect(setListShared(USER_B, id, null)).rejects.toThrow(/invalid/)
    expect(await list(id)).toMatchObject({ name: 'Fine', is_shared: true })
  })

  it('either person can rename a household list; nobody can delete it or make it private', async () => {
    await renameList(USER_A, TODO, '  Jobs  ')
    expect((await list(TODO))?.name).toBe('Jobs')
    await renameList(USER_B, TODO, 'To do')
    expect((await list(TODO))?.name).toBe('To do')
    await expect(renameList(USER_A, TODO, '  ')).rejects.toThrow(/invalid/)

    for (const user of [USER_A, USER_B]) {
      for (const id of [SHOPPING, TODO]) {
        await expect(deleteList(user, id), `${user} delete ${id}`).rejects.toThrow(/forbidden/)
        await expect(setListShared(user, id, false), `${user} private ${id}`).rejects.toThrow(/forbidden/)
        await expect(setListShared(user, id, true), `${user} shared ${id}`).rejects.toThrow(/forbidden/)
      }
    }
    for (const id of [SHOPPING, TODO]) {
      expect(await list(id)).toMatchObject({ is_household: true, is_shared: true, deleted_at: null })
    }
  })

  it('delete_list marks the list and its items deleted', async () => {
    const id = uuidv4()
    await createList(USER_B, id, 'Party')
    const a = await insertItem(id)
    const b = await insertItem(id, { assignee: USER_A })
    const gone = await insertItem(id)
    await rpc(USER_B, 'select delete_item($1, $2)', [uuidv4(), gone])
    const goneAt = await itemDeletedAt(gone)
    const other = await insertItem(SHOPPING)

    await deleteList(USER_B, id)

    expect((await list(id))?.deleted_at).not.toBeNull()
    expect(await itemDeletedAt(a)).not.toBeNull()
    expect(await itemDeletedAt(b)).not.toBeNull()
    expect(await itemDeletedAt(gone)).toEqual(goneAt) // already deleted: untouched
    expect(await itemDeletedAt(other)).toBeNull()
  })
})

describe('update_profile', () => {
  it('sets the caller display name, trimmed, and nobody else', async () => {
    await updateProfile(USER_A, '  Alex  ')
    const res = await db.query<{ id: string; display_name: string }>(
      'select id, display_name from profiles order by id',
    )
    expect(res.rows).toEqual([
      { id: USER_A, display_name: 'Alex' },
      { id: USER_B, display_name: 'B' },
    ])
    await updateProfile(USER_A, 'A')
  })

  it('rejects a blank, null or over-long name as invalid', async () => {
    for (const name of ['   ', null, 'x'.repeat(41)]) {
      await expect(updateProfile(USER_A, name), String(name)).rejects.toThrow(/invalid/)
    }
    await updateProfile(USER_A, `  ${'x'.repeat(40)}  `)
    await updateProfile(USER_A, 'A')
  })
})

describe('pull_changes', () => {
  it('returns every column, the server time and both profiles', async () => {
    const id = uuidv4()
    await createList(USER_A, id, 'Columns')
    const item = await insertItem(id, { createdBy: USER_A })

    const before = Date.now()
    const p = await pull(USER_A)
    const after = Date.now()

    expect(Object.keys(p).sort()).toEqual(
      ['items', 'lists', 'profiles', 'server_time', 'visible_item_ids', 'visible_list_ids'].sort(),
    )
    expect(typeof p.server_time).toBe('string')
    expect(p.server_time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/)
    const serverTime = new Date(p.server_time).getTime()
    expect(serverTime).toBeGreaterThanOrEqual(before - 1000)
    expect(serverTime).toBeLessThanOrEqual(after + 1000)

    expect(p.profiles.map((r) => [r.id, r.display_name]).sort()).toEqual([
      [USER_A, 'A'],
      [USER_B, 'B'],
    ])
    expect(Object.keys(p.lists.find((r) => r.id === id)!).sort()).toEqual(LIST_COLUMNS)
    const row = p.items.find((r) => r.id === item)!
    expect(Object.keys(row).sort()).toEqual(ITEM_COLUMNS)
    expect(row.field_clock).toEqual({})
    expect(p.visible_list_ids).toContain(id)
    expect(p.visible_item_ids).toContain(item)
  })

  it('returns empty JSON arrays, never null', async () => {
    const fresh = await createTestDb()
    await addUser(fresh, USER_A, 'A')
    await addUser(fresh, USER_B, 'B')
    const all = await pullFrom(fresh, USER_A, null)
    expect(all.items).toEqual([])
    expect(all.visible_item_ids).toEqual([])
    expect(all.visible_list_ids.sort()).toEqual([SHOPPING, TODO])

    const future = await pullFrom(fresh, USER_A, '2999-01-01T00:00:00Z')
    expect(future.lists).toEqual([])
    expect(future.items).toEqual([])
    expect(future.profiles).toHaveLength(2)
  })

  it('pull_changes drops visibility when a list goes private', async () => {
    const S = uuidv4()
    await createList(USER_B, S, 'Was shared')
    const s1 = await insertItem(S)
    const s2 = await insertItem(S, { assignee: USER_A })

    const shared = await pull(USER_A)
    expect(shared.visible_list_ids).toContain(S)
    expect(shared.visible_item_ids).toEqual(expect.arrayContaining([s1, s2]))

    await setListShared(USER_B, S, false)

    const p = await pull(USER_A)
    expect(p.visible_list_ids).not.toContain(S)
    expect(p.visible_item_ids).toContain(s2)
    expect(p.visible_item_ids).not.toContain(s1)
    // No private row leaks through the row arrays either.
    expect(ids(p.lists)).not.toContain(S)
    expect(ids(p.items)).toContain(s2)
    expect(ids(p.items)).not.toContain(s1)

    const owner = await pull(USER_B)
    expect(owner.visible_list_ids).toContain(S)
    expect(owner.visible_item_ids).toEqual(expect.arrayContaining([s1, s2]))
  })

  it('a list made shared again brings its old items into the next cursor pull', async () => {
    const id = uuidv4()
    await createList(USER_B, id, 'Comes back', false)
    const old = await insertItem(id)
    await backdate('items', old, new Date(Date.now() - 3600_000))
    const cursor = (await pull(USER_A)).server_time
    expect((await pull(USER_A)).visible_item_ids).not.toContain(old)

    await setListShared(USER_B, id, true)

    const p = await pull(USER_A, cursor)
    expect(ids(p.lists)).toContain(id)
    expect(ids(p.items)).toContain(old)
    expect(p.visible_item_ids).toContain(old)
  })

  it('pull_changes with a cursor returns only recent rows plus tombstones', async () => {
    const keep = uuidv4()
    await createList(USER_A, keep, 'Keep')
    const doomed = uuidv4()
    await createList(USER_A, doomed, 'Doomed')
    const stale = await insertItem(keep)
    const overlap = await insertItem(keep)
    const tomb = await insertItem(keep)
    const onDoomed = await insertItem(doomed)

    const cursor = (await pull(USER_A)).server_time
    const at = new Date(cursor).getTime()
    // Older than the 10 second overlap / inside it.
    await backdate('items', stale, new Date(at - 15_000))
    await backdate('items', overlap, new Date(at - 5_000))
    for (const id of [tomb, onDoomed]) await backdate('items', id, new Date(at - 60_000))
    for (const id of [keep, doomed]) await backdate('lists', id, new Date(at - 60_000))

    const fresh = await insertItem(keep)
    await rpc(USER_A, 'select delete_item($1, $2)', [uuidv4(), tomb])
    await deleteList(USER_A, doomed)

    const p = await pull(USER_A, cursor)
    expect(ids(p.lists)).toContain(doomed)
    expect(ids(p.lists)).not.toContain(keep)
    expect(p.lists.find((r) => r.id === doomed)?.deleted_at).not.toBeNull()

    const itemIds = ids(p.items)
    expect(itemIds).toEqual(expect.arrayContaining([overlap, fresh, tomb, onDoomed]))
    expect(itemIds).not.toContain(stale)
    expect(p.items.find((r) => r.id === tomb)?.deleted_at).not.toBeNull()
    expect(p.items.find((r) => r.id === onDoomed)?.deleted_at).not.toBeNull()

    // visible_* covers every live visible row, recent or not, and no tombstones.
    expect(p.visible_list_ids).toContain(keep)
    expect(p.visible_list_ids).not.toContain(doomed)
    expect(p.visible_item_ids).toEqual(expect.arrayContaining([stale, overlap, fresh]))
    expect(p.visible_item_ids).not.toContain(tomb)
    expect(p.visible_item_ids).not.toContain(onDoomed)

    // Without a cursor: everything visible, tombstones included.
    const all = await pull(USER_A)
    expect(ids(all.lists)).toEqual(expect.arrayContaining([keep, doomed]))
    expect(ids(all.items)).toEqual(expect.arrayContaining([stale, overlap, fresh, tomb, onDoomed]))
  })

  it('never returns a private list or its unassigned items to the partner', async () => {
    const hidden = uuidv4()
    await createList(USER_B, hidden, 'Hidden', false)
    const unassigned = await insertItem(hidden)
    const mine = await insertItem(hidden, { assignee: USER_A })
    const tombstone = await insertItem(hidden)
    await rpc(USER_B, 'select delete_item($1, $2)', [uuidv4(), tombstone])

    const p = await pull(USER_A)
    expect(ids(p.lists)).not.toContain(hidden)
    expect(p.visible_list_ids).not.toContain(hidden)
    expect(ids(p.items)).not.toContain(unassigned)
    expect(ids(p.items)).not.toContain(tombstone)
    expect(p.visible_item_ids).not.toContain(unassigned)
    expect(ids(p.items)).toContain(mine)
    expect(JSON.stringify(p)).not.toContain('Hidden')
  })
})

describe('household lists (seed)', () => {
  it('seeded household lists exist and are visible to both', async () => {
    const res = await db.query<ListRow>(
      `select id, name, owner_id, is_household, is_shared, deleted_at from lists where is_household order by id`,
    )
    expect(res.rows).toMatchObject([
      { id: SHOPPING, owner_id: null, is_household: true, is_shared: true, deleted_at: null },
      { id: TODO, owner_id: null, is_household: true, is_shared: true, deleted_at: null },
    ])
    const fresh = await createTestDb()
    const names = await fresh.query<{ name: string }>('select name from lists order by id')
    expect(names.rows.map((r) => r.name)).toEqual(['Shopping', 'To do'])

    for (const user of [USER_A, USER_B]) {
      const p = await pull(user)
      expect(p.visible_list_ids).toEqual(expect.arrayContaining([SHOPPING, TODO]))
      expect(ids(p.lists)).toEqual(expect.arrayContaining([SHOPPING, TODO]))
    }
  })

  it('adds lists and items to the supabase_realtime publication when it exists', async () => {
    const fresh = await createTestDb() // no publication: the guarded step is skipped
    await fresh.exec('create publication supabase_realtime')
    await fresh.exec(seedRealtime) // seed is on conflict do nothing, so this re-run is safe
    const res = await fresh.query<{ tablename: string }>(
      "select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1",
    )
    expect(res.rows.map((r) => r.tablename)).toEqual(['items', 'lists'])
    expect((await fresh.query('select 1 from lists')).rows).toHaveLength(2)
  })
})

describe('access', () => {
  it('a signed-in non-member is forbidden from every list and profile function', async () => {
    const id = uuidv4()
    await createList(USER_A, id, 'Members only')
    const calls: [string, () => Promise<unknown>][] = [
      ['create_list', () => createList(STRANGER, uuidv4(), 'x')],
      ['rename_list', () => renameList(STRANGER, id, 'x')],
      ['set_list_shared', () => setListShared(STRANGER, id, false)],
      ['delete_list', () => deleteList(STRANGER, id)],
      ['rename household', () => renameList(STRANGER, TODO, 'x')],
      ['update_profile', () => updateProfile(STRANGER, 'x')],
      ['pull_changes', () => pull(STRANGER)],
    ]
    for (const [name, call] of calls) {
      await expect(call(), name).rejects.toThrow(/forbidden/)
    }
    expect(await list(id)).toMatchObject({ name: 'Members only', is_shared: true, deleted_at: null })
  })

  it('anonymous users cannot call any list, profile or pull function', async () => {
    const calls: [string, () => Promise<unknown>][] = [
      ['create_list', () => createList(null, uuidv4(), 'x')],
      ['rename_list', () => renameList(null, TODO, 'x')],
      ['set_list_shared', () => setListShared(null, TODO, false)],
      ['delete_list', () => deleteList(null, TODO)],
      ['update_profile', () => updateProfile(null, 'x')],
      ['pull_changes', () => pull(null)],
    ]
    for (const [name, call] of calls) {
      await expect(call(), name).rejects.toThrow(/permission denied for function/)
    }
  })

  it('pull_changes runs as the caller; the write functions run as their owner', async () => {
    const res = await db.query<{ proname: string; prosecdef: boolean }>(
      `select proname, prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and proname in ('create_list', 'rename_list', 'set_list_shared', 'delete_list', 'update_profile', 'pull_changes')
        order by 1`,
    )
    expect(res.rows).toEqual([
      { proname: 'create_list', prosecdef: true },
      { proname: 'delete_list', prosecdef: true },
      { proname: 'pull_changes', prosecdef: false },
      { proname: 'rename_list', prosecdef: true },
      { proname: 'set_list_shared', prosecdef: true },
      { proname: 'update_profile', prosecdef: true },
    ])
  })
})
