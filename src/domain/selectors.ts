import type { Item, List, Profile } from './types'
import { isOverdue } from './dates'

export interface TaskOptions {
  completed: boolean
  /** YYYY-MM-DD; passed in so selectors stay pure. */
  today: string
}

const visibleList = (l: List) => l.deleted_at === null

/** Overdue first, then ascending due date, undated last, then created_at. */
export function compareTasks(today: string): (a: Item, b: Item) => number {
  return (a, b) => {
    const ao = a.due_date !== null && a.due_date < today
    const bo = b.due_date !== null && b.due_date < today
    if (ao !== bo) return ao ? -1 : 1
    if (a.due_date !== b.due_date) {
      if (a.due_date === null) return 1
      if (b.due_date === null) return -1
      return a.due_date < b.due_date ? -1 : 1
    }
    return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0
  }
}

function finish(items: Item[], { completed, today }: TaskOptions): Item[] {
  const live = items.filter((i) => i.deleted_at === null)
  if (completed) {
    return live
      .filter((i) => i.completed_at !== null)
      .sort((a, b) => (a.completed_at! < b.completed_at! ? 1 : a.completed_at! > b.completed_at! ? -1 : 0))
  }
  return live.filter((i) => i.completed_at === null).sort(compareTasks(today))
}

/** Items assigned to me. A list that is absent locally is the partner's private list, so still included. */
export function myTasks(items: Item[], lists: List[], me: string, opts: TaskOptions): Item[] {
  const byId = new Map(lists.map((l) => [l.id, l]))
  return finish(
    items.filter((i) => {
      if (i.assignee_id !== me) return false
      const l = byId.get(i.list_id)
      return l === undefined || visibleList(l)
    }),
    opts,
  )
}

/** Items on a visible shared or household list that have an assignee or a due date. */
export function sharedTasks(items: Item[], lists: List[], _me: string, opts: TaskOptions): Item[] {
  const shared = new Set(lists.filter((l) => visibleList(l) && (l.is_shared || l.is_household)).map((l) => l.id))
  return finish(
    items.filter((i) => shared.has(i.list_id) && (i.assignee_id !== null || i.due_date !== null)),
    opts,
  )
}

export function myLists(lists: List[], me: string): List[] {
  return lists.filter((l) => visibleList(l) && l.owner_id === me)
}

export function sharedLists(lists: List[]): List[] {
  return lists.filter((l) => visibleList(l) && (l.is_shared || l.is_household))
}

export function openCount(items: Item[], listId: string): number {
  return items.filter((i) => i.list_id === listId && i.deleted_at === null && i.completed_at === null).length
}

export function completedCount(items: Item[]): number {
  return items.filter((i) => i.deleted_at === null && i.completed_at !== null).length
}

export function whoLabel(item: Item, me: string, profiles: Profile[]): string {
  if (item.assignee_id === null) return 'Anyone'
  if (item.assignee_id === me) return 'You'
  return profiles.find((p) => p.id === item.assignee_id)?.display_name || 'your partner'
}

export function canEditFully(item: Item, lists: List[]): boolean {
  return lists.some((l) => l.id === item.list_id)
}

export function listNameFor(item: Item, lists: List[]): string | null {
  return lists.find((l) => l.id === item.list_id)?.name ?? null
}

export function partnerOf(profiles: Profile[], me: string): Profile | null {
  return profiles.find((p) => p.id !== me) ?? null
}

export function partnerName(profiles: Profile[], me: string): string {
  return partnerOf(profiles, me)?.display_name || 'your partner'
}

/** partnerName for the start of a label or button ("Your partner"); mid-sentence use partnerName. */
export function partnerLabel(profiles: Profile[], me: string): string {
  const name = partnerName(profiles, me)
  return name.charAt(0).toUpperCase() + name.slice(1)
}

export function partnerInitial(profiles: Profile[], me: string): string {
  return partnerOf(profiles, me)?.display_name?.trim().charAt(0).toUpperCase() || '?'
}

/** The household Shopping list, which always comes first and counts "to get". */
export const SHOPPING_ID = '00000000-0000-4000-8000-000000000001'

/** Lists as the Lists screen and Today's strip show them: household (Shopping first), mine, then the partner's shared ones. */
export function groupLists(lists: List[], profiles: Profile[], me: string): { house: List[]; mine: List[]; theirs: List[] } {
  const partner = partnerOf(profiles, me)
  const house = sharedLists(lists)
    .filter((l) => l.is_household)
    .sort((a, b) => (a.id === SHOPPING_ID ? -1 : b.id === SHOPPING_ID ? 1 : a.name.localeCompare(b.name)))
  const mine = myLists(lists, me).filter((l) => !l.is_household)
  const theirs = partner ? sharedLists(lists).filter((l) => !l.is_household && l.owner_id === partner.id) : []
  return { house, mine, theirs }
}

/** "3 to get" for Shopping; otherwise "4 open", or "4 open · 1 overdue". */
export function listCountLabel(list: List, items: Item[], today: string): string {
  const n = openCount(items, list.id)
  if (list.id === SHOPPING_ID) return `${n} to get`
  const late = items.filter(
    (i) => i.list_id === list.id && i.deleted_at === null && i.completed_at === null && i.due_date !== null && isOverdue(i.due_date, today),
  ).length
  return late > 0 ? `${n} open · ${late} overdue` : `${n} open`
}
