import { useRef, useState, type FormEvent } from 'react'
import { addItem } from '../data/mutations'
import { Icon } from './Icon'
import { showToast } from './toastStore'
import { revealRow } from './revealRow'

/** Fixed at the bottom of a list: text only, Enter or send adds and keeps the keyboard open, then shows the new row. */
export function AddBar({
  listId,
  listName,
  tagFor,
}: {
  listId: string
  listName: string
  /** The tag an item with this text already has on the list, so a repeat buy lands in the same group. */
  tagFor?: (text: string) => string | null
}) {
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const label = `Add to ${listName}`

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (text.trim() === '') return
    input.current?.focus()
    try {
      const id = await addItem({ listId, text, tag: tagFor?.(text) ?? null })
      setText('')
      revealRow(id)
    } catch (err) {
      showToast({ message: err instanceof Error && err.message === 'text is too long' ? 'That is too long.' : "Couldn't add that. Try again." })
    }
  }

  return (
    <form className="addbar" onSubmit={(e) => void submit(e)}>
      <input
        ref={input}
        aria-label={label}
        placeholder={label}
        value={text}
        enterKeyHint="send"
        autoComplete="off"
        onChange={(e) => setText(e.target.value)}
      />
      <button
        type="submit"
        className="addbar-send"
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={(e) => e.preventDefault()}
        aria-label="Add"
        disabled={text.trim() === ''}
      >
        <Icon name="send" size={20} />
      </button>
    </form>
  )
}
