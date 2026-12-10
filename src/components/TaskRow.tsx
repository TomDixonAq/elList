import { useRef, useState } from 'react'
import { formatDue, isOverdue, overdueLabel } from '../domain/dates'
import { listNameFor, partnerInitial, partnerName, whoLabel } from '../domain/selectors'
import type { Item, List, Profile } from '../domain/types'
import { completeItem, uncompleteItem } from '../data/mutations'
import { Icon } from './Icon'
import { showToast } from './toastStore'

export interface TaskRowProps {
  item: Item
  me: string
  profiles: Profile[]
  lists: List[]
  today: string
  /** me: your own tasks; everyone: both people's, with who and day; list: inside one list. */
  variant: 'me' | 'everyone' | 'list'
  /** In the me variant, show a date pill. */
  showDate?: boolean
  onOpen(item: Item): void
}

const TICK_MS = 250

const undo = (id: string) => uncompleteItem(id).catch(() => showToast({ message: "Couldn't undo that." }))

function initialOf(item: Item, me: string, profiles: Profile[]): string {
  if (item.assignee_id === null) return ''
  const name = profiles.find((p) => p.id === item.assignee_id)?.display_name?.trim()
  if (name) return name.charAt(0).toUpperCase()
  return item.assignee_id === me ? 'Y' : partnerInitial(profiles, me)
}

export function TaskRow({ item, me, profiles, lists, today, variant, showDate = false, onOpen }: TaskRowProps) {
  const [ticking, setTicking] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const done = item.completed_at !== null
  const overdue = !done && isOverdue(item.due_date, today)
  const dayText = item.due_date === null ? null : overdue ? overdueLabel(item.due_date, today) : formatDue(item.due_date, today)

  const listName = variant === 'list' ? null : listNameFor(item, lists)
  const origin = variant === 'list' ? null : (listName ?? `From ${partnerName(profiles, me)}`)
  const who = whoLabel(item, me, profiles)

  const complete = () => {
    setTicking(true)
    timer.current = setTimeout(async () => {
      timer.current = null
      try {
        await completeItem(item.id)
      } catch {
        setTicking(false)
        return
      }
      showToast({
        message: `Done: ${item.text}`,
        action: { label: 'Undo', run: () => void undo(item.id) },
      })
    }, TICK_MS)
  }
  const onTick = () => {
    if (ticking) {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      setTicking(false)
    } else if (done) {
      uncompleteItem(item.id).catch(() => showToast({ message: "Couldn't untick that." }))
    } else {
      complete()
    }
  }

  const filled = done || ticking
  const initial = initialOf(item, me, profiles)
  const showCircle = variant === 'everyone' || (variant === 'list' && item.assignee_id !== null)
  const hasSub = origin !== null || variant === 'everyone' || item.repeat !== null || (variant === 'list' && dayText !== null)

  return (
    <li data-item-id={item.id} className={`trow${ticking ? ' ticking' : ''}${done ? ' completed' : ''}`}>
      <button
        type="button"
        className={`trow-tick${filled ? ' filled' : ''}`}
        aria-label={filled ? `Mark ${item.text} not done` : `Complete ${item.text}`}
        style={{ width: 44, height: 44 }}
        onClick={onTick}
      >
        <span className="trow-circle" aria-hidden="true">
          {filled && (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          )}
        </span>
      </button>
      <button type="button" className="trow-body" onClick={() => onOpen(item)}>
        <span className="trow-text">{item.text}</span>
        {hasSub && (
          <span className="trow-sub">
            {origin !== null && <span>{origin}</span>}
            {variant === 'everyone' && <> <span>· {who}</span></>}
            {variant !== 'me' && dayText !== null && <> <span className={overdue ? 'late' : undefined}>{variant === 'everyone' ? '· ' : ''}{dayText}</span></>}
            {item.repeat !== null && <> <Icon name="repeat" size={14} label={`Repeats ${item.repeat}`} /></>}
          </span>
        )}
      </button>
      {variant === 'me' && showDate && dayText !== null && (
        <span className={`trow-pill${overdue ? ' late' : ''}`}>{dayText}</span>
      )}
      {showCircle && (
        <span
          role="img"
          aria-label={who}
          className={`trow-who${item.assignee_id === null ? ' anyone' : item.assignee_id === me ? ' me' : ' partner'}`}
        >
          {initial}
        </span>
      )}
    </li>
  )
}
