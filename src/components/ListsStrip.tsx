import { useNavigate } from 'react-router-dom'
import { Icon, type IconName } from './Icon'
import { useSheets } from '../app/sheets'
import { SHOPPING_ID, groupLists, listCountLabel, partnerLabel } from '../domain/selectors'
import type { Item, List, Profile } from '../domain/types'

/** Every list as a tile in a strip that scrolls sideways, at the top of Today. */
export function ListsStrip({ me, profiles, lists, items, today }: { me: string; profiles: Profile[]; lists: List[]; items: Item[]; today: string }) {
  const navigate = useNavigate()
  const sheets = useSheets()
  const { house, mine, theirs } = groupLists(lists, profiles, me)
  const owner = partnerLabel(profiles, me)

  const tile = (l: List, sub: string, icon: IconName, iconLabel?: string) => (
    <li key={l.id}>
      <button
        type="button"
        className={`strip-tile${l.id === SHOPPING_ID ? ' filled' : ''}`}
        onClick={() => navigate(`/list/${l.id}`, { state: { from: 'today' } })}
      >
        <Icon name={icon} size={22} label={iconLabel} />
        <span className="strip-name">{l.name}</span>
        <span className="strip-sub">{sub}</span>
      </button>
    </li>
  )

  return (
    <section className="strip-sec" aria-label="Lists">
      <div className="strip-head">
        <h2 className="sec-head">Lists</h2>
        <button type="button" className="strip-all" onClick={() => navigate('/lists')}>
          See all
        </button>
      </div>
      <ul className="strip">
        {house.map((l) => tile(l, listCountLabel(l, items, today), l.id === SHOPPING_ID ? 'lists' : 'today'))}
        {mine.map((l) =>
          l.is_shared ? tile(l, listCountLabel(l, items, today), 'people') : tile(l, listCountLabel(l, items, today), 'lock', 'Private'),
        )}
        {theirs.map((l) => tile(l, `${owner}'s · ${listCountLabel(l, items, today)}`, 'people'))}
        <li>
          <button type="button" className="strip-tile new" onClick={() => sheets.open({ sheet: 'newList' })}>
            <Icon name="plus" size={22} />
            <span className="strip-name">New list</span>
          </button>
        </li>
      </ul>
    </section>
  )
}
