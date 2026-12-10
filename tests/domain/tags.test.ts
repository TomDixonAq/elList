import { describe, expect, it } from 'vitest'
import { canonicalTag, groupByTag, listTags, tagForText } from '../../src/domain/tags'
import type { Item } from '../../src/domain/types'

const L = 'list-1'
let n = 0
const item = (text: string, tag: string | null | undefined, over: Partial<Item> = {}): Item => ({
  id: `i${++n}`,
  list_id: L,
  text,
  assignee_id: null,
  due_date: null,
  repeat: null,
  repeat_assign: 'same',
  note: null,
  ...(tag === undefined ? {} : { tag }),
  completed_at: null,
  completed_by: null,
  created_by: 'me',
  created_at: `2026-12-01T09:00:${String(n).padStart(2, '0')}.000Z`,
  updated_at: '2026-12-01T09:00:00.000Z',
  deleted_at: null,
  ...over,
})

describe('groupByTag', () => {
  it('with no tags at all, gives one untagged group in the same order', () => {
    const items = [item('Milk', null), item('Eggs', undefined)]
    expect(groupByTag(items)).toEqual([{ tag: null, items }])
  })

  it('groups A to Z ignoring case, keeps order inside each group, untagged last', () => {
    const bread = item('Bread', 'Bakery')
    const milk = item('Milk', 'dairy')
    const foil = item('Foil', null)
    const rolls = item('Rolls', 'bakery')
    const cheese = item('Cheese', 'Dairy')
    const groups = groupByTag([bread, milk, foil, rolls, cheese])
    expect(groups.map((g) => g.tag)).toEqual(['Bakery', 'dairy', null])
    expect(groups.map((g) => g.items.map((i) => i.text))).toEqual([['Bread', 'Rolls'], ['Milk', 'Cheese'], ['Foil']])
  })

  it('a group is spelt the way it was first added, even if a later spelling sorts first', () => {
    const bread = item('Bread', 'Bakery')
    const rolls = item('Rolls', 'bakery', { due_date: '2026-12-02' })
    expect(groupByTag([rolls, bread]).map((g) => g.tag)).toEqual(['Bakery'])
  })

  it('an empty list has no groups', () => {
    expect(groupByTag([])).toEqual([])
  })
})

describe('listTags', () => {
  it('the tags used on this list, once each, A to Z, ticked items included, deleted and other lists left out', () => {
    const items = [
      item('Bread', 'Bakery'),
      item('Milk', 'Dairy', { completed_at: '2026-12-02T00:00:00Z' }),
      item('Rolls', 'bakery'),
      item('Old', 'Gone', { deleted_at: '2026-12-02T00:00:00Z' }),
      item('Elsewhere', 'Garage', { list_id: 'other' }),
      item('Plain', null),
    ]
    expect(listTags(items, L)).toEqual(['Bakery', 'Dairy'])
  })
})

describe('canonicalTag', () => {
  it('takes the spelling already on the list, trims, and keeps a new one as typed', () => {
    expect(canonicalTag(' bakery ', ['Bakery', 'Dairy'])).toBe('Bakery')
    expect(canonicalTag(' Frozen ', ['Bakery'])).toBe('Frozen')
    expect(canonicalTag('   ', ['Bakery'])).toBeNull()
  })
})

describe('tagForText', () => {
  it('reuses the tag from the latest item on this list with the same text, ignoring case and spaces', () => {
    const items = [
      item('Milk', 'Fridge'),
      item('milk ', 'Dairy'),
      item('Milk', 'Wrong list', { list_id: 'other' }),
      item('Milk', 'Deleted', { deleted_at: '2026-12-03T00:00:00Z' }),
      item('Milk', null),
    ]
    expect(tagForText(items, L, '  MILK ')).toBe('Dairy')
    expect(tagForText(items, L, 'Bread')).toBeNull()
  })
})
