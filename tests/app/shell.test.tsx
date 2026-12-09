import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('../../src/data/listOps', () => ({ createList: vi.fn(), renameList: vi.fn(), setListShared: vi.fn(), deleteList: vi.fn(), updateProfile: vi.fn() }))
vi.mock('../../src/auth/useSession', () => ({ signOut: vi.fn() }))

import { Shell } from '../../src/app/App'
import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const engine = {
  syncNow: vi.fn(),
  idle: vi.fn(),
  start: vi.fn(),
  status: { online: true, pending: 0, syncing: false },
  subscribe: vi.fn(),
}

beforeEach(async () => {
  vi.clearAllMocks()
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.subscribe.mockReturnValue(() => {})
  setEngineForTests(engine as unknown as SyncEngine)
  await db.meta.put({ key: 'userId', value: A })
  await db.profiles.put({ id: A, display_name: 'Sam' })
})

const greeting = /^Good (morning|afternoon|evening), Sam$/

describe('app shell', () => {
  it('unknown routes land on Today', async () => {
    render(<MemoryRouter initialEntries={['/nowhere/at/all']}><Shell /></MemoryRouter>)
    expect(await screen.findByRole('heading', { level: 1, name: greeting })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('a sheet in history state is not reopened on load', async () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: '/', state: { sheet: { sheet: 'you' }, opened: true } }]}>
        <Shell />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { level: 1, name: greeting })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('has no bottom bar on a list screen', async () => {
    render(<MemoryRouter initialEntries={['/list/00000000-0000-4000-8000-000000000002']}><Shell /></MemoryRouter>)
    await screen.findByRole('main')
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })
})
