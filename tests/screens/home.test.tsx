import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
const listOps = vi.hoisted(() => ({ createList: vi.fn() }))
vi.mock('../../src/data/listOps', () => listOps)
const session = vi.hoisted(() => ({ signOut: vi.fn() }))
vi.mock('../../src/auth/useSession', () => session)

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { Home } from '../../src/screens/Home'
import { todayLocal } from '../../src/domain/dates'
import type { Item, List } from '../../src/domain/types'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const TODO = '00000000-0000-4000-8000-000000000002'
const SHOP = '00000000-0000-4000-8000-000000000001'
const HIDDEN = 'cccccccc-0000-4000-8000-000000000003'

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
const item = (id: string, text: string, over: Partial<Item> = {}): Item => ({
  id, list_id: TODO, text, assignee_id: null, due_date: null, repeat: null, repeat_assign: 'same', note: null,
  completed_at: null, completed_by: null, created_by: A, created_at: `2026-01-01T00:00:0${id.length}Z`,
  updated_at: 't', deleted_at: null, ...over,
})

function Where() {
  return <p data-testid="loc">{useLocation().pathname}</p>
}
function renderHome() {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  vi.clearAllMocks()
  localStorage.clear()
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.subscribe.mockReturnValue(() => {})
  engine.syncNow.mockResolvedValue(undefined)
  setEngineForTests(engine as unknown as SyncEngine)
  await db.meta.put({ key: 'userId', value: A })
  await db.profiles.bulkPut([{ id: A, display_name: 'Sam' }, { id: B, display_name: 'Alex' }])
  await db.lists.bulkPut([
    list(TODO, 'To do', { is_household: true }),
    list(SHOP, 'Shopping', { is_household: true }),
    list('l-mine', 'Gift ideas', { owner_id: A, is_shared: false }),
  ])
  const today = todayLocal()
  await db.items.bulkPut([
    item('i1', 'Book boiler service', { assignee_id: A, due_date: today }),
    item('i2', 'Wrap the big box', { assignee_id: A, list_id: HIDDEN }),
    item('i3', 'Pick up prescription', { assignee_id: B, due_date: today }),
    item('i4', 'Bins out', { due_date: today, repeat: 'weekly' }),
    item('i5', 'Old chore', { assignee_id: A, completed_at: '2026-01-02T00:00:00Z' }),
  ])
})

describe('Home', () => {
  it('shows Mine and Shared tabs and no hard-coded names', async () => {
    renderHome()
    expect(await screen.findByRole('tab', { name: 'Mine' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Shared' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('Mine lists my tasks including one from a hidden private list, without a list name', async () => {
    renderHome()
    const hidden = await screen.findByText('Wrap the big box')
    expect(hidden.closest('li')).not.toHaveTextContent('To do')
    expect(screen.getByText('Book boiler service').closest('li')).toHaveTextContent('To do')
    expect(screen.queryByText('Pick up prescription')).not.toBeInTheDocument()
    expect(screen.getByText('Gift ideas')).toBeInTheDocument()
    expect(screen.getByText(/private/)).toBeInTheDocument()
  })

  it('Shared shows who chips: You / Alex / Anyone', async () => {
    const user = userEvent.setup()
    renderHome()
    await user.click(await screen.findByRole('tab', { name: 'Shared' }))
    expect(localStorage.getItem('ellist.homeTab')).toBe('shared')
    const you = (await screen.findByText('Book boiler service')).closest('li')!
    expect(within(you).getByText('· You')).toBeInTheDocument()
    expect(within(screen.getByText('Pick up prescription').closest('li')!).getByText('· Alex')).toBeInTheDocument()
    const bins = screen.getByText('Bins out').closest('li')!
    expect(within(bins).getByText('· Anyone')).toBeInTheDocument()
    expect(within(bins).getByRole('img', { name: /^Repeats/ })).toBeInTheDocument()
  })

  it('ticking a task hides it and increments Show completed (n)', async () => {
    const user = userEvent.setup()
    renderHome()
    expect(await screen.findByRole('button', { name: 'Show completed (1)' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Complete Book boiler service' }))
    expect(await screen.findByRole('button', { name: 'Show completed (2)' })).toBeInTheDocument()
    expect(screen.queryByText('Book boiler service')).not.toBeInTheDocument()
  })

  it('Show completed reveals ticked tasks and allows unticking', async () => {
    const user = userEvent.setup()
    renderHome()
    await user.click(await screen.findByRole('button', { name: 'Show completed (1)' }))
    expect(await screen.findByText('Old chore')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide completed' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Mark Old chore not done' }))
    expect(await screen.findByRole('button', { name: 'Complete Old chore' })).toBeInTheDocument()
  })

  it('tapping task text opens the item sheet; Open list targets the list when it is local', async () => {
    const user = userEvent.setup()
    renderHome()
    await user.click(await screen.findByText('Book boiler service'))
    const dlg = within(screen.getByRole('dialog'))
    expect(dlg.getByRole('textbox', { name: 'Text' })).toHaveValue('Book boiler service')
    expect(dlg.getByRole('link', { name: 'Open list' })).toHaveAttribute('href', `/list/${TODO}`)
    await user.click(dlg.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('a task from a hidden list opens a note-only sheet with no Open list link', async () => {
    const user = userEvent.setup()
    renderHome()
    await user.click(await screen.findByText('Wrap the big box'))
    const dlg = within(screen.getByRole('dialog'))
    expect(dlg.getByRole('textbox', { name: 'Text' })).toBeDisabled()
    expect(dlg.getByRole('textbox', { name: 'Note' })).toBeEnabled()
    expect(dlg.queryByRole('link', { name: 'Open list' })).not.toBeInTheDocument()
    expect(dlg.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('FAB creates a new list and opens it', async () => {
    const user = userEvent.setup()
    listOps.createList.mockResolvedValue('new-id')
    renderHome()
    await user.click(await screen.findByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('menuitem', { name: 'New list' }))
    await user.type(screen.getByRole('textbox', { name: 'List name' }), 'Trip')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(listOps.createList).toHaveBeenCalledWith('Trip')
    expect(await screen.findByTestId('loc')).toHaveTextContent('/list/new-id')
  })

  it('FAB Add to To do navigates to the To do list', async () => {
    const user = userEvent.setup()
    renderHome()
    await user.click(await screen.findByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('menuitem', { name: 'Add to To do' }))
    expect(await screen.findByTestId('loc')).toHaveTextContent(`/list/${TODO}`)
  })

  it('shows an offline message when creating a list fails offline', async () => {
    const user = userEvent.setup()
    listOps.createList.mockRejectedValue(new Error('offline'))
    renderHome()
    await user.click(await screen.findByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('menuitem', { name: 'New list' }))
    await user.type(screen.getByRole('textbox', { name: 'List name' }), 'Trip')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(await screen.findByText("You're offline. New lists need a connection.")).toBeInTheDocument()
  })

  it('Sign out calls signOut', async () => {
    const user = userEvent.setup()
    renderHome()
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(session.signOut).toHaveBeenCalled()
  })
})
