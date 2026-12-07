import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useItems, useLists, useMe, useProfiles } from '../data/hooks'
import { deleteItem, patchItem, type ItemPatch } from '../data/mutations'
import { canEditFully, listNameFor } from '../domain/selectors'
import type { Repeat, RepeatAssign } from '../domain/types'

const REPEATS: { value: Repeat | ''; label: string }[] = [
  { value: '', label: 'None' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'fortnightly', label: 'Fortnightly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
]

export function ItemSheet({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const me = useMe()
  const profiles = useProfiles()
  const lists = useLists()
  const items = useItems()
  const item = items.find((i) => i.id === itemId && i.deleted_at === null)
  const [text, setText] = useState(item?.text ?? '')
  const [note, setNote] = useState(item?.note ?? '')
  const [error, setError] = useState<string | null>(null)

  const savedText = item?.text
  const savedNote = item?.note
  useEffect(() => {
    if (savedText !== undefined) setText(savedText)
  }, [savedText])
  useEffect(() => {
    if (savedNote !== undefined) setNote(savedNote ?? '')
  }, [savedNote])

  if (!item) return null

  const full = canEditFully(item, lists)
  const listName = listNameFor(item, lists)
  const other = profiles.find((p) => p.id !== me)

  const save = async (patch: ItemPatch) => {
    try {
      await patchItem(item.id, patch)
      setError(null)
    } catch {
      setError("Couldn't save that change.")
    }
  }
  const saveText = () => {
    if (text.trim() === '') {
      setText(item.text)
      return
    }
    if (text.trim() !== item.text) void save({ text })
  }
  const saveNote = () => {
    if (note.trim() !== (item.note ?? '')) void save({ note })
  }
  const remove = async () => {
    if (!window.confirm('Delete this item?')) return
    try {
      await deleteItem(item.id)
      onClose()
    } catch {
      setError("Couldn't delete that.")
    }
  }

  return (
    <div className="sheet-backdrop" data-testid="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Item details"
        onClick={(e) => e.stopPropagation()}
      >
        <label>
          Text
          <input
            value={text}
            disabled={!full}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            onBlur={saveText}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                saveText()
              }
            }}
          />
        </label>

        <label>
          Assignee
          <select
            value={item.assignee_id ?? ''}
            disabled={!full}
            onChange={(e) => void save({ assignee_id: e.target.value === '' ? null : e.target.value })}
          >
            <option value="">Nobody</option>
            {me && <option value={me}>You</option>}
            {other && <option value={other.id}>{other.display_name || 'Someone'}</option>}
          </select>
        </label>

        <div className="field">
          <label>
            Due date
            <input
              type="date"
              value={item.due_date ?? ''}
              disabled={!full}
              onChange={(e) => {
                const v = e.target.value
                void save(v === '' ? { due_date: null, repeat: null } : { due_date: v })
              }}
            />
          </label>
          {item.due_date !== null && full && (
            <button type="button" onClick={() => void save({ due_date: null, repeat: null })}>
              Clear
            </button>
          )}
        </div>

        <label>
          Repeat
          <select
            value={item.repeat ?? ''}
            disabled={!full || item.due_date === null}
            onChange={(e) => void save({ repeat: e.target.value === '' ? null : (e.target.value as Repeat) })}
          >
            {REPEATS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>

        {item.repeat !== null && item.assignee_id !== null && (
          <label>
            Who gets it next time
            <select
              value={item.repeat_assign}
              disabled={!full}
              onChange={(e) => void save({ repeat_assign: e.target.value as RepeatAssign })}
            >
              <option value="same">Same person</option>
              <option value="anyone">Back to anyone</option>
            </select>
          </label>
        )}

        <label>
          Note
          <textarea
            value={note}
            maxLength={1000}
            rows={3}
            onChange={(e) => setNote(e.target.value)}
            onBlur={saveNote}
          />
        </label>

        {error && <p className="note" role="alert">{error}</p>}

        <div className="sheet-actions">
          {listName !== null && <Link to={`/list/${item.list_id}`}>Open list</Link>}
          {full && (
            <button type="button" className="danger" onClick={() => void remove()}>
              Delete
            </button>
          )}
          <button type="button" className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
