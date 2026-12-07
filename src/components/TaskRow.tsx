import { formatDue, isOverdue } from '../domain/dates'
import { listNameFor, whoLabel } from '../domain/selectors'
import type { Item, List, Profile } from '../domain/types'
import { completeItem, uncompleteItem } from '../data/mutations'

export interface TaskRowProps {
  item: Item
  me: string
  profiles: Profile[]
  lists: List[]
  today: string
  /** Show the who chip (Shared tab). */
  showWho?: boolean
  /** Show the list name under the text. Defaults to true; it is hidden when the list is not local. */
  showList?: boolean
  onOpen?: (item: Item) => void
}

export function TaskRow({ item, me, profiles, lists, today, showWho = false, showList = true, onOpen }: TaskRowProps) {
  const done = item.completed_at !== null
  const listName = showList ? listNameFor(item, lists) : null
  const overdue = !done && isOverdue(item.due_date, today)
  const toggle = () => {
    void (done ? uncompleteItem(item.id) : completeItem(item.id))
  }
  return (
    <li className={`row${done ? ' completed' : ''}`}>
      <button
        type="button"
        className={`box${done ? ' done' : ''}`}
        aria-label={done ? `Mark ${item.text} not done` : `Complete ${item.text}`}
        onClick={toggle}
      >
        {done ? '✓' : ''}
      </button>
      <button type="button" className="grow" onClick={() => onOpen?.(item)}>
        {item.text}
        {listName !== null && <span className="listname">{listName}</span>}
      </button>
      {showWho && <span className="who">{whoLabel(item, me, profiles)}</span>}
      {item.due_date !== null && (
        <span className={`chip${overdue ? ' overdue' : ''}`}>{formatDue(item.due_date, today)}</span>
      )}
      {item.repeat !== null && (
        <span className="by" title={`Repeats ${item.repeat}`}>
          ↻<span className="sr-only"> repeats {item.repeat}</span>
        </span>
      )}
    </li>
  )
}
