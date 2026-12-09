import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../data/db'
import { useMe, useProfiles, useSyncStatus } from '../data/hooks'
import { updateProfile } from '../data/listOps'
import { signOut } from '../auth/useSession'
import { Sheet } from './Sheet'
import { ConfirmSheet } from './ConfirmSheet'

/** Your display name (online only) and Sign out. Waiting changes are confirmed in a sheet, not the browser dialog. */
export function YouSheet({ onClose }: { onClose(): void }) {
  const me = useMe()
  const profiles = useProfiles()
  const status = useSyncStatus()
  const pending = useLiveQuery(() => db.outbox.count(), [], 0) ?? 0
  const offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || !status.online
  const current = profiles.find((p) => p.id === me)?.display_name ?? ''
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  const name = draft ?? current
  const trimmed = name.trim()
  const canSave = !offline && !saving && trimmed !== '' && trimmed !== current

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await updateProfile(trimmed)
      setDraft(null)
    } catch {
      setError("Couldn't save your name. Try again.")
    } finally {
      setSaving(false)
    }
  }

  const doSignOut = () => {
    void signOut({ force: true })
  }

  return (
    <>
      <Sheet label="You" onClose={onClose}>
        <h2 className="msheet-title">You</h2>
        <form
          className="msheet-field"
          onSubmit={(e) => {
            e.preventDefault()
            if (canSave) void save()
          }}
        >
          <label htmlFor="you-name">Your name</label>
          <input
            id="you-name"
            type="text"
            value={name}
            disabled={offline}
            onChange={(e) => setDraft(e.target.value)}
          />
          {offline && <p className="msheet-hint">Needs a connection</p>}
          {error && <p className="msheet-hint" role="alert">{error}</p>}
          <button type="submit" className="btn primary" disabled={!canSave}>
            Save name
          </button>
        </form>
        <div className="msheet-actions">
          <button type="button" className="btn danger" onClick={() => (pending > 0 ? setConfirming(true) : doSignOut())}>
            Sign out
          </button>
        </div>
      </Sheet>
      {confirming && (
        <ConfirmSheet
          title="Sign out?"
          body={pending === 1 ? "1 change hasn't synced yet and will be lost." : `${pending} changes haven't synced yet and will be lost.`}
          confirmLabel="Sign out anyway"
          onConfirm={doSignOut}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}
