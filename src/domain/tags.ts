import type { Item } from './types'

/** One optional tag per item ("Bakery", "Living Room"); a list groups its items under them. */
export const TAG_MAX = 40

const key = (s: string) => s.trim().toLocaleLowerCase()

export type TagGroup = { tag: string | null; items: Item[] }

/**
 * Splits items (already in list order) into groups by tag: A to Z ignoring
 * case, each in the order given, untagged last. A group is spelt the way its
 * earliest-added item spells it, as in listTags.
 */
export function groupByTag(items: Item[]): TagGroup[] {
  const groups = new Map<string, TagGroup & { since: string }>()
  const untagged: Item[] = []
  for (const i of items) {
    const tag = i.tag ?? null
    if (tag === null) {
      untagged.push(i)
      continue
    }
    const k = key(tag)
    const g = groups.get(k)
    if (!g) groups.set(k, { tag, items: [i], since: i.created_at })
    else {
      g.items.push(i)
      if (i.created_at < g.since) Object.assign(g, { tag, since: i.created_at })
    }
  }
  const sorted = [...groups.values()]
    .sort((a, b) => key(a.tag!).localeCompare(key(b.tag!)))
    .map(({ tag, items }): TagGroup => ({ tag, items }))
  return untagged.length > 0 ? [...sorted, { tag: null, items: untagged }] : sorted
}

/** The tags used on a list (ticked items too), once each, A to Z. */
export function listTags(items: Item[], listId: string): string[] {
  const seen = new Map<string, string>()
  const mine = items
    .filter((i) => i.list_id === listId && i.deleted_at === null && (i.tag ?? null) !== null)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0))
  for (const i of mine) if (!seen.has(key(i.tag!))) seen.set(key(i.tag!), i.tag!)
  return [...seen.values()].sort((a, b) => key(a).localeCompare(key(b)))
}

/** A typed tag, trimmed and spelt the way the list already spells it; blank is none. */
export function canonicalTag(typed: string, existing: string[]): string | null {
  const t = typed.trim()
  if (t === '') return null
  return existing.find((e) => key(e) === key(t)) ?? t
}

/** The tag of the latest item on this list with the same text, so buying milk again lands under Dairy. */
export function tagForText(items: Item[], listId: string, text: string): string | null {
  const k = key(text)
  let best: Item | null = null
  for (const i of items) {
    if (i.list_id !== listId || i.deleted_at !== null || (i.tag ?? null) === null || key(i.text) !== k) continue
    if (best === null || i.created_at > best.created_at) best = i
  }
  return best?.tag ?? null
}
