import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('../../src/data/listOps', () => ({ createList: vi.fn(), renameList: vi.fn(), setListShared: vi.fn(), deleteList: vi.fn(), updateProfile: vi.fn() }))
vi.mock('../../src/auth/useSession', () => ({ signOut: vi.fn() }))
const sheetRenders = vi.hoisted(() => ({ you: 0 }))
vi.mock('../../src/components/YouSheet', async (orig) => {
  const real = await orig<typeof import('../../src/components/YouSheet')>()
  return {
    YouSheet: (props: Parameters<typeof real.YouSheet>[0]) => {
      sheetRenders.you++
      return <real.YouSheet {...props} />
    },
  }
})

import { Shell } from '../../src/app/App'
import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { useSheets } from '../../src/app/sheets'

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
  sheetRenders.you = 0
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.subscribe.mockReturnValue(() => {})
  setEngineForTests(engine as unknown as SyncEngine)
  await db.meta.put({ key: 'userId', value: A })
  await db.profiles.put({ id: A, display_name: 'Sam' })
})

const greeting = /^Good (morning|afternoon|evening), Sam$/

function Probe() {
  const l = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <p data-testid="probe">{`${l.pathname}|${l.key}|${JSON.stringify(l.state)}`}</p>
      <button type="button" onClick={() => navigate(-1)}>history back</button>
    </>
  )
}

describe('app shell', () => {
  it('publishes the keyboard height on every screen, so sheets can sit above it', async () => {
    const vv = { height: 500, offsetTop: 0, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
    const { unmount } = render(<MemoryRouter initialEntries={['/']}><Shell /></MemoryRouter>)
    expect(await screen.findByRole('heading', { level: 1, name: greeting })).toBeInTheDocument()
    expect(document.documentElement.style.getPropertyValue('--kb')).toBe('300px')
    unmount()
    Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true })
  })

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

  it('reloading with a sheet open goes back to the screen entry and never draws the sheet', async () => {
    render(
      <MemoryRouter initialEntries={['/', { pathname: '/', state: { sheet: { sheet: 'you' }, opened: true } }]} initialIndex={1}>
        <Shell />
        <Probe />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { level: 1, name: greeting })).toBeInTheDocument()
    // Back on the first entry (key "default"), not a replaced copy of the sheet entry.
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('/|default|null'))
    expect(sheetRenders.you).toBe(0)
  })

  it('reloading with the delete confirm open goes back to the list, so one back leaves it', async () => {
    const LIST = 'dddddddd-0000-4000-8000-000000000004'
    await db.lists.put({ id: LIST, name: 'Gift ideas', owner_id: A, is_household: false, is_shared: false, updated_at: 't', deleted_at: null })
    render(
      <MemoryRouter
        initialEntries={['/lists', `/list/${LIST}`, { pathname: `/list/${LIST}`, state: { confirm: 'deleteList', opened: true } }]}
        initialIndex={2}
      >
        <Shell />
        <Probe />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { level: 1, name: 'Gift ideas' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('probe')).toHaveTextContent(`/list/${LIST}|`)
    expect(screen.getByTestId('probe')).toHaveTextContent('|null')
    fireEvent.click(screen.getByRole('button', { name: 'history back' }))
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('/lists|'))
  })

  it('has no bottom bar on a list screen', async () => {
    render(<MemoryRouter initialEntries={['/list/00000000-0000-4000-8000-000000000002']}><Shell /></MemoryRouter>)
    await screen.findByRole('main')
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })
})

describe('useSheets', () => {
  function Closer() {
    const { close } = useSheets()
    return (
      <button
        type="button"
        onClick={() => {
          close()
          close()
        }}
      >
        close twice
      </button>
    )
  }

  it('close() called twice for one sheet goes back only one entry', async () => {
    render(
      <MemoryRouter initialEntries={['/start', '/', { pathname: '/', state: { sheet: { sheet: 'add' }, opened: true } }]} initialIndex={2}>
        <Closer />
        <Probe />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'close twice' }))
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent(/^\/\|.*\|null$/))
    expect(screen.getByTestId('probe')).not.toHaveTextContent('/start')
  })
})
