import { useState } from 'react'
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
  const offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || !status.online
  const current = profiles.find((p) => p.id === me)?.display_name ?? ''
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Counted when Sign out is tapped (not from a live query that starts at 0).
  const [waiting, setWaiting] = useState<number | null>(null)
  const [signingOut, setSigningOut] = useState(false)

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

  const doSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    setWaiting(null)
    setError(null)
    try {
      await signOut({ force: true })
    } catch {
      setSigningOut(false)
      setError("Couldn't sign out. Try again.")
    }
  }

  const askSignOut = async () => {
    if (signingOut) return
    const n = await db.outbox.count()
    if (n > 0) setWaiting(n)
    else void doSignOut()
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
          <button type="button" className="btn danger" disabled={signingOut} onClick={() => void askSignOut()}>
            Sign out
          </button>
        </div>
      </Sheet>
      {waiting !== null && (
        <ConfirmSheet
          title="Sign out?"
          body={waiting === 1 ? "1 change hasn't synced yet and will be lost." : `${waiting} changes haven't synced yet and will be lost.`}
          confirmLabel="Sign out anyway"
          onConfirm={() => void doSignOut()}
          onCancel={() => setWaiting(null)}
        />
      )}
    </>
  )
}
