import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLists, useMe } from '../data/hooks'
import { deleteList, renameList, setListShared } from '../data/listOps'

const OFFLINE_MSG = "You're offline. List changes need a connection."
const GENERIC_MSG = 'Something went wrong. Please try again.'

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(navigator.onLine)
    window.addEventListener('online', on)
    window.addEventListener('offline', on)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', on)
    }
  }, [])
  return online
}

export function ListSettings() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const me = useMe()
  const lists = useLists()
  const online = useOnline()
  const list = lists.find((l) => l.id === id && l.deleted_at === null)
  const [name, setName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!list) {
    return (
      <main className="listscreen">
        <p>This list isn't available.</p>
        <Link to="/">Home</Link>
      </main>
    )
  }

  const isOwner = !list.is_household && me !== null && list.owner_id === me
  const canRename = isOwner || list.is_household
  const disabled = !online || busy
  const value = name ?? list.name

  const run = async (op: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      await op()
      return true
    } catch (e) {
      setError(e instanceof Error && e.message === 'offline' ? OFFLINE_MSG : GENERIC_MSG)
      return false
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    const trimmed = value.trim()
    if (trimmed === '') return
    if (await run(() => renameList(list.id, trimmed))) setName(null)
  }
  const remove = async () => {
    if (!window.confirm(`Delete '${list.name}' and everything on it?`)) return
    if (await run(() => deleteList(list.id))) navigate('/')
  }

  return (
    <main className="listscreen">
      <header className="listhead">
        <Link to={`/list/${list.id}`} aria-label="Back">←</Link>
        <h1>List settings</h1>
      </header>

      {!online && <p className="note" role="alert">{OFFLINE_MSG}</p>}

      {canRename && (
        <form
          className="settings-row"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <label>
            List name
            <input value={value} maxLength={80} disabled={disabled} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" disabled={disabled}>Save</button>
        </form>
      )}

      {isOwner && (
        <>
          <label className="settings-row">
            <input
              type="checkbox"
              checked={!list.is_shared}
              disabled={disabled}
              onChange={(e) => void run(() => setListShared(list.id, !e.target.checked))}
            />
            Private: only you can see this list
          </label>
          <button type="button" className="danger" disabled={disabled} onClick={() => void remove()}>
            Delete list
          </button>
        </>
      )}

      {error && <p className="note" role="alert">{error}</p>}
    </main>
  )
}
