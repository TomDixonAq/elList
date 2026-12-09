import { describe, expect, it } from 'vitest'
import type { Item, List, Profile } from '../../src/domain/types'
import {
  SHOPPING_ID, canEditFully, compareTasks, completedCount, groupLists, listCountLabel, listNameFor, myLists, myTasks, openCount, partnerInitial, partnerLabel, partnerName, partnerOf,
  sharedLists, sharedTasks, whoLabel,
} from '../../src/domain/selectors'

const ME = 'me'
const THEM = 'them'
const T = '2026-12-07'

const list = (id: string, o: Partial<List> = {}): List => ({
  id, name: id, owner_id: ME, is_household: false, is_shared: false, updated_at: '2026-12-01T00:00:00Z', deleted_at: null, ...o,
})
let n = 0
const item = (id: string, o: Partial<Item> = {}): Item => ({
  id, list_id: 'L', text: id, assignee_id: null, due_date: null, repeat: null, repeat_assign: 'same', note: null,
  completed_at: null, completed_by: null, created_by: ME,
  created_at: `2026-12-01T00:00:${String(n++).padStart(2, '0')}Z`, updated_at: '2026-12-01T00:00:00Z', deleted_at: null, ...o,
})
const ids = (xs: Item[]) => xs.map((x) => x.id)

const lists = [
  list('mine'),
  list('shared', { is_shared: true }),
  list('house', { owner_id: null, is_household: true, is_shared: true }),
  list('gone', { is_shared: true, deleted_at: '2026-12-02T00:00:00Z' }),
]

describe('myTasks', () => {
  it('includes items from partner private lists (list absent) assigned to me', () => {
    const items = [item('a', { list_id: 'partner-private', assignee_id: ME }), item('b', { list_id: 'mine', assignee_id: THEM })]
    expect(ids(myTasks(items, lists, ME, { completed: false, today: T }))).toEqual(['a'])
  })
  it('excludes deleted items and items on deleted lists', () => {
    const items = [
      item('a', { list_id: 'mine', assignee_id: ME }),
      item('b', { list_id: 'mine', assignee_id: ME, deleted_at: 'x' }),
      item('c', { list_id: 'gone', assignee_id: ME }),
    ]
    expect(ids(myTasks(items, lists, ME, { completed: false, today: T }))).toEqual(['a'])
  })
})

describe('sharedTasks', () => {
  it('excludes items whose list is not present or is private', () => {
    const items = [
      item('absent', { list_id: 'nowhere', assignee_id: THEM }),
      item('private', { list_id: 'mine', assignee_id: THEM }),
      item('ok', { list_id: 'shared', assignee_id: THEM }),
      item('deletedList', { list_id: 'gone', assignee_id: THEM }),
    ]
    expect(ids(sharedTasks(items, lists, ME, { completed: false, today: T }))).toEqual(['ok'])
  })
  it('includes unassigned dated items, excludes undated unassigned', () => {
    const items = [
      item('dated', { list_id: 'house', due_date: '2026-12-09' }),
      item('undated', { list_id: 'house' }),
      item('assigned', { list_id: 'house', assignee_id: ME }),
    ]
    expect(ids(sharedTasks(items, lists, ME, { completed: false, today: T })).sort()).toEqual(['assigned', 'dated'])
  })
})

describe('compareTasks', () => {
  it('overdue, then soonest, then undated, then created_at', () => {
    const items = [
      item('undatedLate'), // created later than undatedEarly? built in order below
      item('future', { due_date: '2026-12-20' }),
      item('soon', { due_date: '2026-12-08' }),
      item('overdueNewer', { due_date: '2026-12-06' }),
      item('overdueOlder', { due_date: '2026-12-01' }),
      item('today', { due_date: T }),
    ]
    const undated2 = item('undatedLater')
    expect(ids([...items, undated2].sort(compareTasks(T)))).toEqual([
      'overdueOlder', 'overdueNewer', 'today', 'soon', 'future', 'undatedLate', 'undatedLater',
    ])
  })
})

describe('completed option', () => {
  it('returns only completed items, newest first', () => {
    const items = [
      item('open', { list_id: 'mine', assignee_id: ME }),
      item('old', { list_id: 'mine', assignee_id: ME, completed_at: '2026-12-02T00:00:00Z' }),
      item('new', { list_id: 'mine', assignee_id: ME, completed_at: '2026-12-05T00:00:00Z' }),
    ]
    expect(ids(myTasks(items, lists, ME, { completed: true, today: T }))).toEqual(['new', 'old'])
    expect(ids(myTasks(items, lists, ME, { completed: false, today: T }))).toEqual(['open'])
  })
})

describe('whoLabel', () => {
  const profiles: Profile[] = [{ id: ME, display_name: 'Me' }, { id: THEM, display_name: 'Sam' }, { id: 'new', display_name: null }]
  it('returns You / display name / your partner / Anyone', () => {
    expect(whoLabel(item('x', { assignee_id: ME }), ME, profiles)).toBe('You')
    expect(whoLabel(item('x', { assignee_id: THEM }), ME, profiles)).toBe('Sam')
    expect(whoLabel(item('x', { assignee_id: 'new' }), ME, profiles)).toBe('your partner')
    expect(whoLabel(item('x', { assignee_id: 'unknown' }), ME, profiles)).toBe('your partner')
    expect(whoLabel(item('x'), ME, profiles)).toBe('Anyone')
  })
})

describe('lists and counts', () => {
  it('myLists and sharedLists exclude deleted lists', () => {
    expect(myLists(lists, ME).map((l) => l.id)).toEqual(['mine', 'shared'])
    expect(sharedLists(lists).map((l) => l.id)).toEqual(['shared', 'house'])
  })
  it('openCount and completedCount ignore deleted', () => {
    const items = [
      item('a', { list_id: 'L' }),
      item('b', { list_id: 'L', completed_at: 'x' }),
      item('c', { list_id: 'L', deleted_at: 'x' }),
      item('d', { list_id: 'other' }),
      item('e', { list_id: 'L', completed_at: 'x', deleted_at: 'x' }),
    ]
    expect(openCount(items, 'L')).toBe(1)
    expect(completedCount(items)).toBe(1)
  })
  it('canEditFully and listNameFor depend on the list being present', () => {
    expect(canEditFully(item('x', { list_id: 'shared' }), lists)).toBe(true)
    expect(canEditFully(item('x', { list_id: 'nope' }), lists)).toBe(false)
    expect(listNameFor(item('x', { list_id: 'shared' }), lists)).toBe('shared')
    expect(listNameFor(item('x', { list_id: 'nope' }), lists)).toBeNull()
  })
})

describe('partner helpers', () => {
  const mine: Profile = { id: ME, display_name: 'Me Myself' }
  it('partnerOf is null with only my profile, else the other profile', () => {
    expect(partnerOf([mine], ME)).toBeNull()
    expect(partnerOf([mine, { id: THEM, display_name: 'Ana' }], ME)?.id).toBe(THEM)
  })
  it('partnerName uses the display name, else your partner', () => {
    expect(partnerName([mine, { id: THEM, display_name: 'Ana' }], ME)).toBe('Ana')
    expect(partnerName([mine, { id: THEM, display_name: null }], ME)).toBe('your partner')
    expect(partnerName([mine], ME)).toBe('your partner')
  })
  it('partnerLabel is partnerName capitalised, for the start of a label', () => {
    expect(partnerLabel([mine, { id: THEM, display_name: 'Ana' }], ME)).toBe('Ana')
    expect(partnerLabel([mine, { id: THEM, display_name: null }], ME)).toBe('Your partner')
    expect(partnerLabel([mine], ME)).toBe('Your partner')
  })
  it('partnerInitial is the upper-cased first letter, else ?', () => {
    expect(partnerInitial([mine, { id: THEM, display_name: 'ana' }], ME)).toBe('A')
    expect(partnerInitial([mine, { id: THEM, display_name: null }], ME)).toBe('?')
    expect(partnerInitial([mine], ME)).toBe('?')
  })
})

describe('groupLists', () => {
  const profiles: Profile[] = [{ id: ME, display_name: 'Sam' }, { id: THEM, display_name: 'Alex' }]
  const all = [
    list('todo', { name: 'To do', owner_id: null, is_household: true, is_shared: true }),
    list(SHOPPING_ID, { name: 'Shopping', owner_id: null, is_household: true, is_shared: true }),
    list('gifts', { name: 'Gifts' }),
    list('house', { name: 'House jobs', is_shared: true }),
    list('garden', { name: 'Garden', owner_id: THEM, is_shared: true }),
    list('secret', { name: 'Secret', owner_id: THEM, is_shared: false }),
  ]

  it('household first with Shopping leading, then mine, then the partner shared lists', () => {
    const g = groupLists(all, profiles, ME)
    expect(g.house.map((l) => l.name)).toEqual(['Shopping', 'To do'])
    expect(g.mine.map((l) => l.name)).toEqual(['Gifts', 'House jobs'])
    expect(g.theirs.map((l) => l.name)).toEqual(['Garden'])
  })

  it('with no partner profile there are no partner lists', () => {
    expect(groupLists(all, [{ id: ME, display_name: 'Sam' }], ME).theirs).toEqual([])
  })
})

describe('listCountLabel', () => {
  const todo = list('L', { name: 'To do' })
  const shop = list(SHOPPING_ID, { name: 'Shopping' })

  it('Shopping counts what is left to get', () => {
    const items = [item('a', { list_id: SHOPPING_ID }), item('b', { list_id: SHOPPING_ID })]
    expect(listCountLabel(shop, items, T)).toBe('2 to get')
  })

  it('other lists count open items, adding overdue ones when there are any', () => {
    const open = [item('a'), item('b'), item('c')]
    expect(listCountLabel(todo, open, T)).toBe('3 open')
    expect(listCountLabel(todo, [...open.slice(1), item('late', { due_date: '2026-12-01' })], T)).toBe('3 open · 1 overdue')
  })

  it('deleted and completed items are not counted', () => {
    const items = [item('a'), item('gone', { deleted_at: 'x' }), item('done', { completed_at: 'x', due_date: '2026-12-01' })]
    expect(listCountLabel(todo, items, T)).toBe('1 open')
  })
})
