// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { STRANGER, USER_A, USER_B, addUser, asUser, createTestDb } from './harness'

let db: PGlite

async function profileIds(): Promise<string[]> {
  const res = await db.query<{ id: string }>('select id from profiles order by id')
  return res.rows.map((r) => r.id)
}

beforeEach(async () => {
  db = await createTestDb()
})

describe('membership cap (0006)', () => {
  it('a third auth user gets no profile and pull_changes is forbidden for them', async () => {
    await addUser(db, USER_A, 'A')
    await addUser(db, USER_B, 'B')
    await db.query('insert into auth.users (id) values ($1)', [STRANGER])

    expect(await profileIds()).toEqual([USER_A, USER_B])
    await expect(asUser(db, STRANGER, () => db.query('select pull_changes(null)'))).rejects.toThrow(/forbidden/)
    const lists = await asUser(db, STRANGER, () => db.query('select id from lists'))
    expect(lists.rows).toEqual([])
  })

  it('an anonymous auth user gets no profile, even while there is room', async () => {
    await addUser(db, USER_A, 'A')
    await db.query('insert into auth.users (id, is_anonymous) values ($1, true)', [USER_B])

    expect(await profileIds()).toEqual([USER_A])
    await expect(asUser(db, USER_B, () => db.query('select pull_changes(null)'))).rejects.toThrow(/forbidden/)
  })

  it('the first two non-anonymous users each get an empty profile', async () => {
    await db.query('insert into auth.users (id) values ($1)', [USER_A])
    await db.query('insert into auth.users (id, is_anonymous) values ($1, false)', [USER_B])
    const res = await db.query('select id, display_name from profiles order by id')
    expect(res.rows).toEqual([
      { id: USER_A, display_name: null },
      { id: USER_B, display_name: null },
    ])
  })
})
