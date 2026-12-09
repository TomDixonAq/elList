import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthRetryableFetchError } from '@supabase/supabase-js'
import type { SyncEngine } from '../../src/data/sync'

const auth = vi.hoisted(() => ({
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signOut: vi.fn(),
}))
vi.mock('../../src/lib/supabase', () => ({ supabase: { auth } }))

import { App } from '../../src/app/App'
import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { signOut } from '../../src/auth/useSession'

const stopFn = vi.fn()
const engine = {
  syncNow: vi.fn(),
  idle: vi.fn(),
  start: vi.fn(),
  status: { online: true, pending: 0, syncing: false },
  subscribe: vi.fn(),
}

async function fillAllTables() {
  await db.profiles.put({ id: 'old', display_name: 'Old' })
  await db.lists.put({
    id: 'l1', name: 'L', owner_id: null, is_household: false, is_shared: true, updated_at: 't', deleted_at: null,
  })
  await db.meta.put({ key: 'lastPulledAt', value: 'x' })
  await db.notices.add({ message: 'n', at: 't' })
  await db.outbox.add({ mutationId: 'm', rpc: 'add_item', args: {}, itemIds: [], attempts: 0 })
}

async function totalRows() {
  const counts = await Promise.all(db.tables.map((t) => t.count()))
  return counts.reduce((a, b) => a + b, 0)
}

beforeEach(async () => {
  vi.clearAllMocks()
  window.location.hash = ''
  await Promise.all(db.tables.map((t) => t.clear()))
  auth.getSession.mockResolvedValue({ data: { session: null } })
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })
  auth.signInWithOtp.mockResolvedValue({ error: null })
  auth.verifyOtp.mockResolvedValue({ error: null })
  auth.signOut.mockResolvedValue({ error: null })
  engine.syncNow.mockResolvedValue(undefined)
  engine.idle.mockResolvedValue(undefined)
  engine.start.mockReturnValue(stopFn)
  engine.subscribe.mockReturnValue(() => {})
  setEngineForTests(engine as unknown as SyncEngine)
})

afterEach(() => {
  vi.restoreAllMocks()
})

function setOnLine(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)
}

/** The callback App registered with onAuthStateChange. */
function authCallback(): (event: string, session: unknown) => unknown {
  return auth.onAuthStateChange.mock.calls[0][0]
}

async function sendCode(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Email'), 'a@example.com')
  await user.click(screen.getByRole('button', { name: 'Send code' }))
}

describe('sign-in', () => {
  it('sends a code without creating users', async () => {
    const user = userEvent.setup()
    render(<App />)
    await sendCode(user)
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'a@example.com',
      options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname },
    })
    expect(await screen.findByText('Check your email. Tap the link, or type the 6-digit code here')).toBeInTheDocument()
  })

  it('verifies the 6-digit code', async () => {
    const user = userEvent.setup()
    render(<App />)
    await sendCode(user)
    await user.type(await screen.findByLabelText('6-digit code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'a@example.com', token: '123456', type: 'email' })
  })

  it('explains a wrong code', async () => {
    auth.verifyOtp.mockResolvedValue({ error: { message: 'Token has expired or is invalid', status: 403 } })
    const user = userEvent.setup()
    render(<App />)
    await sendCode(user)
    await user.type(await screen.findByLabelText('6-digit code'), '000000')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("That code didn't work. Check it and try again.")
  })

  it('goes back to the email step with "Use a different email"', async () => {
    const user = userEvent.setup()
    render(<App />)
    await sendCode(user)
    await user.click(await screen.findByRole('button', { name: 'Use a different email' }))
    expect(await screen.findByLabelText('Email')).toBeInTheDocument()
  })

  it('explains an unknown email', async () => {
    auth.signInWithOtp.mockResolvedValue({ error: { message: 'Signups not allowed for otp', status: 422 } })
    const user = userEvent.setup()
    render(<App />)
    await sendCode(user)
    expect(await screen.findByRole('alert')).toHaveTextContent("That email isn't set up for this app.")
  })

  it.each([
    [{ message: 'email rate limit exceeded', status: 429 }],
    [{ message: 'For security purposes, you can only request this after 42 seconds.', status: 429 }],
    [{ message: 'Rate limit reached', status: 400 }],
  ])('explains a rate limit when sending a code (%o)', async (error) => {
    auth.signInWithOtp.mockResolvedValue({ error })
    const user = userEvent.setup()
    render(<App />)
    await sendCode(user)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many attempts. Please wait a few minutes and try again.',
    )
  })

  it('explains a rate limit when verifying a code', async () => {
    auth.verifyOtp.mockResolvedValue({ error: { message: 'Request rate limit reached', status: 429 } })
    const user = userEvent.setup()
    render(<App />)
    await sendCode(user)
    await user.type(await screen.findByLabelText('6-digit code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many attempts. Please wait a few minutes and try again.',
    )
  })

  it('shows a generic message for other errors', async () => {
    auth.signInWithOtp.mockResolvedValue({ error: { message: 'boom', status: 500 } })
    const user = userEvent.setup()
    render(<App />)
    await sendCode(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
  })
})

describe('signed in', () => {
  const session = { user: { id: 'u1' } }

  it('shows profile setup when display_name is null', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    await db.profiles.put({ id: 'u1', display_name: null })
    render(<App />)
    expect(await screen.findByLabelText('What should we call you?')).toBeInTheDocument()
    expect((await db.meta.get('userId'))?.value).toBe('u1')
    expect(engine.start).toHaveBeenCalled()
  })

  it('shows Today when the profile has a name, even if the first sync fails offline', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    engine.syncNow.mockRejectedValue(new Error('offline'))
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    expect(await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).toBeInTheDocument()
  })

  it('shows Today from the local profile while the first sync is still pending', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    engine.syncNow.mockReturnValue(new Promise(() => {}))
    await db.meta.put({ key: 'userId', value: 'u1' })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    expect(await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).toBeInTheDocument()
    expect(engine.start).toHaveBeenCalled()
  })

  it('waits for the first pull when there is no local profile yet', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    let finish!: () => void
    engine.syncNow.mockReturnValue(new Promise<void>((r) => (finish = r)))
    render(<App />)
    await waitFor(() => expect(engine.syncNow).toHaveBeenCalled())
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    await act(async () => {
      await db.profiles.put({ id: 'u1', display_name: 'Sam' })
      finish()
    })
    expect(await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).toBeInTheDocument()
  })

  it('lands on Today when the URL hash carries a magic-link token', async () => {
    window.location.hash = '#access_token=x&type=magiclink'
    auth.getSession.mockResolvedValue({ data: { session } })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    expect(await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).toBeInTheDocument()
  })

  it('returns to sign-in and stops the engine when the session ends', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })
    const cb = auth.onAuthStateChange.mock.calls[0][0]
    await act(async () => cb('SIGNED_OUT', null))
    await waitFor(() => expect(screen.getByLabelText('Email')).toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).not.toBeInTheDocument()
    expect(stopFn).toHaveBeenCalled()
  })

  it('wipes a different user\'s data before loading the new user', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    await fillAllTables()
    await db.meta.put({ key: 'userId', value: 'old' })
    let rowsAtFirstSync = -1
    engine.syncNow.mockImplementation(async () => {
      rowsAtFirstSync = (await totalRows()) - 1 // minus the new meta.userId row
    })
    render(<App />)
    await waitFor(() => expect(engine.syncNow).toHaveBeenCalled())
    expect(rowsAtFirstSync).toBe(0)
    expect(await db.profiles.get('old')).toBeUndefined()
    expect((await db.meta.get('userId'))?.value).toBe('u1')
    await screen.findByText(/couldn't load your profile/)
  })
})

describe('signOut', () => {
  it('halts the engine and empties every table', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await fillAllTables()
    await db.meta.put({ key: 'userId', value: 'old' })
    engine.start.mockReturnValue(stopFn)
    const { startEngine } = await import('../../src/data/hooks')
    startEngine()
    await signOut()
    expect(stopFn).toHaveBeenCalled()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(await totalRows()).toBe(0)
  })

  it('asks before throwing away unsynced changes, and does nothing on cancel', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await fillAllTables()
    await db.outbox.add({ mutationId: 'm2', rpc: 'add_item', args: {}, itemIds: [], attempts: 0 })
    const before = await totalRows()

    expect(await signOut()).toBe(false)

    expect(confirm).toHaveBeenCalledWith("2 change(s) haven't synced yet and will be lost. Sign out anyway?")
    expect(auth.signOut).not.toHaveBeenCalled()
    expect(engine.idle).not.toHaveBeenCalled()
    expect(await totalRows()).toBe(before)
  })

  it('signOut({ force: true }) does not ask even with unsynced changes', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    await fillAllTables()
    expect(await signOut({ force: true })).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(await totalRows()).toBe(0)
  })

  it('does not ask when everything has synced', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    expect(await signOut()).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('returns to sign-in from Today when signing out offline', async () => {
    setOnLine(false)
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    // Offline the revoke request fails; no SIGNED_OUT event reaches the app.
    auth.signOut.mockResolvedValue({ error: new AuthRetryableFetchError('Failed to fetch', 0) })
    await db.meta.put({ key: 'userId', value: 'u1' })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'You: settings and sign out' }))
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByLabelText('Email')).toBeInTheDocument()
    // The sign-in screen can appear before the local wipe has finished.
    await waitFor(async () => expect(await totalRows()).toBe(0))
  })

  it('returns to sign-in even if the sign-out call throws', async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    auth.signOut.mockRejectedValue(new TypeError('Failed to fetch'))
    await db.meta.put({ key: 'userId', value: 'u1' })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'You: settings and sign out' }))
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByLabelText('Email')).toBeInTheDocument()
  })

  it('marks the local data signed out before the revoke, so a kill mid-revoke cannot bring it back', async () => {
    await db.meta.put({ key: 'userId', value: 'u1' })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    let userIdDuringRevoke: string | null | undefined
    auth.signOut.mockImplementation(async () => {
      userIdDuringRevoke = (await db.meta.get('userId'))?.value
      return new Promise(() => {}) // the app is killed while this hangs
    })
    void signOut()
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled())
    await waitFor(() => expect(userIdDuringRevoke).toBeNull())
    expect(await db.profiles.get('u1')).toBeDefined() // not wiped yet: still waiting on the revoke
  })

  it('after an interrupted sign-out, the next cold start shows sign-in even if offline', async () => {
    setOnLine(false)
    await db.meta.put({ key: 'userId', value: null })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    auth.getSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) })
    render(<App />)
    expect(await screen.findByLabelText('Email')).toBeInTheDocument()
  })

  it('after an interrupted sign-out, the next sign-in starts from an empty store', async () => {
    await fillAllTables()
    await db.meta.put({ key: 'userId', value: null })
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    let rowsAtFirstSync = -1
    engine.syncNow.mockImplementation(async () => {
      rowsAtFirstSync = (await totalRows()) - 1 // minus the new meta.userId row
    })
    render(<App />)
    await waitFor(() => expect(engine.syncNow).toHaveBeenCalled())
    expect(rowsAtFirstSync).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  it('does not let a running pass repopulate the tables after the wipe', async () => {
    let release!: () => void
    engine.idle.mockReturnValue(new Promise<void>((r) => (release = r)))
    const done = signOut()
    // The running pull lands while sign-out is waiting for it.
    await db.profiles.put({ id: 'late', display_name: 'Late' })
    release()
    await done
    expect(await totalRows()).toBe(0)
  })
})

describe('offline cold start (expired access token, refresh cannot reach the server)', () => {
  const retryable = () => new AuthRetryableFetchError('Failed to fetch', 0)

  /** auth-js 2.120 here: INITIAL_SESSION fires with null and getSession returns the refresh error. */
  function expiredOffline() {
    auth.onAuthStateChange.mockImplementation((cb: (e: string, s: unknown) => void) => {
      queueMicrotask(() => cb('INITIAL_SESSION', null))
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
    auth.getSession.mockResolvedValue({ data: { session: null }, error: retryable() })
  }

  async function storedUser() {
    await db.meta.put({ key: 'userId', value: 'u1' })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
  }

  it('shows Today for the stored user when offline', async () => {
    setOnLine(false)
    expiredOffline()
    await storedUser()
    render(<App />)
    expect(await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).toBeInTheDocument()
    expect(engine.start).toHaveBeenCalled()
  })

  it('shows Today for the stored user when the refresh failed on the network while "online"', async () => {
    expiredOffline()
    await storedUser()
    render(<App />)
    expect(await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).toBeInTheDocument()
  })

  it('shows sign-in when offline with no stored user', async () => {
    setOnLine(false)
    expiredOffline()
    render(<App />)
    expect(await screen.findByLabelText('Email')).toBeInTheDocument()
  })

  it('shows sign-in when offline but no session is stored at all (a real sign-out)', async () => {
    setOnLine(false)
    auth.onAuthStateChange.mockImplementation((cb: (e: string, s: unknown) => void) => {
      queueMicrotask(() => cb('INITIAL_SESSION', null))
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
    await storedUser()
    render(<App />)
    expect(await screen.findByLabelText('Email')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).not.toBeInTheDocument()
  })

  it('shows sign-in when online and the session is simply gone', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
    await storedUser()
    render(<App />)
    expect(await screen.findByLabelText('Email')).toBeInTheDocument()
  })

  it('switches to the real session on TOKEN_REFRESHED and syncs straight away', async () => {
    setOnLine(false)
    expiredOffline()
    await storedUser()
    render(<App />)
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })
    engine.syncNow.mockClear()
    await act(async () => authCallback()('TOKEN_REFRESHED', { user: { id: 'u1' } }))
    expect(screen.getByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).toBeInTheDocument()
    expect(engine.syncNow).toHaveBeenCalled()
  })

  it('a real SIGNED_OUT still shows sign-in', async () => {
    setOnLine(false)
    expiredOffline()
    await storedUser()
    render(<App />)
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })
    await act(async () => authCallback()('SIGNED_OUT', null))
    expect(await screen.findByLabelText('Email')).toBeInTheDocument()
  })

  it('back online, a session that is really gone shows sign-in', async () => {
    setOnLine(false)
    expiredOffline()
    await storedUser()
    render(<App />)
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })
    setOnLine(true)
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    expect(await screen.findByLabelText('Email')).toBeInTheDocument()
  })

  it('back online, a refresh that still fails on the network stays on Today', async () => {
    setOnLine(false)
    expiredOffline()
    await storedUser()
    render(<App />)
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })
    setOnLine(true)
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(auth.getSession).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('heading', { name: /^Good (morning|afternoon|evening), Sam$/ })).toBeInTheDocument()
  })
})
