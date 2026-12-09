import { daysBetween, localDateOf } from './dates'
import { compareTasks } from './selectors'
import type { Item, List } from './types'

export type TodayView = 'me' | 'everyone'

export interface TodaySections {
  overdue: Item[]
  today: Item[]
  comingUp: Item[]
  later: Item[]
  anyTime: Item[]
}

/**
 * Membership of the Today screen, ignoring completion (callers filter ticked and deleted).
 * A list that is not stored locally is the partner's private list.
 */
export function inView(view: TodayView, item: Item, lists: List[], me: string): boolean {
  const list = lists.find((l) => l.id === item.list_id)
  const visible = list !== undefined && list.deleted_at === null
  const absent = list === undefined
  const { assignee_id: who, due_date: due } = item
  if (view === 'me') {
    return (who === me && (absent || visible)) || (who === null && due !== null && visible)
  }
  if (absent) return who === me
  if (!visible) return false
  if (list.is_shared || list.is_household) return who !== null || due !== null
  return list.owner_id === me && who !== null && who !== me
}

export function todayItems(view: TodayView, items: Item[], lists: List[], me: string): Item[] {
  return items.filter((i) => i.deleted_at === null && i.completed_at === null && inView(view, i, lists, me))
}

export function bucketToday(items: Item[], today: string): TodaySections {
  const sections: TodaySections = { overdue: [], today: [], comingUp: [], later: [], anyTime: [] }
  for (const i of [...items].sort(compareTasks(today))) {
    if (i.due_date === null) sections.anyTime.push(i)
    else {
      const diff = daysBetween(today, i.due_date)
      if (diff < 0) sections.overdue.push(i)
      else if (diff === 0) sections.today.push(i)
      else if (diff <= 7) sections.comingUp.push(i)
      else sections.later.push(i)
    }
  }
  return sections
}

export function doneToday(view: TodayView, items: Item[], lists: List[], me: string, today: string): Item[] {
  return items
    .filter(
      (i) =>
        i.deleted_at === null &&
        i.completed_at !== null &&
        localDateOf(i.completed_at) === today &&
        inView(view, i, lists, me),
    )
    .sort((a, b) => (a.completed_at! < b.completed_at! ? 1 : a.completed_at! > b.completed_at! ? -1 : 0))
}
