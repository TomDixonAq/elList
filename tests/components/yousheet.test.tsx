import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
const listOps = vi.hoisted(() => ({ updateProfile: vi.fn() }))
vi.mock('../../src/data/listOps', () => listOps)
const session = vi.hoisted(() => ({ signOut: vi.fn() }))
vi.mock('../../src/auth/useSession', () => session)

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { YouSheet } from '../../src/components/YouSheet'

const ME = 'aaaaaaaa-0000-4000-8000-000000000001'

const engine = {
  syncNow: vi.fn(),
  idle: vi.fn(),
  start: vi.fn(),
  status: { online: true, pending: 0, syncing: false },
  subscribe: vi.fn(),
}

function setOnLine(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)
}

async function addOutbox(n: number) {
  for (let i = 0; i < n; i++) {
    await db.outbox.add({ mutationId: `m${i}`, rpc: 'add_item', args: {}, itemIds: [], attempts: 0 })
  }
}

beforeEach(async () => {
  vi.clearAllMocks()
  await Promise.all(db.tables.map((t) => t.clear()))
  await db.meta.put({ key: 'userId', value: ME })
  await db.profiles.put({ id: ME, display_name: 'Tom' })
  engine.subscribe.mockReturnValue(() => {})
  engine.status = { online: true, pending: 0, syncing: false }
  setEngineForTests(engine as unknown as SyncEngine)
  setOnLine(true)
  listOps.updateProfile.mockResolvedValue(undefined)
  session.signOut.mockResolvedValue(true)
})

afterEach(() => {
  vi.restoreAllMocks()
  setEngineForTests(null)
})

describe('YouSheet colours', () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.theme
    window.matchMedia = vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  })

  it('offers Match phone, Light and Dark, with Match phone chosen at first', async () => {
    render(<YouSheet onClose={() => {}} />)
    const group = await screen.findByRole('radiogroup', { name: 'Colours' })
    const names = [...group.querySelectorAll('[role=radio]')].map((r) => r.textContent)
    expect(names).toEqual(['Match phone', 'Light', 'Dark'])
    expect(screen.getByRole('radio', { name: 'Match phone' })).toHaveAttribute('aria-checked', 'true')
  })

  it('choosing Dark changes the colours at once and is remembered', async () => {
    render(<YouSheet onClose={() => {}} />)
    await userEvent.click(await screen.findByRole('radio', { name: 'Dark' }))
    expect(screen.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('ellist.theme')).toBe('dark')
  })

  it('shows the saved choice when opened again, and works offline', async () => {
    localStorage.setItem('ellist.theme', 'light')
    setOnLine(false)
    render(<YouSheet onClose={() => {}} />)
    const light = await screen.findByRole('radio', { name: 'Light' })
    expect(light).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})

describe('YouSheet', () => {
  it('shows my display name in an editable field', async () => {
    render(<YouSheet onClose={() => {}} />)
    const field = await screen.findByLabelText('Your name')
    await waitFor(() => expect(field).toHaveValue('Tom'))
    expect(field).toBeEnabled()
  })

  it('saving a new name calls updateProfile online', async () => {
    const user = userEvent.setup()
    render(<YouSheet onClose={() => {}} />)
    const field = await screen.findByLabelText('Your name')
    await waitFor(() => expect(field).toHaveValue('Tom'))
    await user.clear(field)
    await user.type(field, 'Thomas')
    await user.click(screen.getByRole('button', { name: 'Save name' }))
    expect(listOps.updateProfile).toHaveBeenCalledWith('Thomas')
  })

  it('offline the name field is disabled with "Needs a connection"', async () => {
    setOnLine(false)
    render(<YouSheet onClose={() => {}} />)
    expect(await screen.findByLabelText('Your name')).toBeDisabled()
    expect(screen.getByText('Needs a connection')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled()
  })

  it('Sign out with nothing waiting calls signOut({ force: true })', async () => {
    const onClose = vi.fn()
    render(<YouSheet onClose={onClose} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(session.signOut).toHaveBeenCalledWith({ force: true })
    expect(screen.queryByText(/haven't synced/)).not.toBeInTheDocument()
  })

  it('Sign out with 2 changes waiting asks in a confirm sheet first and signs out on confirm', async () => {
    await addOutbox(2)
    render(<YouSheet onClose={() => {}} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText("2 changes haven't synced yet and will be lost.")).toBeInTheDocument()
    expect(session.signOut).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out anyway' }))
    expect(session.signOut).toHaveBeenCalledWith({ force: true })
  })

  it('Cancel in the confirm sheet does nothing', async () => {
    await addOutbox(2)
    render(<YouSheet onClose={() => {}} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    await screen.findByText("2 changes haven't synced yet and will be lost.")
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText(/haven't synced/)).not.toBeInTheDocument()
    expect(session.signOut).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'You' })).toBeInTheDocument()
  })

  it('Sign out tapped before any live count has loaded still asks when changes are waiting', async () => {
    await addOutbox(2)
    render(<YouSheet onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText("2 changes haven't synced yet and will be lost.")).toBeInTheDocument()
    expect(session.signOut).not.toHaveBeenCalled()
  })

  it('a second tap while signing out does not call signOut twice', async () => {
    let finish: (v: boolean) => void = () => {}
    session.signOut.mockReturnValue(new Promise<boolean>((r) => { finish = r }))
    render(<YouSheet onClose={() => {}} />)
    const button = await screen.findByRole('button', { name: 'Sign out' })
    await userEvent.click(button)
    await userEvent.click(button)
    expect(session.signOut).toHaveBeenCalledTimes(1)
    await act(async () => finish(true))
  })

  it('shows an error and allows a retry when signing out fails', async () => {
    session.signOut.mockRejectedValueOnce(new Error('boom'))
    render(<YouSheet onClose={() => {}} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText("Couldn't sign out. Try again.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(session.signOut).toHaveBeenCalledTimes(2)
  })

  it('two taps fired without awaiting (nothing waiting) call signOut once', async () => {
    session.signOut.mockResolvedValue(true)
    render(<YouSheet onClose={() => {}} />)
    const button = await screen.findByRole('button', { name: 'Sign out' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(session.signOut).toHaveBeenCalled())
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(session.signOut).toHaveBeenCalledTimes(1)
  })

  it('shows the error when counting waiting changes fails', async () => {
    vi.spyOn(db.outbox, 'count').mockRejectedValueOnce(new Error('idb'))
    render(<YouSheet onClose={() => {}} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText("Couldn't sign out. Try again.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled()
  })

  it('after cancelling the confirm sheet, Sign out still works', async () => {
    await addOutbox(1)
    render(<YouSheet onClose={() => {}} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText("1 change hasn't synced yet and will be lost.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out anyway' }))
    expect(session.signOut).toHaveBeenCalledTimes(1)
  })
})
