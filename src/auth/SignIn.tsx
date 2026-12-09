import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { WelcomeScreen } from './WelcomeScreen'

const NOT_SET_UP = "That email isn't set up for this app."
const WRONG_CODE = "That code didn't work. Check it and try again."
const GENERIC = 'Something went wrong. Please try again.'
const RATE_LIMITED = 'Too many attempts. Please wait a few minutes and try again.'

type AuthErrorLike = { message?: string; status?: number }

function isRateLimited(error: AuthErrorLike): boolean {
  return error.status === 429 || /rate limit/i.test(error.message ?? '')
}

function messageFor(error: AuthErrorLike): string {
  if (isRateLimited(error)) return RATE_LIMITED
  if (/signups? not allowed/i.test(error.message ?? '') || error.status === 422 || error.status === 400) {
    return NOT_SET_UP
  }
  return GENERIC
}

export function SignIn() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function sendCode(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname },
      })
      if (error) setError(messageFor(error))
      else setSent(true)
    } catch {
      setError(GENERIC)
    } finally {
      setBusy(false)
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' })
      if (error) setError(isRateLimited(error) ? RATE_LIMITED : WRONG_CODE)
    } catch {
      setError(GENERIC)
    } finally {
      setBusy(false)
    }
  }

  return (
    <WelcomeScreen tagline="Shared lists for the two of you.">
      {sent ? (
        <form onSubmit={verify}>
          <p>Check your email. Tap the link, or type the 6-digit code here</p>
          <label>
            6-digit code
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <button type="submit" className="primary" disabled={busy || code.trim().length === 0}>
            Sign in
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              setSent(false)
              setCode('')
              setError(null)
            }}
          >
            Use a different email
          </button>
        </form>
      ) : (
        <form onSubmit={sendCode}>
          <label>
            Email
            <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button type="submit" className="primary" disabled={busy}>
            Send code
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </WelcomeScreen>
  )
}
