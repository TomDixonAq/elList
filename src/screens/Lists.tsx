import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { useSheets } from '../app/sheets'
import { useToday } from '../app/useToday'
import { useStore } from '../data/hooks'
import { SHOPPING_ID, groupLists, listCountLabel, openCount, partnerOf, partnerName } from '../domain/selectors'
import type { Item, List, Profile } from '../domain/types'

/** Waits for the local store, so nothing is drawn from half-loaded data. */
export function Lists() {
  const store = useStore()
  if (!store || store.me === null) return <main className="lists-screen" aria-busy="true" />
  return <ListsLoaded me={store.me} profiles={store.profiles} lists={store.lists} items={store.items} />
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function ListsLoaded({ me, profiles, lists, items }: { me: string; profiles: Profile[]; lists: List[]; items: Item[] }) {
  const navigate = useNavigate()
  const sheets = useSheets()
  const today = useToday()
  const partner = partnerOf(profiles, me)
  const pname = partnerName(profiles, me)
  const open = (l: List) => navigate(`/list/${l.id}`)
  const newList = () => sheets.open({ sheet: 'newList' })

  const { house, mine, theirs } = groupLists(lists, profiles, me)

  const row = (l: List, sub: string, icon: 'lock' | 'people') => (
    <li key={l.id}>
      <button type="button" className="list-row" onClick={() => open(l)}>
        <span className="list-chip"><Icon name={icon} size={18} /></span>
        <span className="list-row-text">
          <span className="list-row-name">{l.name}</span>
          <span className="list-row-sub">{sub}</span>
        </span>
        <Icon name="chevron" size={18} />
      </button>
    </li>
  )

  return (
    <main className="lists-screen">
      <header className="lists-head">
        <h1 className="title">Lists</h1>
        <button type="button" className="pill" onClick={newList}>
          <Icon name="plus" size={18} />
          New list
        </button>
      </header>

      {house.length > 0 && (
        <section aria-label="For the house">
          <h2 className="sec-head">For the house</h2>
          <div className="tiles">
            {house.map((l) => (
              <button key={l.id} type="button" className={`tile-big${l.id === SHOPPING_ID ? ' filled' : ''}`} onClick={() => open(l)}>
                <Icon name={l.id === SHOPPING_ID ? 'lists' : 'today'} size={24} />
                <span className="tile-name">{l.name}</span>
                <span className="tile-sub">{listCountLabel(l, items, today)}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section aria-label="Yours">
        <h2 className="sec-head">Yours</h2>
        {mine.length > 0 ? (
          <ul className="card list-card">
            {mine.map((l) => {
              const n = openCount(items, l.id)
              return l.is_shared ? row(l, `Shared · ${n} open`, 'people') : row(l, `Private · ${n} open`, 'lock')
            })}
          </ul>
        ) : (
          <ul className="card list-card">
            <li>
              <button type="button" className="list-row" onClick={newList}>
                <span className="list-chip"><Icon name="plus" size={18} /></span>
                <span className="list-row-text">
                  <span className="list-row-name">Start a new list</span>
                  <span className="list-row-sub">Nothing of your own yet</span>
                </span>
              </button>
            </li>
          </ul>
        )}
      </section>

      {partner && theirs.length > 0 && (
        <section aria-label={`${cap(pname)}'s`}>
          <h2 className="sec-head">{cap(pname)}'s</h2>
          <ul className="card list-card">
            {theirs.map((l) => row(l, `Shared by ${pname} · ${openCount(items, l.id)} open`, 'people'))}
          </ul>
        </section>
      )}

      {partner && (
        <p className="lists-foot">
          {cap(pname)}'s private lists never show here. Anything {pname} assigns you from one appears on your Today.
        </p>
      )}
    </main>
  )
}
