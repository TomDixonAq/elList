import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

  it('shows Home when the profile has a name, even if the first sync fails offline', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    engine.syncNow.mockRejectedValue(new Error('offline'))
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('shows Home from the local profile while the first sync is still pending', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    engine.syncNow.mockReturnValue(new Promise(() => {}))
    await db.meta.put({ key: 'userId', value: 'u1' })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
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
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('lands on Home when the URL hash carries a magic-link token', async () => {
    window.location.hash = '#access_token=x&type=magiclink'
    auth.getSession.mockResolvedValue({ data: { session } })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('returns to sign-in and stops the engine when the session ends', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    await screen.findByRole('heading', { name: 'Home' })
    const cb = auth.onAuthStateChange.mock.calls[0][0]
    await act(async () => cb('SIGNED_OUT', null))
    await waitFor(() => expect(screen.getByLabelText('Email')).toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: 'Home' })).not.toBeInTheDocument()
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
    await fillAllTables()
    await db.meta.put({ key: 'userId', value: 'old' })
    engine.start.mockReturnValue(stopFn)
    const { startEngine } = await import('../../src/data/hooks')
    startEngine()
    await signOut()
    expect(stopFn).toHaveBeenCalled()
    expect(auth.signOut).toHaveBeenCalled()
    expect(await totalRows()).toBe(0)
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
