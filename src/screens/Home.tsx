import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Leaves } from '../theme/Leaves'
import { Greeting } from '../components/Greeting'
import { TaskRow } from '../components/TaskRow'
import { ListTile } from '../components/ListTile'
import { ShowCompleted } from '../components/ShowCompleted'
import { Fab } from '../components/Fab'
import { ItemSheet } from '../components/ItemSheet'
import { useItems, useLists, useMe, useProfiles } from '../data/hooks'
import { createList } from '../data/listOps'
import { signOut } from '../auth/useSession'
import { todayLocal } from '../domain/dates'
import { myLists, myTasks, openCount, sharedLists, sharedTasks } from '../domain/selectors'
import type { Item } from '../domain/types'

type Tab = 'mine' | 'shared'
const TAB_KEY = 'ellist.homeTab'
const TODO_LIST_ID = '00000000-0000-4000-8000-000000000002'
const OFFLINE_MSG = "You're offline. New lists need a connection."

function readTab(): Tab {
  try {
    return localStorage.getItem(TAB_KEY) === 'shared' ? 'shared' : 'mine'
  } catch {
    return 'mine'
  }
}

export function Home() {
  const navigate = useNavigate()
  const me = useMe()
  const profiles = useProfiles()
  const lists = useLists()
  const items = useItems()
  const [tab, setTabState] = useState<Tab>(readTab)
  const [expanded, setExpanded] = useState<Record<Tab, boolean>>({ mine: false, shared: false })
  const [menu, setMenu] = useState<'closed' | 'menu' | 'form'>('closed')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const setTab = (t: Tab) => {
    setTabState(t)
    try {
      localStorage.setItem(TAB_KEY, t)
    } catch {
      // Storage unavailable: the tab just won't be remembered.
    }
  }

  const today = todayLocal()
  const shared = tab === 'shared'
  const select = shared ? sharedTasks : myTasks
  const who = me ?? ''
  const open = me ? select(items, lists, who, { completed: false, today }) : []
  const completed = me ? select(items, lists, who, { completed: true, today }) : []
  const tiles = shared ? sharedLists(lists) : me ? myLists(lists, me) : []

  const openItem = (item: Item) => setOpenId(item.id)

  const row = (item: Item) => (
    <TaskRow key={item.id} item={item} me={who} profiles={profiles} lists={lists} today={today} variant={shared ? 'everyone' : 'me'} onOpen={openItem} />
  )

  const closeMenu = () => {
    setMenu('closed')
    setError(null)
    setName('')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || busy) return
    if (!navigator.onLine) {
      setError(OFFLINE_MSG)
      return
    }
    setBusy(true)
    try {
      const id = await createList(trimmed)
      navigate(`/list/${id}`)
    } catch (err) {
      setError(err instanceof Error && err.message === 'offline' ? OFFLINE_MSG : "Couldn't create the list. Try again.")
      setBusy(false)
    }
  }

  return (
    <main className="home">
      <Leaves />
      <h1 className="sr-only">Home</h1>
      <Greeting />
      <div className="tabs" role="tablist" aria-label="Home">
        {(['mine', 'shared'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {t === 'mine' ? 'Mine' : 'Shared'}
          </button>
        ))}
      </div>

      <section aria-label={shared ? 'All tasks' : 'My tasks'}>
        <h2 className="sec">{shared ? 'All tasks' : 'My tasks'}</h2>
        {open.length > 0 ? (
          <ul className="card">{open.map(row)}</ul>
        ) : (
          <p className="empty">Nothing to do.</p>
        )}
        {expanded[tab] && completed.length > 0 && <ul className="card">{completed.map(row)}</ul>}
        <ShowCompleted
          count={completed.length}
          expanded={expanded[tab]}
          onToggle={() => setExpanded((x) => ({ ...x, [tab]: !x[tab] }))}
        />
      </section>

      <section aria-label={shared ? 'Shared lists' : 'My lists'}>
        <h2 className="sec">{shared ? 'Shared lists' : 'My lists'}</h2>
        <ul className="lists">
          {tiles.map((l) => (
            <ListTile key={l.id} list={l} count={openCount(items, l.id)} onOpen={(x) => navigate(`/list/${x.id}`)} />
          ))}
        </ul>
      </section>

      <button type="button" className="signout" onClick={() => void signOut()}>
        Sign out
      </button>

      {menu !== 'closed' && (
        <div className="fab-menu" role="menu">
          {menu === 'menu' ? (
            <>
              <button type="button" role="menuitem" onClick={() => navigate(`/list/${TODO_LIST_ID}`)}>
                Add to To do
              </button>
              <button type="button" role="menuitem" onClick={() => setMenu('form')}>
                New list
              </button>
            </>
          ) : (
            <form onSubmit={submit}>
              <input
                aria-label="List name"
                value={name}
                maxLength={80}
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
              <button type="submit" disabled={busy}>
                Create
              </button>
            </form>
          )}
          {error && <p className="note" role="alert">{error}</p>}
        </div>
      )}
      {openId !== null && <ItemSheet itemId={openId} onClose={() => setOpenId(null)} />}
      <Fab expanded={menu !== 'closed'} onClick={() => (menu === 'closed' ? setMenu('menu') : closeMenu())} />
    </main>
  )
}
