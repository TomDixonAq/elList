import { useRef, useState, type FormEvent } from 'react'
import { useStore } from '../data/hooks'
import { addItem } from '../data/mutations'
import { formatDue, nextSaturday, parseDate, toDateString, todayLocal } from '../domain/dates'
import { partnerOf } from '../domain/selectors'
import type { Repeat, RepeatAssign } from '../domain/types'
import { ChipGroup, Segmented } from './Choice'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { showToast } from './toastStore'

const TODO = '00000000-0000-4000-8000-000000000002'

type Who = 'anyone' | 'me' | 'partner'
type When = 'today' | 'tomorrow' | 'saturday' | 'pick'
type RepeatChoice = 'never' | Repeat

const REPEATS: { value: RepeatChoice; label: string }[] = [
  { value: 'never', label: 'Never' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'fortnightly', label: 'Fortnightly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
]

function plusDays(date: string, n: number): string {
  const d = parseDate(date)
  d.setUTCDate(d.getUTCDate() + n)
  return toDateString(d)
}

/** The centre +: type, press Add or Enter, keep typing. The sheet stays open between adds. */
export function AddSheet({ onClose }: { onClose(): void }) {
  const store = useStore()
  const [text, setText] = useState('')
  const [listId, setListId] = useState(TODO)
  const [who, setWho] = useState<Who>('anyone')
  const [when, setWhen] = useState<When | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [repeat, setRepeat] = useState<RepeatChoice>('never')
  const [repeatOpen, setRepeatOpen] = useState(false)
  const [repeatAssign, setRepeatAssign] = useState<RepeatAssign>('same')
  const field = useRef<HTMLInputElement>(null)
  const dateInput = useRef<HTMLInputElement>(null)

  if (!store || store.me === null) return null
  const { me, profiles, lists } = store

  const live = lists.filter((l) => l.deleted_at === null)
  const household = live.filter((l) => l.is_household)
  const mine = live.filter((l) => !l.is_household && l.owner_id === me)
  const theirs = live.filter((l) => !l.is_household && l.owner_id !== me && l.is_shared)
  const ordered = [...household, ...mine, ...theirs]
  const list = ordered.find((l) => l.id === listId) ?? ordered[0]

  const partner = partnerOf(profiles, me)
  const partnerLabel = partner?.display_name || 'Your partner'
  const assigneeId = who === 'me' ? me : who === 'partner' && partner ? partner.id : null

  const today = todayLocal()
  const sat = nextSaturday(today)
  const dueDate =
    when === 'today' ? today
    : when === 'tomorrow' ? plusDays(today, 1)
    : when === 'saturday' ? sat.date
    : when === 'pick' ? picked
    : null

  const trimmed = text.trim()
  const canAdd = trimmed !== '' && list !== undefined

  const chooseWhen = (v: When | null) => {
    if (v === 'pick') {
      const input = dateInput.current
      if (!input) return
      try {
        if (typeof input.showPicker === 'function') input.showPicker()
        else input.focus()
      } catch {
        input.focus()
      }
      return
    }
    setWhen(v)
    // A repeat needs a date, so clearing the date clears the repeat.
    if (v === null) setRepeat('never')
  }

  const chooseRepeat = (v: RepeatChoice) => {
    setRepeat(v)
    if (v !== 'never' && dueDate === null) setWhen('today')
  }

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (!canAdd) return
    const input = {
      listId: list.id,
      text: trimmed,
      assigneeId,
      dueDate,
      repeat: repeat === 'never' ? null : repeat,
      repeatAssign: repeat !== 'never' && assigneeId !== null ? repeatAssign : ('same' as RepeatAssign),
    }
    const listName = list.name
    const previous = { text, who, when, picked, repeat, repeatAssign }
    setText('')
    setWho('anyone')
    setWhen(null)
    setPicked(null)
    setRepeat('never')
    setRepeatOpen(false)
    setRepeatAssign('same')
    field.current?.focus()
    addItem(input).then(
      () => showToast({ message: `Added to ${listName}` }),
      () => {
        setText((t) => (t === '' ? previous.text : t))
        setWho(previous.who)
        setWhen(previous.when)
        setPicked(previous.picked)
        setRepeat(previous.repeat)
        setRepeatAssign(previous.repeatAssign)
        showToast({ message: "Couldn't add that. Try again." })
      },
    )
  }

  const whenOptions: { value: When; label: string }[] = [
    { value: 'today', label: 'Today' },
    { value: 'tomorrow', label: 'Tomorrow' },
    { value: 'saturday', label: sat.label },
    { value: 'pick', label: when === 'pick' && picked ? formatDue(picked, today) : 'Pick' },
  ]
  const whoOptions: { value: Who; label: string }[] = [
    { value: 'anyone', label: 'Anyone' },
    { value: 'me', label: 'Me' },
    ...(partner ? [{ value: 'partner' as const, label: partnerLabel }] : []),
  ]
  const personName = who === 'me' ? 'You' : partnerLabel
  const showNextTime = repeat !== 'never' && assigneeId !== null

  return (
    <Sheet label="Add" onClose={onClose}>
      <form className="addsheet" onSubmit={submit}>
        <input
          ref={field}
          className="addsheet-text"
          type="text"
          autoFocus
          aria-label="What needs doing?"
          placeholder="What needs doing?"
          enterKeyHint="done"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />

        <span className="choice-label">List</span>
        <div className="chips-scroll">
          <ChipGroup
            label="List"
            value={list?.id ?? null}
            onChange={(v) => v && setListId(v)}
            options={ordered.map((l) => ({
              value: l.id,
              label: (
                <>
                  {!l.is_household && !l.is_shared && <Icon name="lock" size={14} />}
                  {l.name}
                </>
              ),
            }))}
          />
        </div>

        <span className="choice-label">When</span>
        <ChipGroup label="When" clearable value={when} onChange={chooseWhen} options={whenOptions} />
        <input
          ref={dateInput}
          className="sr-only"
          type="date"
          tabIndex={-1}
          aria-label="Pick a date"
          value={picked ?? ''}
          onChange={(e) => {
            if (e.target.value === '') return
            setPicked(e.target.value)
            setWhen('pick')
          }}
        />

        <span className="choice-label">Who</span>
        <ChipGroup label="Who" value={who} onChange={(v) => v && setWho(v)} options={whoOptions} />

        <button type="button" className="addsheet-repeat" aria-expanded={repeatOpen} onClick={() => setRepeatOpen((o) => !o)}>
          <Icon name="repeat" size={18} />
          <span className="addsheet-repeat-label">Repeat</span>
          <span className="addsheet-repeat-value">{REPEATS.find((r) => r.value === repeat)!.label}</span>
          <Icon name="chevron" size={16} />
        </button>
        {repeatOpen && (
          <ChipGroup label="Repeat" value={repeat} onChange={(v) => v && chooseRepeat(v)} options={REPEATS} />
        )}
        {showNextTime && (
          <>
            <span className="choice-label">Next time</span>
            <Segmented<RepeatAssign>
              label="Next time"
              value={repeatAssign}
              onChange={setRepeatAssign}
              options={[
                { value: 'same', label: `${personName} again` },
                { value: 'anyone', label: 'Anyone' },
              ]}
            />
          </>
        )}

        <button type="submit" className="btn primary addsheet-add" disabled={!canAdd}>
          {list ? `Add to ${list.name}` : 'Add'}
        </button>
      </form>
    </Sheet>
  )
}
