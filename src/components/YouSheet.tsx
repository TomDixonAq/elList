import { useRef, useState } from 'react'
import { db } from '../data/db'
import { useMe, useProfiles } from '../data/hooks'
import { updateProfile } from '../data/listOps'
import { signOut } from '../auth/useSession'
import { Sheet } from './Sheet'
import { ConfirmSheet } from './ConfirmSheet'
import { useOffline } from './useOffline'
import { Segmented } from './Choice'
import { readTheme, setTheme, type ThemeChoice } from '../theme/themeChoice'

/** Your display name (online only), light or dark (this phone only), and Sign out. Waiting changes are confirmed in a sheet, not the browser dialog. */
export function YouSheet({ onClose }: { onClose(): void }) {
  const me = useMe()
  const profiles = useProfiles()
  const offline = useOffline()
  const current = profiles.find((p) => p.id === me)?.display_name ?? ''
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Counted when Sign out is tapped (not from a live query that starts at 0).
  const [waiting, setWaiting] = useState<number | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const [theme, setThemeState] = useState<ThemeChoice>(readTheme)

  const chooseTheme = (t: ThemeChoice) => {
    setThemeState(t)
    setTheme(t)
  }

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

  // Set synchronously, before any await, so two quick taps can't both get through
  // (state would still hold the old value until the next render).
  const busy = useRef(false)

  const failed = () => {
    busy.current = false
    setSigningOut(false)
    setError("Couldn't sign out. Try again.")
  }

  const doSignOut = async () => {
    if (busy.current) return
    busy.current = true
    setSigningOut(true)
    setWaiting(null)
    setError(null)
    try {
      await signOut({ force: true })
    } catch {
      failed()
    }
  }

  const askSignOut = async () => {
    if (busy.current) return
    busy.current = true
    setError(null)
    let n: number
    try {
      n = await db.outbox.count()
    } catch {
      failed()
      return
    }
    busy.current = false
    if (n > 0) setWaiting(n)
    else await doSignOut()
  }

  const cancelConfirm = () => setWaiting(null)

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
        <div className="msheet-field">
          <span className="msheet-label">Colours</span>
          <Segmented
            label="Colours"
            options={[
              { value: 'system', label: 'Match phone' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
            value={theme}
            onChange={chooseTheme}
          />
        </div>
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
          onCancel={cancelConfirm}
        />
      )}
    </>
  )
}
