import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { AddBar } from '../components/AddBar'
import { ConfirmSheet } from '../components/ConfirmSheet'
import { Icon } from '../components/Icon'
import { TaskRow } from '../components/TaskRow'
import { showToast } from '../components/toastStore'
import { useOffline } from '../components/useOffline'
import { useSheets } from '../app/sheets'
import { useToday } from '../app/useToday'
import { useStore } from '../data/hooks'
import { deleteList, renameList, setListShared } from '../data/listOps'
import { compareTasks, openCount, partnerOf, partnerName } from '../domain/selectors'
import { groupByTag, tagForText } from '../domain/tags'
import type { Item, List, Profile } from '../domain/types'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Waits for the local store, so nothing is drawn from half-loaded data. */
export function ListScreen() {
  const store = useStore()
  if (!store || store.me === null) return <main className="list-screen" aria-busy="true" />
  return <ListLoaded me={store.me} profiles={store.profiles} lists={store.lists} items={store.items} />
}

function ListLoaded({ me, profiles, lists, items }: { me: string; profiles: Profile[]; lists: List[]; items: Item[] }) {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const sheets = useSheets()
  const today = useToday()
  const offline = useOffline()
  const [showDone, setShowDone] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState('')
  const [leaving, setLeaving] = useState(false)
  const menuWrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: Event) => {
      if (menuWrap.current && !menuWrap.current.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const locState = location.state as { from?: string; confirm?: string; listFirst?: true } | null
  const confirmDelete = locState?.confirm === 'deleteList'
  const fromToday = locState?.from === 'today'

  // After deleting a list that wasn't opened from Lists: once back on the list's
  // own entry (the confirm closed), swap it for Lists so back never finds it.
  useEffect(() => {
    if (leaving && !confirmDelete) navigate('/lists', { replace: true })
  }, [leaving, confirmDelete, navigate])
  const backLabel = fromToday ? 'Today' : 'Lists'
  // A key of "default" is the first entry: nothing inside the app to go back to.
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/lists', { replace: true }))
  const back = (
    <button type="button" className="back-btn" aria-label={`Back to ${backLabel}`} onClick={goBack}>
      <Icon name="back" size={20} />
      <span>{backLabel}</span>
    </button>
  )

  if (leaving) return <main className="list-screen" aria-busy="true" />
  const list = lists.find((l) => l.id === id && l.deleted_at === null)
  if (!list) {
    return (
      <main className="list-screen">
        <div className="list-top">{back}</div>
        <p className="empty">This list isn't available.</p>
      </main>
    )
  }

  const owner = list.owner_id === me
  const canRename = list.is_household || owner
  const canChange = !list.is_household && owner
  const hasActions = canRename || canChange

  const partner = partnerOf(profiles, me)
  const pname = partnerName(profiles, me)
  const n = openCount(items, list.id)
  const kind = list.is_household
    ? 'For the house'
    : owner
      ? list.is_shared
        ? partner
          ? `Shared with ${pname}`
          : 'Shared'
        : 'Private'
      : `${cap(pname)}'s list`

  const mine = items.filter((i) => i.list_id === list.id && i.deleted_at === null)
  const open = mine.filter((i) => i.completed_at === null).sort(compareTasks(today)) // by due date, undated last, then oldest first
  const groups = groupByTag(open)
  const grouped = groups.some((g) => g.tag !== null)
  const done = mine
    .filter((i) => i.completed_at !== null)
    .sort((a, b) => (a.completed_at! < b.completed_at! ? 1 : a.completed_at! > b.completed_at! ? -1 : 0))

  const fail = () => showToast({ message: offline ? 'Needs a connection' : "Couldn't change that. Try again." })

  const startRename = () => {
    setMenuOpen(false)
    setDraft(list.name)
    setRenaming(true)
  }
  const saveRename = async (e: FormEvent) => {
    e.preventDefault()
    const name = draft.trim()
    if (name === '' || offline) return
    if (name === list.name) {
      setRenaming(false)
      return
    }
    try {
      await renameList(list.id, name)
      setRenaming(false)
    } catch {
      fail()
    }
  }
  const togglePrivacy = async () => {
    setMenuOpen(false)
    try {
      await setListShared(list.id, !list.is_shared)
    } catch {
      fail()
    }
  }
  const doDelete = async () => {
    try {
      await deleteList(list.id)
    } catch {
      navigate(-1) // close the confirm, stay on the list
      fail()
      return
    }
    // Leave past the confirm and the deleted list. Opened from Lists, that is
    // where two steps back lands; otherwise step back to the list and replace it.
    if (!fromToday && !locState?.listFirst) navigate(-2)
    else {
      setLeaving(true)
      navigate(-1)
    }
  }

  const row = (item: Item, prefix = '') => (
    <TaskRow
      key={`${prefix}${item.id}`}
      item={item}
      me={me}
      profiles={profiles}
      lists={lists}
      today={today}
      variant="list"
      onOpen={(i) => sheets.open({ sheet: 'item', id: i.id })}
    />
  )

  const need = offline ? <span className="menu-need">Needs a connection</span> : null

  return (
    <main className="list-screen">
      <div className="list-top">
        {back}
        {hasActions && !renaming && (
          <div className="menu-wrap" ref={menuWrap}>
            <button
              type="button"
              className="round-btn"
              aria-label="List actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Icon name="more" size={22} />
            </button>
            {menuOpen && (
              <div className="menu" role="menu" aria-label="List actions">
                {canRename && (
                  <button type="button" role="menuitem" className="menu-item" disabled={offline} onClick={startRename}>
                    Rename{need}
                  </button>
                )}
                {canChange && (
                  <button type="button" role="menuitem" className="menu-item" disabled={offline} onClick={() => void togglePrivacy()}>
                    {list.is_shared ? 'Make private' : 'Make shared'}
                    {need}
                  </button>
                )}
                {canChange && (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item danger"
                    disabled={offline}
                    onClick={() => {
                      setMenuOpen(false)
                      navigate(location.pathname, {
                        state: {
                          ...locState,
                          confirm: 'deleteList',
                          opened: true,
                          // The list is the first entry: there is no Lists behind it to go back to.
                          ...(location.key === 'default' ? { listFirst: true } : {}),
                        },
                      })
                    }}
                  >
                    Delete list…
                    {need}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {renaming ? (
        <form className="rename" onSubmit={(e) => void saveRename(e)}>
          <input
            aria-label="List name"
            value={draft}
            autoFocus
            maxLength={80}
            enterKeyHint="done"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setRenaming(false)
            }}
          />
          <div className="rename-actions">
            <button type="submit" className="btn primary" disabled={draft.trim() === '' || offline}>Save</button>
            <button type="button" className="btn" onClick={() => setRenaming(false)}>Cancel</button>
          </div>
          {offline && <p className="note">Needs a connection</p>}
        </form>
      ) : (
        <h1 className="title">{list.name}</h1>
      )}
      <p className="list-sub">{kind} · {n} open</p>

      {open.length === 0 ? (
        <p className="empty">Nothing here yet.</p>
      ) : grouped ? (
        // Tagged: a heading and card per tag, A to Z, untagged last under Other.
        groups.map((g) => (
          <section key={g.tag ?? ''} className="tag-group" aria-label={g.tag ?? 'Other'}>
            <h2 className="sec-head tag-head">{g.tag ?? 'Other'}</h2>
            <ul className="card">{g.items.map((i) => row(i))}</ul>
          </section>
        ))
      ) : (
        <ul className="card">{open.map((i) => row(i))}</ul>
      )}
      {done.length > 0 && (
        <>
          <button type="button" className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone((x) => !x)}>
            <span>{done.length} done</span>
            <span className={`done-chevron${showDone ? ' open' : ''}`}><Icon name="chevron" size={16} /></span>
          </button>
          {showDone && <ul className="card">{done.map((i) => row(i, 'done-'))}</ul>}
        </>
      )}

      <AddBar listId={list.id} listName={list.name} tagFor={(text) => tagForText(items, list.id, text)} />
      {confirmDelete && (
        <ConfirmSheet
          title={`Delete '${list.name}'?`}
          body="The list and everything on it will be deleted."
          confirmLabel="Delete list"
          onConfirm={() => void doDelete()}
          onCancel={() => navigate(-1)}
        />
      )}
    </main>
  )
}
