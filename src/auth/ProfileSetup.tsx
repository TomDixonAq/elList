import { useState, type FormEvent } from 'react'
import { updateProfile } from '../data/listOps'
import { WelcomeScreen } from './WelcomeScreen'

export function ProfileSetup() {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (trimmed.length < 1 || trimmed.length > 40) {
      setError('Please enter a name of up to 40 characters.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await updateProfile(trimmed)
    } catch (err) {
      setError(
        err instanceof Error && err.message === 'offline'
          ? 'You need to be online to do this.'
          : 'Something went wrong. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <WelcomeScreen tagline="Nearly there.">
      <form onSubmit={submit}>
        <label>
          What should we call you?
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          Continue
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </WelcomeScreen>
  )
}
