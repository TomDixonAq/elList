import { describe, expect, it } from 'vitest'
import type { Item, List } from '../../src/domain/types'
import { bucketToday, doneToday, inView, todayItems } from '../../src/domain/today'

const A = 'A'
const B = 'B'
const T = '2026-12-09'

const list = (id: string, o: Partial<List> = {}): List => ({
  id, name: id, owner_id: A, is_household: false, is_shared: false, updated_at: '2026-12-01T00:00:00Z', deleted_at: null, ...o,
})
let n = 0
const item = (id: string, o: Partial<Item> = {}): Item => ({
  id, list_id: 'MP', text: id, assignee_id: null, due_date: null, repeat: null, repeat_assign: 'same', note: null,
  completed_at: null, completed_by: null, created_by: A,
  created_at: `2026-12-01T00:00:${String(n++).padStart(2, '0')}Z`, updated_at: '2026-12-01T00:00:00Z', deleted_at: null, ...o,
})
const ids = (xs: Item[]) => xs.map((x) => x.id)

const lists = [
  list('SH', { owner_id: B, is_shared: true }),
  list('HH', { owner_id: null, is_household: true, is_shared: true }),
  list('MP'),
  list('DEL', { is_shared: true, deleted_at: '2026-12-02T00:00:00Z' }),
]

describe('inView', () => {
  const D = '2026-12-10'
  it.each([
    ['assignee A on SH', { list_id: 'SH', assignee_id: A }, [true, true]],
    ['A on HH', { list_id: 'HH', assignee_id: A }, [true, true]],
    ['A on MP', { list_id: 'MP', assignee_id: A }, [true, false]],
    ['A on PP', { list_id: 'PP', assignee_id: A }, [true, true]],
    ['B on SH', { list_id: 'SH', assignee_id: B }, [false, true]],
    ['B on MP', { list_id: 'MP', assignee_id: B }, [false, true]],
    ['null+date on SH', { list_id: 'SH', due_date: D }, [true, true]],
    ['null+date on MP', { list_id: 'MP', due_date: D }, [true, false]],
    ['null no date on SH', { list_id: 'SH' }, [false, false]],
    ['null no date on MP', { list_id: 'MP' }, [false, false]],
    ['B on PP', { list_id: 'PP', assignee_id: B }, [false, false]],
    ['A on a deleted list', { list_id: 'DEL', assignee_id: A }, [false, false]],
  ] as [string, Partial<Item>, [boolean, boolean]][])('%s', (_name, o, [me, everyone]) => {
    const i = item('x', o)
    expect([inView('me', i, lists, A), inView('everyone', i, lists, A)]).toEqual([me, everyone])
  })
})

describe('todayItems', () => {
  it('drops ticked and deleted items', () => {
    const xs = [
      item('open', { assignee_id: A }),
      item('ticked', { assignee_id: A, completed_at: '2026-12-09T08:00:00Z' }),
      item('deleted', { assignee_id: A, deleted_at: '2026-12-09T08:00:00Z' }),
    ]
    expect(ids(todayItems('me', xs, lists, A))).toEqual(['open'])
  })
})

describe('bucketToday', () => {
  const d = (k: number) => {
    const x = new Date(Date.UTC(2026, 11, 9 + k))
    return x.toISOString().slice(0, 10)
  }
  it('splits overdue, today, the next 7 days, later and undated', () => {
    const xs = [null, d(8), d(7), d(1), d(0), d(-1), d(-3)].map((due, k) => item(`i${k}`, { due_date: due }))
    const s = bucketToday(xs, T)
    expect(s.overdue.map((i) => i.due_date)).toEqual([d(-3), d(-1)])
    expect(s.today.map((i) => i.due_date)).toEqual([d(0)])
    expect(s.comingUp.map((i) => i.due_date)).toEqual([d(1), d(7)])
    expect(s.later.map((i) => i.due_date)).toEqual([d(8)])
    expect(s.anyTime.map((i) => i.due_date)).toEqual([null])
  })
  it('breaks due-date ties by created_at', () => {
    const late = item('late', { due_date: T, created_at: '2026-12-05T00:00:00Z' })
    const early = item('early', { due_date: T, created_at: '2026-12-02T00:00:00Z' })
    expect(ids(bucketToday([late, early], T).today)).toEqual(['early', 'late'])
    const u1 = item('u1', { created_at: '2026-12-05T00:00:00Z' })
    const u2 = item('u2', { created_at: '2026-12-02T00:00:00Z' })
    expect(ids(bucketToday([u1, u2], T).anyTime)).toEqual(['u2', 'u1'])
  })
})

describe('doneToday', () => {
  const at = (h: number) => new Date(2026, 11, 9, h, 0).toISOString()
  it('keeps items ticked today in local time, newest first, and respects the view', () => {
    const xs = [
      item('mineOld', { list_id: 'MP', assignee_id: A, completed_at: at(8) }),
      item('mineNew', { list_id: 'MP', assignee_id: A, completed_at: at(20) }),
      item('shared', { list_id: 'SH', assignee_id: A, completed_at: at(12) }),
      item('yesterday', { list_id: 'MP', assignee_id: A, completed_at: new Date(2026, 11, 8, 23, 0).toISOString() }),
      item('gone', { list_id: 'MP', assignee_id: A, completed_at: at(9), deleted_at: at(10) }),
    ]
    expect(ids(doneToday('me', xs, lists, A, T))).toEqual(['mineNew', 'shared', 'mineOld'])
    expect(ids(doneToday('everyone', xs, lists, A, T))).toEqual(['shared'])
  })
})
