import { v4 as uuid } from 'uuid'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ElListDB } from '../../src/data/db'
import { addItem, completeItem, deleteItem, patchItem, uncompleteItem } from '../../src/data/mutations'
import { RpcError, SupabaseServer, rpcErrorFrom } from '../../src/data/server'
import { SyncEngine } from '../../src/data/sync'
import { nextOccurrenceId } from '../../src/domain/recurrence'
import type { Item, List } from '../../src/domain/types'
import { FakeServer } from './fakeServer'

// Every migration, in order: a later definition of a function replaces an earlier one.
const migrationSql = Object.entries(
  import.meta.glob<string>('../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }),
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, sql]) => sql)
  .join('\n')

const ME = '10000000-0000-4000-8000-000000000001'
const PARTNER = '10000000-0000-4000-8000-000000000002'
const LIST = '30000000-0000-4000-8000-000000000001'
const A = '20000000-0000-4000-8000-000000000001'
const B = '20000000-0000-4000-8000-000000000002'

let db: ElListDB
let server: FakeServer
let engine: SyncEngine
let online: boolean

const o = () => ({ db })

function item(over: Partial<Item> = {}): Item {
  return {
    id: A,
    list_id: LIST,
    text: 'Bins out',
    assignee_id: null,
    due_date: null,
    repeat: null,
    repeat_assign: 'same',
    note: null,
    completed_at: null,
    completed_by: null,
    created_by: PARTNER,
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
    deleted_at: null,
    field_clock: {},
    ...over,
  }
}

function list(over: Partial<List> = {}): List {
  return {
    id: LIST,
    name: 'To do',
    owner_id: null,
    is_household: true,
    is_shared: true,
    updated_at: '2026-12-01T09:00:00.000Z',
    deleted_at: null,
    ...over,
  }
}

beforeEach(async () => {
  db = new ElListDB('test-' + uuid())
  await db.meta.put({ key: 'userId', value: ME })
  server = new FakeServer()
  online = true
  engine = new SyncEngine(db, server, () => online)
})

afterEach(async () => {
  vi.useRealTimers()
  await db.delete()
})

describe('mutations', () => {
  it('addItem works offline and is queued', async () => {
    server.offline = true
    online = false
    const id = await addItem({ listId: LIST, text: '  Milk  ', note: '   ' }, o())

    const stored = await db.items.get(id)
    expect(stored).toMatchObject({
      id,
      list_id: LIST,
      text: 'Milk',
      note: null,
      assignee_id: null,
      due_date: null,
      repeat: null,
      repeat_assign: 'same',
      completed_at: null,
      completed_by: null,
      created_by: ME,
      deleted_at: null,
    })
    const outbox = await db.outbox.toArray()
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ rpc: 'add_item', itemIds: [id], attempts: 0 })
    expect(outbox[0].args).toMatchObject({
      p_mutation_id: outbox[0].mutationId,
      p_item_id: id,
      p_list_id: LIST,
      p_text: 'Milk',
      p_note: null,
      p_repeat_assign: 'same',
    })
    expect(server.calls).toEqual([])
  })

  it('addItem rejects blank text and writes nothing', async () => {
    await expect(addItem({ listId: LIST, text: '   ' }, o())).rejects.toThrow()
    expect(await db.items.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  it('mutations throw "not signed in" without a userId', async () => {
    await db.items.put(item())
    await db.meta.delete('userId')
    await expect(addItem({ listId: LIST, text: 'Milk' }, o())).rejects.toThrow('not signed in')
    await expect(completeItem(A, o())).rejects.toThrow('not signed in')
    await expect(deleteItem(A, o())).rejects.toThrow('not signed in')
    expect(await db.outbox.count()).toBe(0)
  })

  it('patchItem applies locally and queues only the given fields', async () => {
    await db.items.put(item())
    await patchItem(A, { text: ' Bins out tonight ', note: '  ' }, o())

    const stored = await db.items.get(A)
    expect(stored).toMatchObject({ text: 'Bins out tonight', note: null })
    const [row] = await db.outbox.toArray()
    expect(row).toMatchObject({ rpc: 'patch_item', itemIds: [A] })
    expect(row.args.p_patch).toEqual({ text: 'Bins out tonight', note: null })
    expect(stored!.field_clock).toEqual({ text: row.args.p_client_ts, note: row.args.p_client_ts })
  })

  it('completeItem on a repeating item creates the next occurrence locally with the deterministic id', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 7, 10, 0))
    await db.items.put(item({ assignee_id: PARTNER, due_date: '2026-12-01', repeat: 'weekly', note: 'green bin' }))
    await completeItem(A, o())

    const done = await db.items.get(A)
    expect(done!.completed_at).not.toBeNull()
    expect(done!.completed_by).toBe(ME)

    const nextId = nextOccurrenceId(A)
    const next = await db.items.get(nextId)
    expect(next).toMatchObject({
      id: nextId,
      list_id: LIST,
      text: 'Bins out',
      assignee_id: PARTNER,
      due_date: '2026-12-08',
      repeat: 'weekly',
      repeat_assign: 'same',
      note: 'green bin',
      completed_at: null,
      created_by: PARTNER,
      deleted_at: null,
    })
    const [row] = await db.outbox.toArray()
    expect(row.rpc).toBe('complete_item')
    expect(row.itemIds).toEqual([A, nextId])
    expect(row.args).toMatchObject({ p_item_id: A, p_today: '2026-12-07' })
  })

  it('the next occurrence goes back to anyone when repeat_assign is anyone', async () => {
    await db.items.put(item({ assignee_id: PARTNER, due_date: '2026-12-01', repeat: 'daily', repeat_assign: 'anyone' }))
    await completeItem(A, o())
    expect((await db.items.get(nextOccurrenceId(A)))!.assignee_id).toBeNull()
  })

  it('completing the same item twice locally queues it once and creates one next occurrence', async () => {
    await db.items.put(item({ due_date: '2026-12-01', repeat: 'weekly' }))
    await completeItem(A, o())
    await completeItem(A, o())
    expect(await db.outbox.count()).toBe(1)
    expect(await db.items.count()).toBe(2)
  })

  it('uncompleteItem clears the tick locally and queues it', async () => {
    await db.items.put(item({ completed_at: '2026-12-06T10:00:00.000Z', completed_by: PARTNER }))
    await uncompleteItem(A, o())
    expect(await db.items.get(A)).toMatchObject({ completed_at: null, completed_by: null })
    const [row] = await db.outbox.toArray()
    expect(row).toMatchObject({ rpc: 'uncomplete_item', itemIds: [A] })
  })

  it('deleteItem marks the item and its untouched open next occurrence deleted', async () => {
    await db.items.put(item({ due_date: '2026-12-01', repeat: 'weekly' }))
    await completeItem(A, o())
    await deleteItem(A, o())

    const nextId = nextOccurrenceId(A)
    expect((await db.items.get(A))!.deleted_at).not.toBeNull()
    expect((await db.items.get(nextId))!.deleted_at).not.toBeNull()
    const rows = await db.outbox.toArray()
    expect(rows[1]).toMatchObject({ rpc: 'delete_item', itemIds: [A, nextId] })
  })

  it('deleteItem leaves a next occurrence that has been touched', async () => {
    await db.items.put(item({ due_date: '2026-12-01', repeat: 'weekly' }))
    await completeItem(A, o())
    const nextId = nextOccurrenceId(A)
    await patchItem(nextId, { note: 'moved to Thursday' }, o())
    await deleteItem(A, o())

    expect((await db.items.get(nextId))!.deleted_at).toBeNull()
    const rows = await db.outbox.toArray()
    expect(rows[2]).toMatchObject({ rpc: 'delete_item', itemIds: [A] })
  })

  it('addItem stores a trimmed tag and sends it; with no tag it sends none, as an older server expects', async () => {
    const tagged = await addItem({ listId: LIST, text: 'Bread', tag: '  Bakery  ' }, o())
    const plain = await addItem({ listId: LIST, text: 'Milk' }, o())
    expect((await db.items.get(tagged))!.tag).toBe('Bakery')
    expect((await db.items.get(plain))!.tag).toBeNull()
    const [first, second] = await db.outbox.orderBy('seq').toArray()
    expect(first.args.p_tag).toBe('Bakery')
    expect('p_tag' in second.args).toBe(false)
  })

  it('addItem treats a blank tag as none and refuses one over 40 characters', async () => {
    const id = await addItem({ listId: LIST, text: 'Bread', tag: '   ' }, o())
    expect((await db.items.get(id))!.tag).toBeNull()
    await expect(addItem({ listId: LIST, text: 'Bread', tag: 'x'.repeat(41) }, o())).rejects.toThrow('tag is too long')
  })

  it('patchItem sets, trims and clears a tag', async () => {
    const id = await addItem({ listId: LIST, text: 'Bread' }, o())
    await patchItem(id, { tag: ' Bakery ' }, o())
    expect((await db.items.get(id))!.tag).toBe('Bakery')
    await patchItem(id, { tag: '' }, o())
    expect((await db.items.get(id))!.tag).toBeNull()
    const patches = (await db.outbox.toArray()).filter((r) => r.rpc === 'patch_item')
    expect(patches.map((r) => r.args.p_patch)).toEqual([{ tag: 'Bakery' }, { tag: null }])
  })

  it('a repeating item ticked offline keeps its tag on the next one', async () => {
    await db.items.put(item({ due_date: '2026-12-01', repeat: 'weekly', tag: 'Garden' }))
    await completeItem(A, o())
    expect((await db.items.get(nextOccurrenceId(A)))!.tag).toBe('Garden')
  })

  it('outbox args use exactly the parameter names of the SQL functions', async () => {
    // Required parameters must all be sent; ones with a default may be left out.
    const sqlParams = new Map<string, { required: string[]; optional: string[] }>()
    for (const m of migrationSql.matchAll(/create (?:or replace )?function public\.(\w+)\(([\s\S]*?)\) returns/g)) {
      const params = m[2].split(',').map((p) => p.trim()).filter(Boolean)
      sqlParams.set(m[1], {
        required: params.filter((p) => !/\sdefault\s/.test(p)).map((p) => p.split(/\s+/)[0]),
        optional: params.filter((p) => /\sdefault\s/.test(p)).map((p) => p.split(/\s+/)[0]),
      })
    }

    const id = await addItem({ listId: LIST, text: 'Milk', tag: 'Dairy' }, o())
    await patchItem(id, { text: 'Oat milk', tag: 'Fridge' }, o())
    await completeItem(id, o())
    await uncompleteItem(id, o())
    await deleteItem(id, o())

    const rows = await db.outbox.orderBy('seq').toArray()
    expect(rows.map((r) => r.rpc)).toEqual(['add_item', 'patch_item', 'complete_item', 'uncomplete_item', 'delete_item'])
    for (const row of rows) {
      const { required, optional } = sqlParams.get(row.rpc)!
      const sent = Object.keys(row.args)
      expect(sent.filter((k) => !optional.includes(k)).sort(), row.rpc).toEqual([...required].sort())
      expect(sent.filter((k) => !required.includes(k) && !optional.includes(k)), row.rpc).toEqual([])
    }
  })
})

describe('push', () => {
  it('push sends outbox in order with mutation ids, then empties it', async () => {
    const id = await addItem({ listId: LIST, text: 'Milk' }, o())
    await patchItem(id, { note: 'semi-skimmed' }, o())
    await completeItem(id, o())
    const queued = await db.outbox.orderBy('seq').toArray()

    await engine.syncNow()

    expect(server.calls.map((c) => c.name)).toEqual(['add_item', 'patch_item', 'complete_item'])
    expect(server.calls.map((c) => c.args.p_mutation_id)).toEqual(queued.map((r) => r.mutationId))
    expect(new Set(queued.map((r) => r.mutationId)).size).toBe(3)
    expect(await db.outbox.count()).toBe(0)
    expect(engine.status).toMatchObject({ online: true, pending: 0, syncing: false })
  })

  it('network failure keeps the outbox and stops pushing', async () => {
    await addItem({ listId: LIST, text: 'Milk' }, o())
    await addItem({ listId: LIST, text: 'Eggs' }, o())
    server.failNext('network')

    await engine.syncNow()

    const rows = await db.outbox.orderBy('seq').toArray()
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.attempts)).toEqual([1, 0])
    expect(server.calls).toHaveLength(1)
    expect(server.pulls).toEqual([])
    expect(engine.status).toMatchObject({ online: false, pending: 2, syncing: false })
  })

  it('a forbidden mutation is dropped with a notice and the rest still push', async () => {
    await addItem({ listId: LIST, text: 'Milk' }, o())
    await addItem({ listId: LIST, text: 'Eggs' }, o())
    await addItem({ listId: LIST, text: 'Bread' }, o())
    server.failCall(1, 'forbidden')

    await engine.syncNow()

    expect(server.calls).toHaveLength(3)
    expect(await db.outbox.count()).toBe(0)
    const notices = await db.notices.toArray()
    expect(notices).toHaveLength(1)
    expect(notices[0].message).toBe("A change couldn't be saved: you no longer have access")
  })

  it('identical refusals share one notice with a count; a different reason gets its own', async () => {
    await addItem({ listId: LIST, text: 'Milk' }, o())
    await addItem({ listId: LIST, text: 'Eggs' }, o())
    await addItem({ listId: LIST, text: 'Bread' }, o())
    server.failCall(0, 'forbidden')
    server.failCall(1, 'not_found')
    server.failCall(2, 'invalid')

    await engine.syncNow()

    const notices = await db.notices.toArray()
    expect(notices.map((n) => [n.message, n.count ?? 1])).toEqual([
      ["A change couldn't be saved: you no longer have access", 2],
      ["A change couldn't be saved: it wasn't valid", 1],
    ])
  })

  it('a refusal after the notice was dismissed starts a fresh notice', async () => {
    await addItem({ listId: LIST, text: 'Milk' }, o())
    server.failCall(0, 'forbidden')
    await engine.syncNow()
    await db.notices.clear()

    await addItem({ listId: LIST, text: 'Eggs' }, o())
    server.failCall(1, 'forbidden')
    await engine.syncNow()

    const notices = await db.notices.toArray()
    expect(notices).toHaveLength(1)
    expect(notices[0].count ?? 1).toBe(1)
  })

  it('does not touch the network when the device is offline', async () => {
    await addItem({ listId: LIST, text: 'Milk' }, o())
    online = false
    await engine.syncNow()
    expect(server.calls).toEqual([])
    expect(server.pulls).toEqual([])
    expect(engine.status).toMatchObject({ online: false, pending: 1 })
  })
})

describe('pull', () => {
  it('stores rows and sends lastPulledAt next time', async () => {
    server.rows.lists = [list()]
    server.rows.items = [item({ field_clock: { text: '2026-12-01T09:00:00.000Z' } })]
    server.rows.profiles = [{ id: ME, display_name: 'Me' }, { id: PARTNER, display_name: 'Partner' }]

    await engine.syncNow()
    expect(await db.lists.get(LIST)).toMatchObject({ name: 'To do' })
    expect((await db.items.get(A))!.field_clock).toEqual({ text: '2026-12-01T09:00:00.000Z' })
    expect(await db.profiles.count()).toBe(2)
    expect(await db.meta.get('lastPulledAt')).toEqual({ key: 'lastPulledAt', value: server.serverTime })

    server.serverTime = '2026-12-07T12:05:00.000Z'
    await engine.syncNow()
    expect(server.pulls).toEqual([null, '2026-12-07T12:00:00.000Z'])
  })

  it('pull does not delete or overwrite an item with pending outbox rows', async () => {
    online = false
    const x = await addItem({ listId: LIST, text: 'Milk' }, o())
    await db.items.put(item({ id: B, text: 'Local edit' }))
    await patchItem(B, { text: 'Local edit 2' }, o())
    server.rows.items = [item({ id: B, text: 'Server text' })]

    await engine.pull()

    expect(await db.items.get(x)).toBeDefined()
    expect((await db.items.get(B))!.text).toBe('Local edit 2')
  })

  it('pull removes items and lists no longer visible', async () => {
    const OTHER = '30000000-0000-4000-8000-000000000002'
    await db.lists.bulkPut([list(), list({ id: OTHER, name: 'Gone' })])
    await db.items.bulkPut([item({ id: A }), item({ id: B })])
    server.rows.lists = [list()]
    server.rows.items = [item({ id: A })]

    await engine.pull()

    expect(await db.items.get(B)).toBeUndefined()
    expect(await db.lists.get(OTHER)).toBeUndefined()
    expect(await db.items.get(A)).toBeDefined()
  })

  it('a tombstone from the server removes the local item', async () => {
    await db.items.put(item())
    server.rows.items = [item({ deleted_at: '2026-12-07T11:00:00.000Z' })]
    await engine.pull()
    expect(await db.items.get(A)).toBeUndefined()
  })

  it('a pull before the push keeps the next occurrence created on the phone', async () => {
    online = false
    await db.items.put(item({ due_date: '2026-12-01', repeat: 'weekly' }))
    await completeItem(A, o())
    server.rows.items = [item({ due_date: '2026-12-01', repeat: 'weekly' })]

    await engine.pull()

    expect(await db.items.get(nextOccurrenceId(A))).toBeDefined()
    expect((await db.items.get(A))!.completed_at).not.toBeNull()
  })

  it('after a dropped mutation the next pull is a full pull, so the local copy is put right', async () => {
    await db.meta.put({ key: 'lastPulledAt', value: '2026-12-07T11:00:00.000Z' })
    await db.items.put(item())
    await patchItem(A, { text: 'Not allowed' }, o())
    server.rows.items = [item()]
    server.failNext('forbidden')

    await engine.syncNow()

    expect(server.pulls).toEqual([null])
    expect((await db.items.get(A))!.text).toBe('Bins out')
  })

  it('does not advance lastPulledAt past an item it had to skip', async () => {
    await db.meta.put({ key: 'lastPulledAt', value: '2026-12-07T11:00:00.000Z' })
    await db.items.put(item())
    await patchItem(A, { text: 'Mine' }, o())
    server.rows.items = [item({ text: 'Theirs' })]

    await engine.pull()

    expect((await db.items.get(A))!.text).toBe('Mine')
    expect((await db.meta.get('lastPulledAt'))!.value).toBe('2026-12-07T11:00:00.000Z')
  })
})

describe('engine', () => {
  it('syncNow while syncing coalesces into a single extra pass', async () => {
    const first = engine.syncNow()
    const second = engine.syncNow()
    const third = engine.syncNow()
    expect(engine.status.syncing).toBe(true)
    await Promise.all([first, second, third])
    expect(server.pulls).toHaveLength(2)
    expect(engine.status.syncing).toBe(false)
  })

  it('subscribe is called when the status changes, and can be stopped', async () => {
    const seen: boolean[] = []
    const stop = engine.subscribe((s) => seen.push(s.syncing))
    await engine.syncNow()
    expect(seen).toEqual([true, false])
    stop()
    await engine.syncNow()
    expect(seen).toEqual([true, false])
  })

  it('start syncs now, on online, on visible, on poke (debounced) and every minute, until stopped', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const sync = vi.spyOn(engine, 'syncNow').mockResolvedValue()

    const stop = engine.start()
    expect(sync).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new Event('online'))
    expect(sync).toHaveBeenCalledTimes(2)

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(sync).toHaveBeenCalledTimes(2)
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(sync).toHaveBeenCalledTimes(3)
    visibility.mockRestore()
    sync.mockClear()

    server.poke()
    server.poke()
    vi.advanceTimersByTime(499)
    expect(sync).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(sync).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(60_000)
    expect(sync).toHaveBeenCalledTimes(2)

    stop()
    expect(server.pokeListenerCount).toBe(0)
    window.dispatchEvent(new Event('online'))
    server.poke()
    vi.advanceTimersByTime(120_000)
    expect(sync).toHaveBeenCalledTimes(2)
  })

  it('start keeps status.pending in step with the outbox and pushes new changes', async () => {
    const stop = engine.start()
    await vi.waitFor(() => expect(server.pulls).toHaveLength(1))
    await addItem({ listId: LIST, text: 'Milk' }, o())
    await vi.waitFor(() => expect(server.calls.map((c) => c.name)).toEqual(['add_item']))
    await vi.waitFor(() => expect(engine.status.pending).toBe(0))
    stop()
  })

  it('start pushes a change made during a pass without waiting for the next trigger', async () => {
    const realPull = server.pull.bind(server)
    let added = false
    server.pull = async (since) => {
      if (!added) {
        added = true
        await addItem({ listId: LIST, text: 'Milk' }, o())
      }
      return realPull(since)
    }
    const stop = engine.start()
    await vi.waitFor(() => expect(server.calls.map((c) => c.name)).toEqual(['add_item']))
    await vi.waitFor(() => expect(engine.status).toMatchObject({ pending: 0, syncing: false }))
    stop()
  })
})

describe('rpcErrorFrom', () => {
  it.each([
    [{ message: 'forbidden' }, 400, 'forbidden'],
    [{ message: 'not_found' }, 400, 'not_found'],
    [{ message: 'invalid' }, 400, 'invalid'],
    [{ message: 'TypeError: fetch failed' }, 0, 'network'],
    [{ message: 'JWT expired' }, 401, 'network'],
    [{ message: 'timeout' }, 408, 'network'],
    [{ message: 'slow down' }, 429, 'network'],
    [{ message: 'bad gateway' }, 502, 'network'],
    [{ message: 'Could not find the function' }, 404, 'invalid'],
    [{ message: 'permission denied for function' }, 403, 'invalid'],
  ] as const)('%o with status %i is %s', (error, status, kind) => {
    const e = rpcErrorFrom(error, status)
    expect(e).toBeInstanceOf(RpcError)
    expect(e.kind).toBe(kind)
  })
})

describe('SupabaseServer timeouts', () => {
  const serverWith = (rpc: () => Promise<unknown>) =>
    new SupabaseServer({ rpc } as unknown as ConstructorParameters<typeof SupabaseServer>[0])

  it('a request timeout reported by supabase-js (status 0) is a network error', async () => {
    const server = serverWith(async () => ({
      data: null,
      error: { message: 'TimeoutError: signal timed out', details: '', hint: '', code: '' },
      status: 0,
    }))
    await expect(server.pull(null)).rejects.toMatchObject({ name: 'RpcError', kind: 'network' })
  })

  it('a request timeout thrown by the transport is a network error', async () => {
    const server = serverWith(async () => {
      throw new DOMException('signal timed out', 'TimeoutError')
    })
    await expect(server.rpc('add_item', {})).rejects.toMatchObject({ name: 'RpcError', kind: 'network' })
  })
})

describe('SyncEngine.idle', () => {
  it('resolves only after a running pass has finished', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const slow = new FakeServer()
    const realPull = slow.pull.bind(slow)
    slow.pull = async (since) => {
      await gate
      return realPull(since)
    }
    const e = new SyncEngine(db, slow, () => true)
    const pass = e.syncNow()
    let idle = false
    const waiting = e.idle().then(() => (idle = true))
    await Promise.resolve()
    expect(idle).toBe(false)
    release()
    await waiting
    await pass
    expect(idle).toBe(true)
  })

  it('resolves at once when nothing is running', async () => {
    await expect(new SyncEngine(db, new FakeServer(), () => true).idle()).resolves.toBeUndefined()
  })
})
