import { useState, type FormEvent } from 'react'
import { addItem } from '../data/mutations'

export function QuickAdd({ listId, autoFocus = false }: { listId: string; autoFocus?: boolean }) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (text.trim() === '') return
    try {
      await addItem({ listId, text })
      setText('')
      setError(null)
    } catch (err) {
      setError(err instanceof Error && err.message === 'text is too long' ? 'That is too long.' : "Couldn't add that. Try again.")
    }
  }

  return (
    <form className="quickadd" onSubmit={(e) => void submit(e)}>
      <input
        aria-label="Add an item"
        placeholder="Add an item"
        value={text}
        autoFocus={autoFocus}
        enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
      />
      {error && <p className="note" role="alert">{error}</p>}
    </form>
  )
}
