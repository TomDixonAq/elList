import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMe, useProfiles } from '../data/hooks'
import { createList } from '../data/listOps'
import { partnerOf, partnerName } from '../domain/selectors'
import { Sheet } from './Sheet'
import { Icon } from './Icon'
import { useOffline } from './useOffline'

/** Name and who can see it. On success the new list replaces this sheet in history. */
export function NewListSheet({ onClose }: { onClose(): void }) {
  const me = useMe()
  const profiles = useProfiles()
  const navigate = useNavigate()
  const offline = useOffline()
  const hasPartner = me !== null && partnerOf(profiles, me) !== null
  const partner = me === null ? 'your partner' : partnerName(profiles, me)
  const [name, setName] = useState('')
  const [shared, setShared] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)

  const trimmed = name.trim()
  const canCreate = !offline && !busy && trimmed !== ''

  const create = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const id = await createList(trimmed, shared)
      navigate(`/list/${id}`, { replace: true })
    } catch {
      inFlight.current = false
      setBusy(false)
      setError("Couldn't create the list. Try again.")
    }
  }

  const choice = (value: boolean, icon: 'people' | 'lock', title: string, body: string) => (
    <button
      type="button"
      role="radio"
      className="choice-card"
      aria-checked={shared === value}
      onClick={() => setShared(value)}
    >
      <span className="choice-icon"><Icon name={icon} size={20} /></span>
      <span className="choice-text">
        <span className="choice-title">{title}</span>
        <span className="choice-body">{body}</span>
      </span>
    </button>
  )

  return (
    <Sheet label="New list" onClose={onClose}>
      <h2 className="msheet-title">New list</h2>
      <form
        className="msheet-field"
        onSubmit={(e) => {
          e.preventDefault()
          if (canCreate) void create()
        }}
      >
        <label htmlFor="new-list-name">Name</label>
        <input id="new-list-name" type="text" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        <span className="choice-label" id="new-list-who">Who can see it?</span>
        <div className="choice-cards" role="radiogroup" aria-labelledby="new-list-who">
          {choice(
            true,
            'people',
            hasPartner ? `Shared with ${partner}` : 'Shared',
            hasPartner ? 'You can both see it and add to it.' : 'Anyone you share with can see it and add to it.',
          )}
          {choice(
            false,
            'lock',
            'Private',
            hasPartner ? `Only you see it. If you give ${partner} a job from it, ${partner} sees just that job.` : 'Only you see it.',
          )}
        </div>
        {offline && <p className="msheet-hint">Needs a connection</p>}
        {error && <p className="msheet-hint" role="alert">{error}</p>}
        <button type="submit" className="btn primary" disabled={!canCreate}>
          Create list
        </button>
      </form>
    </Sheet>
  )
}
