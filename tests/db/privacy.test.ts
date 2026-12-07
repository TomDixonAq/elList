// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { STRANGER, USER_A, USER_B, addUser, asUser, createTestDb } from './harness'

const L = '10000000-0000-4000-8000-000000000001' // B's private list
const S = '10000000-0000-4000-8000-000000000002' // B's shared list
const H = '10000000-0000-4000-8000-000000000003' // household list
const i1 = '20000000-0000-4000-8000-000000000001' // on L, assigned to A
const i2 = '20000000-0000-4000-8000-000000000002' // on L, unassigned
const s1 = '20000000-0000-4000-8000-000000000003' // on S
const h1 = '20000000-0000-4000-8000-000000000004' // on H
const SHOPPING = '00000000-0000-4000-8000-000000000001' // seeded household lists
const TODO = '00000000-0000-4000-8000-000000000002'

let db: PGlite

async function ids(sql: string, params: unknown[] = []): Promise<string[]> {
  const res = await db.query<{ id: string }>(sql, params)
  return res.rows.map((r) => r.id).sort()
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
       ($1, 'Private', $4, false, false),
       ($2, 'Shared',  $4, false, true),
       ($3, 'To do',   null, true, true)`,
    [L, S, H, USER_B],
  )
  await db.query(
    `insert into items (id, list_id, text, assignee_id, created_by) values
       ($1, $5, 'assigned to A', $8::uuid, $9::uuid),
       ($2, $5, 'unassigned',    null,     $9::uuid),
       ($3, $6, 'shared item',   null,     $9::uuid),
       ($4, $7, 'household',     null,     $9::uuid)`,
    [i1, i2, s1, h1, L, S, H, USER_A, USER_B],
  )
})

describe('privacy (row-level security)', () => {
  it('partner cannot see a private list or its unassigned items', async () => {
    expect(await asUser(db, USER_A, () => ids('select id from lists where id = $1', [L]))).toHaveLength(0)
    expect(await asUser(db, USER_A, () => ids('select id from items where list_id = $1', [L]))).toEqual([i1])
    expect(await asUser(db, USER_A, () => ids('select id from items where id = $1', [i2]))).toEqual([])
  })

  it('owner sees their private list and all its items', async () => {
    expect(await asUser(db, USER_B, () => ids('select id from lists where id = $1', [L]))).toEqual([L])
    expect(await asUser(db, USER_B, () => ids('select id from items where list_id = $1', [L]))).toEqual([i1, i2])
  })

  it('both see shared and household lists and their items', async () => {
    for (const user of [USER_A, USER_B]) {
      expect(await asUser(db, user, () => ids('select id from lists where id <> $1', [L]))).toEqual([S, H, SHOPPING, TODO].sort())
      expect(await asUser(db, user, () => ids('select id from items where list_id <> $1', [L]))).toEqual(
        [s1, h1].sort(),
      )
    }
  })

  it('members see both profiles', async () => {
    expect(await asUser(db, USER_A, () => ids('select id from profiles'))).toEqual([USER_A, USER_B])
  })

  it('a signed-in non-member sees nothing', async () => {
    for (const table of ['lists', 'items', 'profiles']) {
      expect(await asUser(db, STRANGER, () => ids(`select id from ${table}`))).toEqual([])
    }
  })

  it('anonymous users cannot read any table', async () => {
    for (const table of ['lists', 'items', 'profiles', 'applied_mutations']) {
      await expect(asUser(db, null, () => db.query(`select id from ${table}`))).rejects.toThrow(/permission denied/)
    }
  })

  it('authenticated users cannot read applied_mutations', async () => {
    await expect(asUser(db, USER_A, () => db.query('select id from applied_mutations'))).rejects.toThrow(
      /permission denied/,
    )
  })

  it('authenticated users cannot write tables directly', async () => {
    const writes: [string, unknown[]][] = [
      ["update items set text = 'x' where id = $1", [s1]],
      ["insert into lists (name, owner_id) values ('Mine', $1)", [USER_A]],
      ['delete from items where id = $1', [s1]],
      ["update profiles set display_name = 'x' where id = $1", [USER_A]],
      ['insert into applied_mutations (id, user_id) values (gen_random_uuid(), $1)', [USER_A]],
    ]
    for (const [sql, params] of writes) {
      await expect(asUser(db, USER_A, () => db.query(sql, params))).rejects.toThrow(/permission denied/)
    }
    const text = await db.query<{ text: string }>('select text from items where id = $1', [s1])
    expect(text.rows).toEqual([{ text: 'shared item' }])
  })
})

describe('schema', () => {
  it('creates an empty profile when an auth user is inserted', async () => {
    const id = '00000000-0000-4000-8000-0000000000ff'
    await db.query('insert into auth.users (id) values ($1)', [id])
    const res = await db.query('select display_name from profiles where id = $1', [id])
    expect(res.rows).toEqual([{ display_name: null }])
    await db.query('delete from profiles where id = $1', [id])
  })

  it('enforces list and item constraints', async () => {
    const bad: string[] = [
      `insert into lists (name, owner_id, is_household) values ('x', '${USER_A}', true)`, // household with owner
      `insert into lists (name, is_household, is_shared) values ('x', true, false)`, // private household
      `insert into lists (name, owner_id) values ('', '${USER_A}')`, // empty name
      `insert into items (list_id, text, created_by, repeat) values ('${S}', 'x', '${USER_A}', 'daily')`, // repeat without due date
      `insert into items (list_id, text, created_by, repeat, due_date) values ('${S}', 'x', '${USER_A}', 'hourly', '2026-12-07')`,
      `insert into items (list_id, text, created_by, repeat_assign) values ('${S}', 'x', '${USER_A}', 'other')`,
    ]
    for (const sql of bad) {
      await expect(db.query(sql), sql).rejects.toThrow(/violates check constraint/)
    }
  })

  it('bumps updated_at on update', async () => {
    const before = await db.query<{ updated_at: Date }>('select updated_at from items where id = $1', [h1])
    await db.query("update items set note = 'n' where id = $1", [h1])
    const after = await db.query<{ updated_at: Date }>('select updated_at from items where id = $1', [h1])
    expect(after.rows[0].updated_at.getTime()).toBeGreaterThan(before.rows[0].updated_at.getTime())
  })
})
