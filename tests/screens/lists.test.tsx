import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('../../src/data/listOps', () => ({ createList: vi.fn(), renameList: vi.fn(), setListShared: vi.fn(), deleteList: vi.fn(), updateProfile: vi.fn() }))
vi.mock('../../src/auth/useSession', () => ({ signOut: vi.fn() }))

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { createList } from '../../src/data/listOps'
import { Lists } from '../../src/screens/Lists'
import { SheetHost } from '../../src/app/SheetHost'
import { toDateString } from '../../src/domain/dates'
import type { Item, List } from '../../src/domain/types'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const SHOP = '00000000-0000-4000-8000-000000000001'
const TODO = '00000000-0000-4000-8000-000000000002'

const engine = {
  syncNow: vi.fn(),
  idle: vi.fn(),
  start: vi.fn(),
  status: { online: true, pending: 0, syncing: false },
  subscribe: vi.fn(),
}

const list = (id: string, name: string, over: Partial<List> = {}): List => ({
  id, name, owner_id: null, is_household: false, is_shared: true, updated_at: 't', deleted_at: null, ...over,
})
const item = (id: string, listId: string, over: Partial<Item> = {}): Item => ({
  id, list_id: listId, text: id, assignee_id: null, due_date: null, repeat: null, repeat_assign: 'same', note: null,
  completed_at: null, completed_by: null, created_by: A, created_at: 't', updated_at: 't', deleted_at: null, ...over,
})
const yesterday = () => {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return toDateString(d)
}

function Where() {
  const l = useLocation()
  return <p data-testid="loc">{l.pathname}</p>
}
function renderLists() {
  return render(
    <MemoryRouter initialEntries={['/lists']}>
      <Routes>
        <Route path="/lists" element={<><Lists /><SheetHost /><Where /></>} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

const setOnline = (v: boolean) => Object.defineProperty(navigator, 'onLine', { value: v, configurable: true })

beforeEach(async () => {
  vi.clearAllMocks()
  setOnline(true)
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.subscribe.mockReturnValue(() => {})
  engine.syncNow.mockResolvedValue(undefined)
  setEngineForTests(engine as unknown as SyncEngine)
  await db.meta.put({ key: 'userId', value: A })
  await db.profiles.bulkPut([{ id: A, display_name: 'Sam' }, { id: B, display_name: 'Alex' }])
  await db.lists.bulkPut([
    list(SHOP, 'Shopping', { is_household: true }),
    list(TODO, 'To do', { is_household: true }),
    list('l-mine', 'Gift ideas', { owner_id: A, is_shared: false }),
    list('l-ours', 'Holiday', { owner_id: A, is_shared: true }),
    list('l-theirs', 'Surprise', { owner_id: B, is_shared: false }),
    list('l-theirs-shared', 'Garden', { owner_id: B, is_shared: true }),
  ])
  await db.items.bulkPut([
    item('s1', SHOP), item('s2', SHOP), item('s3', SHOP),
    item('s4', SHOP, { completed_at: 't' }),
    item('t1', TODO), item('t2', TODO), item('t3', TODO), item('t4', TODO, { due_date: yesterday() }),
    item('m1', 'l-mine'), item('m2', 'l-mine'),
    item('o1', 'l-ours'),
    item('g1', 'l-theirs-shared'),
  ])
})

describe('Lists screen', () => {
  it('For the house shows Shopping and To do tiles with counts', async () => {
    renderLists()
    const house = await screen.findByRole('region', { name: 'For the house' })
    expect(within(house).getByRole('button', { name: /Shopping/ })).toHaveTextContent('3 to get')
    expect(within(house).getByRole('button', { name: /To do/ })).toHaveTextContent('4 open · 1 overdue')
  })

  it('omits the overdue part when nothing is overdue', async () => {
    await db.items.delete('t4')
    renderLists()
    const tile = await screen.findByRole('button', { name: /To do/ })
    expect(tile).toHaveTextContent('3 open')
    expect(tile).not.toHaveTextContent('overdue')
  })

  it('Yours lists my lists with Private / Shared and counts', async () => {
    renderLists()
    const yours = await screen.findByRole('region', { name: 'Yours' })
    expect(within(yours).getByRole('button', { name: /Gift ideas/ })).toHaveTextContent('Private · 2 open')
    expect(within(yours).getByRole('button', { name: /Holiday/ })).toHaveTextContent('Shared · 1 open')
    expect(within(yours).queryByText('Surprise')).not.toBeInTheDocument()
  })

  it("Alex's lists the partner's shared lists, and the footer names the partner", async () => {
    renderLists()
    const theirs = await screen.findByRole('region', { name: "Alex's" })
    expect(within(theirs).getByRole('button', { name: /Garden/ })).toHaveTextContent('Shared by Alex · 1 open')
    expect(within(theirs).queryByText('Surprise')).not.toBeInTheDocument()
    expect(screen.getByText("Alex's private lists never show here. Anything Alex assigns you from one appears on your Today.")).toBeInTheDocument()
  })

  it('with no partner profile the partner section and footer are hidden', async () => {
    await db.profiles.delete(B)
    renderLists()
    await screen.findByRole('region', { name: 'Yours' })
    expect(screen.queryByRole('region', { name: /'s$/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/never show here/)).not.toBeInTheDocument()
  })

  it('with no lists of mine, Yours invites a new list', async () => {
    const user = userEvent.setup()
    await db.lists.bulkDelete(['l-mine', 'l-ours'])
    renderLists()
    const yours = await screen.findByRole('region', { name: 'Yours' })
    await user.click(within(yours).getByRole('button', { name: /new list/i }))
    expect(await screen.findByRole('dialog', { name: 'New list' })).toBeInTheDocument()
  })

  it('"New list" has a drawn plus icon, not a typed "+"', async () => {
    renderLists()
    const btn = await screen.findByRole('button', { name: 'New list' })
    expect(btn.textContent).toBe('New list')
    expect(btn.querySelector('svg')).not.toBeNull()
  })

  it('tapping a list opens it', async () => {
    const user = userEvent.setup()
    renderLists()
    await user.click(await screen.findByRole('button', { name: /Gift ideas/ }))
    expect(screen.getByTestId('loc')).toHaveTextContent('/list/l-mine')
  })
})

describe('New list sheet', () => {
  const openSheet = async () => {
    const user = userEvent.setup()
    renderLists()
    await user.click(await screen.findByRole('button', { name: 'New list' }))
    await screen.findByRole('dialog', { name: 'New list' })
    return user
  }

  it('opens with Name focused and Shared selected', async () => {
    await openSheet()
    expect(screen.getByLabelText('Name')).toHaveFocus()
    expect(screen.getByRole('radio', { name: /Shared with Alex/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /Private/ })).not.toBeChecked()
  })

  it('Create list calls createList(name, true) and opens the new list', async () => {
    vi.mocked(createList).mockResolvedValue('new-id')
    const user = await openSheet()
    await user.type(screen.getByLabelText('Name'), 'Camping')
    await user.click(screen.getByRole('button', { name: 'Create list' }))
    expect(createList).toHaveBeenCalledWith('Camping', true)
    expect(await screen.findByText('/list/new-id')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('choosing Private calls createList(name, false)', async () => {
    vi.mocked(createList).mockResolvedValue('p-id')
    const user = await openSheet()
    await user.type(screen.getByLabelText('Name'), 'Secrets')
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Create list' }))
    expect(createList).toHaveBeenCalledWith('Secrets', false)
  })

  it('Create is disabled with an empty name', async () => {
    const user = await openSheet()
    const create = screen.getByRole('button', { name: 'Create list' })
    expect(create).toBeDisabled()
    await user.type(screen.getByLabelText('Name'), '   ')
    expect(create).toBeDisabled()
  })

  it('offline: disabled with "Needs a connection"', async () => {
    const user = await openSheet()
    await user.type(screen.getByLabelText('Name'), 'Camping')
    setOnline(false)
    window.dispatchEvent(new Event('offline'))
    expect(await screen.findByText('Needs a connection')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create list' })).toBeDisabled()
  })

  it('a failure shows an error and stays open', async () => {
    vi.mocked(createList).mockRejectedValue(new Error('boom'))
    const user = await openSheet()
    await user.type(screen.getByLabelText('Name'), 'Camping')
    await user.click(screen.getByRole('button', { name: 'Create list' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't create the list. Try again.")
    expect(screen.getByRole('dialog', { name: 'New list' })).toBeInTheDocument()
  })

  it('with no partner the shared card reads just "Shared"', async () => {
    await db.profiles.delete(B)
    await openSheet()
    expect(screen.getByRole('radio', { name: /^Shared/ })).toBeChecked()
    expect(screen.queryByText(/Shared with/)).not.toBeInTheDocument()
  })
})
