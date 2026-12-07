import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { QuickAdd } from '../components/QuickAdd'
import { ItemSheet } from '../components/ItemSheet'
import { ShowCompleted } from '../components/ShowCompleted'
import { TaskRow } from '../components/TaskRow'
import { useItems, useLists, useMe, useProfiles } from '../data/hooks'
import { todayLocal } from '../domain/dates'
import type { Item } from '../domain/types'

const byCreated = (a: Item, b: Item) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0)

export function ListScreen() {
  const { id = '' } = useParams()
  const me = useMe()
  const profiles = useProfiles()
  const lists = useLists()
  const items = useItems()
  const [expanded, setExpanded] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const list = lists.find((l) => l.id === id && l.deleted_at === null)
  if (!list) {
    return (
      <main className="listscreen">
        <p>This list isn't available.</p>
        <Link to="/">Home</Link>
      </main>
    )
  }

  const today = todayLocal()
  const mine = items.filter((i) => i.list_id === id && i.deleted_at === null)
  const open = mine.filter((i) => i.completed_at === null).sort(byCreated)
  const done = mine
    .filter((i) => i.completed_at !== null)
    .sort((a, b) => (a.completed_at! < b.completed_at! ? 1 : -1))
  const canSettings = list.is_household || (me !== null && list.owner_id === me)

  const row = (item: Item) => (
    <TaskRow
      key={item.id}
      item={item}
      me={me ?? ''}
      profiles={profiles}
      lists={lists}
      today={today}
      showWho
      showList={false}
      onOpen={(i) => setOpenId(i.id)}
    />
  )

  return (
    <main className="listscreen">
      <header className="listhead">
        <Link to="/" aria-label="Back">←</Link>
        <h1>{list.name}</h1>
        {canSettings && (
          <Link to={`/list/${list.id}/settings`} aria-label="List settings">⚙</Link>
        )}
      </header>

      {open.length > 0 ? <ul className="card">{open.map(row)}</ul> : <p className="empty">Nothing here yet.</p>}
      {expanded && done.length > 0 && <ul className="card">{done.map(row)}</ul>}
      <ShowCompleted count={done.length} expanded={expanded} onToggle={() => setExpanded((x) => !x)} />

      <QuickAdd listId={list.id} autoFocus />
      {openId !== null && <ItemSheet itemId={openId} onClose={() => setOpenId(null)} />}
    </main>
  )
}
