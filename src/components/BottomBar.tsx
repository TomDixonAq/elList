import { NavLink } from 'react-router-dom'
import { useSheets } from '../app/sheets'
import { Icon } from './Icon'

/** Today, a raised +, and Lists. Shown on the two top-level screens only. */
export function BottomBar() {
  const sheets = useSheets()
  return (
    <nav className="bottombar" aria-label="Main">
      <NavLink to="/" end className="bar-link">
        <Icon name="today" />
        <span>Today</span>
      </NavLink>
      <button type="button" className="bar-add" aria-label="Add" onClick={() => sheets.open({ sheet: 'add' })}>
        <Icon name="plus" size={28} />
      </button>
      <NavLink to="/lists" className="bar-link">
        <Icon name="lists" />
        <span>Lists</span>
      </NavLink>
    </nav>
  )
}
