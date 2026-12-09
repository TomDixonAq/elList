import { useState } from 'react'
import { Leaves } from '../theme/Leaves'
import { Greeting } from '../components/Greeting'
import { Segmented } from '../components/Choice'
import { Icon } from '../components/Icon'
import { TaskRow } from '../components/TaskRow'
import { ListsStrip } from '../components/ListsStrip'
import { useSheets } from '../app/sheets'
import { useToday } from '../app/useToday'
import { useStore } from '../data/hooks'
import { bucketToday, doneToday, todayItems, type TodayView } from '../domain/today'
import type { Item, List, Profile } from '../domain/types'

const VIEW_KEY = 'ellist.todayView'

function readView(): TodayView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'everyone' ? 'everyone' : 'me'
  } catch {
    return 'me'
  }
}

/** Waits for the local store, so nothing is drawn from half-loaded data. */
export function Today() {
  const store = useStore()
  if (!store || store.me === null) return <main className="today" aria-busy="true" />
  return <TodayLoaded me={store.me} profiles={store.profiles} lists={store.lists} items={store.items} />
}

function TodayLoaded({ me, profiles, lists, items }: { me: string; profiles: Profile[]; lists: List[]; items: Item[] }) {
  const today = useToday()
  const sheets = useSheets()
  const [view, setViewState] = useState<TodayView>(readView)
  const [showLater, setShowLater] = useState(false)
  const [showDone, setShowDone] = useState(false)

  const setView = (v: TodayView) => {
    setViewState(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      // Storage unavailable: the choice just won't be remembered.
    }
  }

  const name = profiles.find((p) => p.id === me)?.display_name?.trim() ?? ''
  const sections = bucketToday(todayItems(view, items, lists, me), today)
  const done = doneToday(view, items, lists, me, today)
  const { overdue } = sections
  const empty = overdue.length + sections.today.length + sections.comingUp.length + sections.anyTime.length === 0
  // With nothing else for me, the next item ahead shows straight away rather than behind "n later".
  const promote = empty && view === 'me' && sections.later.length > 0
  const comingUp = promote ? sections.later.slice(0, 1) : sections.comingUp
  const later = promote ? sections.later.slice(1) : sections.later

  const row = (item: Item, showDate: boolean, key = item.id) => (
    <TaskRow
      key={key}
      item={item}
      me={me}
      profiles={profiles}
      lists={lists}
      today={today}
      variant={view}
      showDate={showDate}
      onOpen={(i) => sheets.open({ sheet: 'item', id: i.id })}
    />
  )

  const section = (title: string, rows: Item[], showDate: boolean, danger = false) =>
    rows.length > 0 && (
      <section aria-label={title}>
        <h2 className={`sec-head${danger ? ' danger' : ''}`}>
          {title} <span className="count">{rows.length}</span>
        </h2>
        <ul className="card">{rows.map((i) => row(i, showDate))}</ul>
      </section>
    )

  return (
    <main className="today">
      <Leaves />
      <header className="today-head">
        <Greeting name={name} />
        <button type="button" className="initial" aria-label="You: settings and sign out" onClick={() => sheets.open({ sheet: 'you' })}>
          {name.charAt(0).toUpperCase() || '?'}
        </button>
      </header>

      <div className="today-switch">
        <Segmented
          label="Whose jobs"
          value={view}
          onChange={setView}
          options={[{ value: 'me', label: 'Me' }, { value: 'everyone', label: 'Everyone' }]}
        />
      </div>
      {/* In both views, at the same height, so switching doesn't move the page. */}
      <p className="today-note">{view === 'me' ? 'Jobs for you, plus dated jobs for anyone.' : 'Jobs on shared lists, for both of you. Private lists stay out.'}</p>

      <ListsStrip me={me} profiles={profiles} lists={lists} items={items} today={today} />

      {empty && (
        <div className="today-empty">
          <p className="today-empty-title">{view === 'me' ? 'Nothing for you today' : 'Nothing for either of you today'}</p>
        </div>
      )}

      {section('Overdue', overdue, true, true)}
      {section('Today', sections.today, false)}
      {comingUp.length + later.length > 0 && (
        <section aria-label="Coming up">
          <h2 className="sec-head">
            Coming up {comingUp.length > 0 && <span className="count">{comingUp.length}</span>}
          </h2>
          <ul className="card">
            {comingUp.map((i) => row(i, true))}
            {showLater && later.map((i) => row(i, true))}
            {later.length > 0 && (
              <li className="later-row">
                <button type="button" className="later-toggle" aria-expanded={showLater} onClick={() => setShowLater((s) => !s)}>
                  {showLater ? 'Show less' : `${later.length} later`}
                </button>
              </li>
            )}
          </ul>
        </section>
      )}
      {section('Any time', sections.anyTime, false)}

      {done.length > 0 && (
        <section aria-label="Done today">
          <button type="button" className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone((s) => !s)}>
            <span>Done today ({done.length})</span>
            <span className={`done-chevron${showDone ? ' open' : ''}`}>
              <Icon name="chevron" size={18} />
            </span>
          </button>
          {showDone && <ul className="card">{done.map((i) => row(i, false, `done-${i.id}`))}</ul>}
        </section>
      )}
    </main>
  )
}
