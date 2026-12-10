import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useStore } from '../data/hooks'
import { completeItem, deleteItem, patchItem, uncompleteItem, type ItemPatch } from '../data/mutations'
import { addDays, formatDue, nextSaturday, todayLocal } from '../domain/dates'
import { canEditFully, listNameFor, partnerLabel as labelForPartner, partnerName, partnerOf } from '../domain/selectors'
import type { Item, Repeat, RepeatAssign } from '../domain/types'
import { TAG_MAX, canonicalTag, listTags } from '../domain/tags'
import { ChipGroup, Segmented } from './Choice'
import { ConfirmSheet } from './ConfirmSheet'
import { Icon } from './Icon'
import { openDatePicker } from './openDatePicker'
import { Sheet } from './Sheet'
import { showToast } from './toastStore'

type Who = 'anyone' | 'me' | 'partner'
type When = 'today' | 'tomorrow' | 'saturday' | 'pick'
type RepeatChoice = 'never' | 'daily' | 'weekly' | 'more'

const REPEAT_LABELS: Record<Repeat, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  fortnightly: 'Fortnightly',
  monthly: 'Monthly',
  yearly: 'Yearly',
}
const MORE_REPEATS: Repeat[] = ['fortnightly', 'monthly', 'yearly']
// The "+ New" chip in the Tag row. Starts with a NUL character, which no typed tag contains.
const NEW_TAG = '\u0000new'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="isheet-row">
      <span className="isheet-label">{label}</span>
      <div className="isheet-body">{children}</div>
    </div>
  )
}

type Store = NonNullable<ReturnType<typeof useStore>>

type Fields = { text: string; note: string }

/** What a field edit needs saved, compared with what is already saved. Empty text saves nothing. */
function pendingText(value: string, saved: Fields): ItemPatch {
  const t = value.trim()
  return t !== '' && t !== saved.text ? { text: t } : {}
}
function pendingNote(value: string, saved: Fields): ItemPatch {
  const n = value.trim()
  return n !== saved.note ? { note: n === '' ? null : n } : {}
}

/** Tap an item to see and change it. Changes save as they are made. */
export function ItemSheet({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const store = useStore()
  const item = store?.items.find((i) => i.id === itemId && i.deleted_at === null)
  if (!store || store.me === null || !item) return null
  return (
    <ItemSheetBody
      item={item}
      me={store.me}
      profiles={store.profiles}
      lists={store.lists}
      tags={listTags(store.items, item.list_id)}
      onClose={onClose}
    />
  )
}

function ItemSheetBody({
  item,
  me,
  profiles,
  lists,
  tags,
  onClose,
}: {
  item: Item
  me: string
  profiles: Store['profiles']
  lists: Store['lists']
  /** The tags already used on this item's list. */
  tags: string[]
  onClose: () => void
}) {
  const location = useLocation()
  const [text, setText] = useState(item.text)
  const [note, setNote] = useState(item.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  // The "+ New" tag box: null while closed.
  const [newTag, setNewTag] = useState<string | null>(null)
  const tagBoxDone = useRef(false)
  const dateInput = useRef<HTMLInputElement>(null)

  // What the fields last saved (or loaded) as, so a close right after a blur doesn't save twice.
  const saved = useRef<Fields>({ text: item.text, note: item.note ?? '' })
  // A change from sync (the partner edited it) replaces what is in the fields.
  useEffect(() => {
    setText(item.text)
    saved.current.text = item.text
  }, [item.text])
  useEffect(() => {
    setNote(item.note ?? '')
    saved.current.note = item.note ?? ''
  }, [item.note])

  // Changes save as they are made, even when the sheet closes without a blur
  // (back gesture, Escape, the grabber): save whatever is still pending.
  const fields = useRef<Fields>({ text, note })
  fields.current = { text, note }
  useEffect(() => {
    const id = item.id
    return () => {
      const patch = { ...pendingText(fields.current.text, saved.current), ...pendingNote(fields.current.note, saved.current) }
      if (Object.keys(patch).length > 0) patchItem(id, patch).catch(() => {})
    }
  }, [item.id])

  const full = canEditFully(item, lists)
  const listName = listNameFor(item, lists)
  const partner = partnerOf(profiles, me)
  // Buttons and values start with the name; mid-sentence it stays lower case.
  const partnerLabel = labelForPartner(profiles, me)
  const done = item.completed_at !== null
  const today = todayLocal()
  const sat = nextSaturday(today)

  const fail = () => setError("Couldn't save that change.")
  const save = async (patch: ItemPatch) => {
    try {
      await patchItem(item.id, patch)
      setError(null)
    } catch {
      fail()
    }
  }
  const saveText = () => {
    if (text.trim() === '') return setText(item.text)
    const patch = pendingText(text, saved.current)
    if (patch.text === undefined) return
    saved.current.text = patch.text
    void save(patch)
  }
  const saveNote = () => {
    const patch = pendingNote(note, saved.current)
    if (patch.note === undefined) return
    saved.current.note = patch.note ?? ''
    void save(patch)
  }

  const tick = async () => {
    try {
      if (done) {
        await uncompleteItem(item.id)
        setError(null)
        return
      }
      await completeItem(item.id)
    } catch {
      fail()
      return
    }
    showToast({
      message: `Done: ${item.text}`,
      action: {
        label: 'Undo',
        run: () => void uncompleteItem(item.id).catch(() => showToast({ message: "Couldn't undo that." })),
      },
    })
    onClose()
  }

  const remove = async () => {
    try {
      await deleteItem(item.id)
    } catch {
      setConfirming(false)
      setError("Couldn't delete that.")
      return
    }
    onClose()
  }

  const who: Who | null =
    item.assignee_id === null
      ? 'anyone'
      : item.assignee_id === me
        ? 'me'
        : partner && item.assignee_id === partner.id
          ? 'partner'
          : null
  const chooseWho = (v: Who | null) => {
    if (v === null) return
    void save({
      assignee_id: v === 'anyone' ? null : v === 'me' ? me : partner ? partner.id : null,
    })
  }
  const whoText = who === 'anyone' ? 'Anyone' : item.assignee_id === me ? 'You' : partnerLabel

  const chooseWhen = (v: When | null) => {
    if (v === 'pick') return openDatePicker(dateInput.current)
    if (v === null) return
    void save({
      due_date: v === 'today' ? today : v === 'tomorrow' ? addDays(today, 1) : sat.date,
    })
  }
  // A repeat needs a date, so clearing the date clears the repeat.
  const clearDate = () => void save({ due_date: null, repeat: null })

  // Tag: the list's tags as chips (tap the chosen one to clear it), or "+ New" to type one.
  const tag = item.tag ?? null
  const chooseTag = (v: string | null) => {
    if (v === NEW_TAG) {
      tagBoxDone.current = false
      return setNewTag('')
    }
    void save({ tag: v })
  }
  // Enter or Escape closes the box, and closing it blurs it: act only once.
  const closeTagBox = (commit: boolean) => {
    if (tagBoxDone.current) return
    tagBoxDone.current = true
    const t = commit ? canonicalTag(newTag ?? '', tags) : null
    setNewTag(null)
    if (t !== null && t !== tag) void save({ tag: t })
  }

  const repeatValue: RepeatChoice =
    item.repeat === null ? 'never' : item.repeat === 'daily' || item.repeat === 'weekly' ? item.repeat : 'more'
  const moreShown = moreOpen || repeatValue === 'more'
  const setRepeat = (r: Repeat | null) =>
    void save(r !== null && item.due_date === null ? { repeat: r, due_date: today } : { repeat: r })
  const chooseRepeat = (v: RepeatChoice | null) => {
    if (v === 'more') return setMoreOpen(true)
    if (v === 'never') setRepeat(null)
    else if (v !== null) setRepeat(v)
  }

  const showNextTime = item.repeat !== null && item.assignee_id !== null
  const nextTimeName = item.assignee_id === me ? 'You' : partnerLabel
  const addedBy = item.created_by === me ? 'you' : partnerName(profiles, me)

  return (
    <>
      <Sheet label="Item details" onClose={onClose}>
        <div className="isheet">
          <div className="isheet-head">
            <button
              type="button"
              className={`isheet-tick${done ? ' filled' : ''}`}
              aria-label={done ? `Mark ${item.text} not done` : `Complete ${item.text}`}
              onClick={() => void tick()}
            >
              <span className="trow-circle" aria-hidden="true">
                {done && (
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </span>
            </button>
            {full ? (
              <input
                className="isheet-text"
                aria-label="Item"
                maxLength={500}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={saveText}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.currentTarget.blur()
                  }
                }}
              />
            ) : (
              <h2 className="isheet-text">{item.text}</h2>
            )}
          </div>
          <p className="isheet-sub">
            {listName !== null ? (
              <>
                In{' '}
                {/* Already on this list: a link would only add a second copy of it to history. */}
                {location.pathname === `/list/${item.list_id}` ? (
                  listName
                ) : (
                  <Link
                    to={`/list/${item.list_id}`}
                    replace
                    state={location.pathname === '/' ? { from: 'today' } : undefined}
                  >
                    {listName}
                  </Link>
                )}{' '}
                · added by {addedBy}
              </>
            ) : (
              `From ${partnerName(profiles, me)}`
            )}
          </p>

          <div className="isheet-rows">
            <Row label="Who">
              {full ? (
                <ChipGroup
                  label="Who"
                  value={who}
                  onChange={chooseWho}
                  options={[
                    { value: 'anyone', label: 'Anyone' },
                    { value: 'me', label: 'Me' },
                    ...(partner ? [{ value: 'partner' as const, label: partnerLabel }] : []),
                  ]}
                />
              ) : (
                <span className="isheet-value">{whoText}</span>
              )}
            </Row>

            <Row label="When">
              {!full ? (
                <span className="isheet-value">
                  {item.due_date === null ? 'No date' : formatDue(item.due_date, today)}
                </span>
              ) : item.due_date !== null ? (
                <>
                  <button type="button" className="isheet-pill" onClick={() => openDatePicker(dateInput.current)}>
                    <Icon name="calendar" size={16} />
                    {formatDue(item.due_date, today)}
                  </button>
                  <button type="button" className="isheet-clear" aria-label="Clear date" onClick={clearDate}>
                    <Icon name="close" size={18} />
                  </button>
                </>
              ) : (
                <ChipGroup
                  label="When"
                  value={null}
                  onChange={chooseWhen}
                  options={[
                    { value: 'today', label: 'Today' },
                    { value: 'tomorrow', label: 'Tomorrow' },
                    { value: 'saturday', label: sat.label },
                    { value: 'pick', label: 'Pick' },
                  ]}
                />
              )}
              {full && (
                <input
                  ref={dateInput}
                  className="sr-only"
                  type="date"
                  tabIndex={-1}
                  aria-label="Pick a date"
                  value={item.due_date ?? ''}
                  onChange={(e) => {
                    if (e.target.value !== '') void save({ due_date: e.target.value })
                  }}
                />
              )}
            </Row>

            <Row label="Repeat">
              {full ? (
                <div className="isheet-repeat">
                  <ChipGroup
                    label="Repeat"
                    value={repeatValue}
                    onChange={chooseRepeat}
                    options={[
                      { value: 'never', label: 'Never' },
                      { value: 'daily', label: 'Daily' },
                      { value: 'weekly', label: 'Weekly' },
                      { value: 'more', label: 'More…' },
                    ]}
                  />
                  {moreShown && (
                    <ChipGroup
                      label="More repeats"
                      value={item.repeat}
                      onChange={(v) => v && setRepeat(v)}
                      options={MORE_REPEATS.map((r) => ({
                        value: r,
                        label: REPEAT_LABELS[r],
                      }))}
                    />
                  )}
                </div>
              ) : (
                <span className="isheet-value">{item.repeat === null ? 'Never' : REPEAT_LABELS[item.repeat]}</span>
              )}
            </Row>

            <Row label="Tag">
              {!full ? (
                <span className="isheet-value">{tag ?? 'None'}</span>
              ) : newTag !== null ? (
                <input
                  className="isheet-tag-input"
                  aria-label="New tag"
                  placeholder="e.g. Bakery, Living room"
                  value={newTag}
                  maxLength={TAG_MAX}
                  enterKeyHint="done"
                  autoFocus
                  onChange={(e) => setNewTag(e.target.value)}
                  onBlur={() => closeTagBox(true)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      closeTagBox(true)
                    } else if (e.key === 'Escape') {
                      // Close the box, not the whole sheet.
                      e.preventDefault()
                      e.nativeEvent.stopPropagation()
                      closeTagBox(false)
                    }
                  }}
                />
              ) : (
                <ChipGroup
                  label="Tag"
                  value={tag === null ? null : (tags.find((t) => t.toLocaleLowerCase() === tag.toLocaleLowerCase()) ?? tag)}
                  onChange={chooseTag}
                  clearable
                  options={[...tags.map((t) => ({ value: t, label: t })), { value: NEW_TAG, label: '+ New' }]}
                />
              )}
            </Row>

            {showNextTime && (
              <Row label="Next time">
                {full ? (
                  <Segmented<RepeatAssign>
                    label="Next time"
                    value={item.repeat_assign}
                    onChange={(v) => void save({ repeat_assign: v })}
                    options={[
                      { value: 'same', label: `${nextTimeName} again` },
                      { value: 'anyone', label: 'Anyone' },
                    ]}
                  />
                ) : (
                  <span className="isheet-value">
                    {item.repeat_assign === 'same' ? `${nextTimeName} again` : 'Anyone'}
                  </span>
                )}
              </Row>
            )}
          </div>

          <label className="isheet-note">
            <span className="choice-label">Note</span>
            <textarea
              aria-label="Note"
              placeholder="Add a note"
              maxLength={1000}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={saveNote}
            />
          </label>

          {error && (
            <p className="isheet-error" role="alert">
              {error}
            </p>
          )}

          <div className="isheet-actions">
            {full && (
              <button type="button" className="isheet-delete" onClick={() => setConfirming(true)}>
                <Icon name="bin" size={18} />
                Delete
              </button>
            )}
            <button type="button" className="btn primary isheet-done" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </Sheet>

      {confirming && (
        <ConfirmSheet
          title={`Delete '${item.text}'?`}
          body={`It will be removed from ${listName}.`}
          confirmLabel="Delete"
          onConfirm={() => void remove()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}
