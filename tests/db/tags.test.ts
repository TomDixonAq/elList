// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite'
import { v4 as uuidv4, v5 as uuidv5 } from 'uuid'
import { beforeAll, describe, expect, it } from 'vitest'
import { USER_A, USER_B, addUser, asUser, createTestDb } from './harness'

const S = '10000000-0000-4000-8000-000000000002' // B's shared list
const T0 = '2026-12-07T09:00:00Z'
const T1 = '2026-12-07T10:00:00Z'
const T2 = '2026-12-07T11:00:00Z'
const nextId = (itemId: string) => uuidv5(`${itemId}:next`, '6ba7b811-9dad-11d1-80b4-00c04fd430c8')

let db: PGlite

const call = (user: string, sql: string, params: unknown[]) => asUser(db, user, () => db.query(sql, params))

/** add_item as the new app sends it: every old argument, then p_tag by name. */
async function add(tag: string | null, o: { due?: string; repeat?: string } = {}): Promise<string> {
  const item = uuidv4()
  await call(
    USER_A,
    `select add_item(p_mutation_id => $1, p_item_id => $2, p_list_id => $3, p_text => 'thing', p_assignee_id => null,
       p_due_date => $4::date, p_repeat => $5, p_repeat_assign => 'same', p_note => null, p_client_ts => $6, p_tag => $7)`,
    [uuidv4(), item, S, o.due ?? null, o.repeat ?? null, T0, tag],
  )
  return item
}

const patch = (item: string, p: unknown, ts: string) =>
  call(USER_A, 'select patch_item($1, $2, $3::jsonb, $4)', [uuidv4(), item, JSON.stringify(p), ts])

async function tagOf(id: string): Promise<string | null | undefined> {
  const res = await db.query<{ tag: string | null }>('select tag from items where id = $1', [id])
  return res.rows[0]?.tag
}

beforeAll(async () => {
  db = await createTestDb()
  await addUser(db, USER_A, 'A')
  await addUser(db, USER_B, 'B')
  await db.query(`insert into lists (id, name, owner_id, is_household, is_shared) values ($1, 'Shared', $2, false, true)`, [S, USER_B])
})

describe('item tags', () => {
  it('add_item stores a trimmed tag and stamps its clock', async () => {
    const item = await add('  Bakery  ')
    expect(await tagOf(item)).toBe('Bakery')
    const res = await db.query<{ field_clock: Record<string, string> }>('select field_clock from items where id = $1', [item])
    expect(Object.keys(res.rows[0].field_clock)).toContain('tag')
  })

  it('an app from before tags can still add items, without a tag', async () => {
    const item = uuidv4()
    await call(USER_A, 'select add_item($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [uuidv4(), item, S, 'old app', null, null, null, 'same', null, T0])
    expect(await tagOf(item)).toBeNull()
  })

  it('a blank tag is stored as no tag', async () => {
    expect(await tagOf(await add('   '))).toBeNull()
  })

  it('a tag over 40 characters is invalid', async () => {
    await expect(add('x'.repeat(41))).rejects.toThrow('invalid')
    const item = await add(null)
    await expect(patch(item, { tag: 'y'.repeat(41) }, T1)).rejects.toThrow('invalid')
  })

  it('patch_item sets, trims and clears the tag, and an older patch loses', async () => {
    const item = await add(null)
    await patch(item, { tag: ' Dairy ' }, T1)
    expect(await tagOf(item)).toBe('Dairy')
    await patch(item, { tag: 'Bakery' }, T0)
    expect(await tagOf(item)).toBe('Dairy')
    await patch(item, { tag: null }, T2)
    expect(await tagOf(item)).toBeNull()
  })

  it('a tag must be text or null', async () => {
    const item = await add(null)
    await expect(patch(item, { tag: 5 }, T1)).rejects.toThrow('invalid')
  })

  it('the next occurrence of a repeating item keeps its tag', async () => {
    const item = await add('Garden', { due: '2026-12-01', repeat: 'weekly' })
    await call(USER_A, 'select complete_item($1, $2, $3, $4)', [uuidv4(), item, '2026-12-01', T1])
    expect(await tagOf(nextId(item))).toBe('Garden')
  })
})
