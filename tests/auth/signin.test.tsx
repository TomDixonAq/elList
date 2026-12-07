import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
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

const engine = { syncNow: vi.fn(), start: vi.fn(), status: { online: true, pending: 0, syncing: false }, subscribe: vi.fn() }

beforeEach(async () => {
  vi.clearAllMocks()
  await Promise.all(db.tables.map((t) => t.clear()))
  auth.getSession.mockResolvedValue({ data: { session: null } })
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })
  auth.signInWithOtp.mockResolvedValue({ error: null })
  auth.verifyOtp.mockResolvedValue({ error: null })
  engine.syncNow.mockResolvedValue(undefined)
  engine.start.mockReturnValue(() => {})
  engine.subscribe.mockReturnValue(() => {})
  setEngineForTests(engine as unknown as SyncEngine)
})

describe('sign-in', () => {
  it('sends a code without creating users', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByLabelText('Email'), 'a@example.com')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'a@example.com',
      options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname },
    })
    expect(await screen.findByText('Check your email. Tap the link, or type the 6-digit code here')).toBeInTheDocument()
  })

  it('verifies the 6-digit code', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByLabelText('Email'), 'a@example.com')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    await user.type(await screen.findByLabelText('6-digit code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'a@example.com', token: '123456', type: 'email' })
  })

  it('explains an unknown email', async () => {
    auth.signInWithOtp.mockResolvedValue({ error: { message: 'Signups not allowed for otp', status: 422 } })
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByLabelText('Email'), 'x@example.com')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("That email isn't set up for this app.")
  })

  it('shows a generic message for other errors', async () => {
    auth.signInWithOtp.mockResolvedValue({ error: { message: 'boom', status: 500 } })
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByLabelText('Email'), 'x@example.com')
    await user.click(screen.getByRole('button', { name: 'Send code' }))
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

  it('shows the app when the profile has a name, even if the first sync fails offline', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    engine.syncNow.mockRejectedValue(new Error('offline'))
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Blossom' })).toBeInTheDocument()
  })

  it('returns to sign-in when the session ends', async () => {
    auth.getSession.mockResolvedValue({ data: { session } })
    await db.profiles.put({ id: 'u1', display_name: 'Sam' })
    render(<App />)
    await screen.findByRole('heading', { name: 'Blossom' })
    const cb = auth.onAuthStateChange.mock.calls[0][0]
    const { act } = await import('@testing-library/react')
    await act(async () => cb('SIGNED_OUT', null))
    await waitFor(() => expect(screen.getByLabelText('Email')).toBeInTheDocument())
  })
})
