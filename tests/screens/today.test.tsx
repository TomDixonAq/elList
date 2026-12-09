import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('../../src/data/listOps', () => ({ createList: vi.fn(), renameList: vi.fn(), setListShared: vi.fn(), deleteList: vi.fn(), updateProfile: vi.fn() }))
vi.mock('../../src/auth/useSession', () => ({ signOut: vi.fn() }))

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { Today } from '../../src/screens/Today'
import { BottomBar } from '../../src/components/BottomBar'
import { SheetHost } from '../../src/app/SheetHost'
import { useToday } from '../../src/app/useToday'
import { toDateString, todayLocal } from '../../src/domain/dates'
import type { Item, List } from '../../src/domain/types'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const TODO = '00000000-0000-4000-8000-000000000002'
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
const addDays = (n: number): string => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return toDateString(d)
}

function Where() {
  const l = useLocation()
  return <p data-testid="loc">{l.pathname}|{JSON.stringify(l.state)}</p>
}
function renderToday() {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<><Today /><BottomBar /><SheetHost /><Where /></>} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

async function seed(items: Item[]) {
  await db.items.bulkPut(items)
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
    list('l-mine', 'Gift ideas', { owner_id: A, is_shared: false }),
    list('l-theirs', 'Surprise', { owner_id: B, is_shared: false }),
  ])
})

afterEach(() => {
  vi.useRealTimers()
})

const headings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)

describe('Today', () => {
  it('greets me by name with the date', async () => {
    renderToday()
    expect(await screen.findByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening), Sam$/ })).toBeInTheDocument()
    const d = new Date()
    expect(screen.getByText(new RegExp(`\\b${d.getDate()}\\b`))).toBeInTheDocument()
  })

  it('shows Me and Everyone, starting on Me, and remembers the choice', async () => {
    const user = userEvent.setup()
    const first = renderToday()
    expect(await screen.findByRole('radio', { name: 'Me' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Everyone' })).not.toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Everyone' }))
    expect(localStorage.getItem('ellist.todayView')).toBe('everyone')
    first.unmount()
    renderToday()
    expect(await screen.findByRole('radio', { name: 'Everyone' })).toBeChecked()
  })

  it('Me shows Overdue, Today, Coming up and Any time with counts, in that order', async () => {
    await seed([
      item('i1', 'Anytime job', { assignee_id: A }),
      item('i2', 'Soon job', { assignee_id: A, due_date: addDays(3) }),
      item('i3', 'Bins out', { due_date: addDays(-1) }),
      item('i4', 'Late one', { assignee_id: A, due_date: addDays(-2) }),
      item('i5', 'Now job', { assignee_id: A, due_date: todayLocal() }),
    ])
    renderToday()
    await screen.findByText('Now job')
    expect(headings()).toEqual(['Lists', 'Overdue 2', 'Today 1', 'Coming up 1', 'Any time 1'])
    expect(within(screen.getByRole('region', { name: 'Overdue' })).getByText('Yesterday')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Overdue' })).getByText('2 days late')).toBeInTheDocument()
  })

  it('sections with no items are left out', async () => {
    await seed([item('i1', 'Now job', { assignee_id: A, due_date: todayLocal() })])
    renderToday()
    await screen.findByText('Now job')
    expect(headings()).toEqual(['Lists', 'Today 1'])
  })

  it('Everyone shows the explanation line and leaves out my private-list items', async () => {
    const user = userEvent.setup()
    await seed([
      item('i1', 'Shared job', { assignee_id: B, due_date: todayLocal() }),
      item('i2', 'My secret', { assignee_id: A, list_id: 'l-mine', due_date: todayLocal() }),
      item('i3', 'Handed over', { assignee_id: B, list_id: 'l-mine' }),
    ])
    renderToday()
    await screen.findByText('My secret')
    await user.click(screen.getByRole('radio', { name: 'Everyone' }))
    expect(screen.getByText('Jobs on shared lists, for both of you. Private lists stay out.')).toBeInTheDocument()
    expect(screen.getByText('Shared job')).toBeInTheDocument()
    expect(screen.getByText('Handed over')).toBeInTheDocument()
    expect(screen.queryByText('My secret')).not.toBeInTheDocument()
  })

  it('the explanation line is there in both views, so switching does not move the page', async () => {
    const user = userEvent.setup()
    await seed([item('i1', 'Shared job', { assignee_id: B, due_date: todayLocal() })])
    renderToday()
    await screen.findByRole('heading', { name: 'Lists' })
    const note = () => document.querySelector('.today-note')
    expect(note()).toHaveTextContent('Jobs for you, plus dated jobs for anyone.')
    await user.click(screen.getByRole('radio', { name: 'Everyone' }))
    expect(note()).toHaveTextContent('Jobs on shared lists, for both of you. Private lists stay out.')
    await user.click(screen.getByRole('radio', { name: 'Me' }))
    expect(note()).toHaveTextContent('Jobs for you, plus dated jobs for anyone.')
  })

  it('an item from the partner\'s private list says "From Alex" (both views)', async () => {
    const user = userEvent.setup()
    await seed([item('i1', 'Pick up parcel', { assignee_id: A, list_id: HIDDEN, due_date: todayLocal() })])
    renderToday()
    const row = (await screen.findByText('Pick up parcel')).closest('li') as HTMLElement
    expect(row).toHaveTextContent('From Alex')
    expect(row).not.toHaveTextContent('To do')
    await user.click(screen.getByRole('radio', { name: 'Everyone' }))
    expect(screen.getByText('Pick up parcel').closest('li')).toHaveTextContent('From Alex')
  })

  it('"n later" reveals later items and becomes "Show less"', async () => {
    const user = userEvent.setup()
    await seed([
      item('i1', 'Soon job', { assignee_id: A, due_date: addDays(2) }),
      item('i2', 'Far job', { assignee_id: A, due_date: addDays(30) }),
    ])
    renderToday()
    await screen.findByText('Soon job')
    expect(screen.queryByText('Far job')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '1 later' }))
    expect(screen.getByText('Far job')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show less' }))
    expect(screen.queryByText('Far job')).not.toBeInTheDocument()
  })

  it('Done today (1) is collapsed; opening it shows the ticked item, which can be unticked', async () => {
    const user = userEvent.setup()
    await seed([
      item('i1', 'Old chore', { assignee_id: A, completed_at: new Date().toISOString(), completed_by: A }),
      item('i2', 'Open chore', { assignee_id: A }),
    ])
    renderToday()
    await screen.findByText('Open chore')
    expect(screen.queryByText('Old chore')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Done today (1)' }))
    expect(screen.getByText('Old chore')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Mark Old chore not done' }))
    expect(await screen.findByRole('button', { name: 'Complete Old chore' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Done today/ })).not.toBeInTheDocument()
  })

  it('ticking an item moves it to Done today', async () => {
    const user = userEvent.setup()
    await seed([item('i1', 'Open chore', { assignee_id: A })])
    renderToday()
    await user.click(await screen.findByRole('button', { name: 'Complete Open chore' }))
    expect(await screen.findByRole('button', { name: 'Done today (1)' })).toBeInTheDocument()
  })

  it('with nothing for me it shows a calm empty state', async () => {
    renderToday()
    expect(await screen.findByText('Nothing for you today')).toBeInTheDocument()
  })

  it('with only far-off items, the empty state shows the next one and reaches the rest through "n later"', async () => {
    const user = userEvent.setup()
    await seed([
      item('i1', 'Far job', { assignee_id: A, due_date: addDays(30) }),
      item('i2', 'Farther job', { assignee_id: A, due_date: addDays(40) }),
    ])
    renderToday()
    expect(await screen.findByText('Nothing for you today')).toBeInTheDocument()
    expect(screen.getByText('Far job')).toBeInTheDocument()
    expect(screen.queryByText('Farther job')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '1 later' }))
    expect(screen.getByText('Farther job')).toBeInTheDocument()
    expect(screen.getAllByText('Far job')).toHaveLength(1)
  })

  it('Everyone with nothing says "Nothing for either of you today"', async () => {
    const user = userEvent.setup()
    renderToday()
    await user.click(await screen.findByRole('radio', { name: 'Everyone' }))
    expect(screen.getByText('Nothing for either of you today')).toBeInTheDocument()
  })

  it('an item due today and one in 30 days: "1 later" reveals the far one', async () => {
    const user = userEvent.setup()
    await seed([
      item('i1', 'Now job', { assignee_id: A, due_date: todayLocal() }),
      item('i2', 'Far job', { assignee_id: A, due_date: addDays(30) }),
    ])
    renderToday()
    await screen.findByText('Now job')
    expect(screen.queryByText('Far job')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '1 later' }))
    expect(screen.getByText('Far job')).toBeInTheDocument()
  })

  it('renders nothing like an empty state, name or "?" before the data has loaded', async () => {
    await seed([item('i1', 'Now job', { assignee_id: A, due_date: todayLocal() })])
    renderToday()
    expect(screen.queryByText('Nothing for you today')).not.toBeInTheDocument()
    expect(screen.queryByText('?')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
    expect(await screen.findByText('Now job')).toBeInTheDocument()
    expect(screen.queryByText('Nothing for you today')).not.toBeInTheDocument()
  })

  it('tapping an item opens the item sheet', async () => {
    const user = userEvent.setup()
    await seed([item('i1', 'Book boiler service', { assignee_id: A, due_date: todayLocal() })])
    renderToday()
    await user.click(await screen.findByText('Book boiler service'))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Item' })).toHaveValue('Book boiler service')
  })

  it('my initial opens the You sheet', async () => {
    const user = userEvent.setup()
    renderToday()
    const btn = await screen.findByRole('button', { name: 'You: settings and sign out' })
    expect(btn).toHaveTextContent('S')
    await user.click(btn)
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it("when the day changes and the page becomes visible, today's item moves to Overdue", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 10, 22, 0, 0))
    await seed([item('i1', 'Bins out', { assignee_id: A, due_date: '2026-06-10' })])
    renderToday()
    await screen.findByText('Bins out')
    expect(headings()).toEqual(['Lists', 'Today 1'])
    vi.setSystemTime(new Date(2026, 5, 11, 8, 0, 0))
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(headings()).toEqual(['Lists', 'Overdue 1'])
    expect(screen.getByText('Yesterday')).toBeInTheDocument()
  })
})

describe('useToday', () => {
  it('rolls over at the next local midnight on its own', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 5, 10, 23, 59, 30))
    const { result } = renderHook(() => useToday())
    expect(result.current).toBe('2026-06-10')
    act(() => {
      vi.advanceTimersByTime(40_000)
    })
    expect(result.current).toBe('2026-06-11')
  })
})

describe('Bottom bar', () => {
  it('shows Today as current; + opens the add sheet state; Lists links to /lists', async () => {
    const user = userEvent.setup()
    renderToday()
    const today = await screen.findByRole('link', { name: 'Today' })
    expect(today).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Lists' })).toHaveAttribute('href', '/lists')
    expect(screen.getByRole('link', { name: 'Lists' })).not.toHaveAttribute('aria-current')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByTestId('loc')).toHaveTextContent('"sheet":"add"')
  })
})

describe('lists strip', () => {
  const SHOP = '00000000-0000-4000-8000-000000000001'
  beforeEach(async () => {
    await db.lists.bulkPut([
      list(SHOP, 'Shopping', { is_household: true }),
      list('l-garden', 'Garden', { owner_id: B, is_shared: true }),
    ])
    await seed([item('milk', 'Milk', { list_id: SHOP }), item('late', 'Bins out', { due_date: addDays(-1) })])
  })

  const strip = async () => screen.findByRole('region', { name: 'Lists' })

  it('sits above the sections, with every list in order and a New list tile at the end', async () => {
    renderToday()
    const region = await strip()
    expect(headings()[0]).toBe('Lists')
    expect(within(region).getAllByRole('listitem').map((li) => li.querySelector('.strip-name')?.textContent)).toEqual(['Shopping', 'To do', 'Gift ideas', 'Garden', 'New list'])
    expect(within(region).queryByText('Surprise')).toBeNull()
  })

  it('tiles show their counts; the partner’s lists are named for them; private lists show a lock', async () => {
    renderToday()
    const region = await strip()
    expect(within(region).getByRole('button', { name: /Shopping/ })).toHaveTextContent('1 to get')
    expect(within(region).getByRole('button', { name: /To do/ })).toHaveTextContent('1 open · 1 overdue')
    expect(within(region).getByRole('button', { name: /Garden/ })).toHaveTextContent("Alex's · 0 open")
    expect(within(within(region).getByRole('button', { name: /Gift ideas/ })).getByRole('img', { name: 'Private' })).toBeInTheDocument()
  })

  it('a tile opens its list with Today as the way back', async () => {
    renderToday()
    await userEvent.click(within(await strip()).getByRole('button', { name: /Garden/ }))
    expect(screen.getByTestId('loc')).toHaveTextContent('/list/l-garden|{"from":"today"}')
  })

  it('See all opens the Lists tab', async () => {
    renderToday()
    await userEvent.click(within(await strip()).getByRole('link', { name: 'See all lists' }))
    expect(screen.getByTestId('loc')).toHaveTextContent('/lists|')
  })

  it('New list opens the New list sheet', async () => {
    renderToday()
    await userEvent.click(within(await strip()).getByRole('button', { name: 'New list' }))
    expect(await screen.findByRole('dialog', { name: 'New list' })).toBeInTheDocument()
  })

  it('shows in Everyone too, and above the empty state on a quiet day', async () => {
    await db.items.clear()
    renderToday()
    await strip()
    const quiet = screen.getByText('Nothing for you today')
    expect(screen.getByRole('region', { name: 'Lists' }).compareDocumentPosition(quiet) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(screen.getByRole('radio', { name: 'Everyone' }))
    const quietBoth = screen.getByText('Nothing for either of you today')
    expect(screen.getByRole('region', { name: 'Lists' }).compareDocumentPosition(quietBoth) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('with no partner yet there are no partner tiles', async () => {
    await db.profiles.delete(B)
    renderToday()
    const region = await strip()
    expect(within(region).queryByText('Garden')).toBeNull()
    expect(within(region).getByRole('button', { name: 'New list' })).toBeInTheDocument()
  })

  it('a partner without a display name is "Your partner"', async () => {
    await db.profiles.put({ id: B, display_name: null })
    renderToday()
    expect(within(await strip()).getByRole('button', { name: /Garden/ })).toHaveTextContent("Your partner's · 0 open")
  })
})
