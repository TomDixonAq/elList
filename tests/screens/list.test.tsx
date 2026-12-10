import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
const listOps = vi.hoisted(() => ({ renameList: vi.fn(), setListShared: vi.fn(), deleteList: vi.fn() }))
vi.mock('../../src/data/listOps', () => listOps)

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { ListScreen } from '../../src/screens/ListScreen'
import { SheetHost } from '../../src/app/SheetHost'
import { useKeyboardInset } from '../../src/app/useKeyboardInset'
import { Toasts } from '../../src/components/Toasts'
import { resetToastsForTests } from '../../src/components/toastStore'
import type { Item, List } from '../../src/domain/types'
import { addDays, todayLocal } from '../../src/domain/dates'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const SHOP = '00000000-0000-4000-8000-000000000001'
const TODO = '00000000-0000-4000-8000-000000000002'
const MINE = 'dddddddd-0000-4000-8000-000000000004'
const PRIV = 'eeeeeeee-0000-4000-8000-000000000005'
const THEIRS = 'ffffffff-0000-4000-8000-000000000006'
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
  id, list_id: MINE, text, assignee_id: null, due_date: null, repeat: null, repeat_assign: 'same', note: null,
  completed_at: null, completed_by: null, created_by: A, created_at: `2026-01-01T00:00:0${id.length}Z`,
  updated_at: 't', deleted_at: null, ...over,
})

function Where() {
  const l = useLocation()
  return <p data-testid="loc" data-state={JSON.stringify(l.state)}>{l.pathname}</p>
}
function GoBack() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(-1)}>history back</button>
}
function renderAt(entries: Array<string | { pathname: string; state?: unknown }>) {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <Routes>
        <Route path="/list/:id" element={<><ListScreen /><SheetHost /><Where /><GoBack /><Toasts /></>} />
        <Route path="/list/:id/settings" element={<Navigate to={`/list/${MINE}`} replace />} />
        <Route path="*" element={<><Where /><GoBack /></>} />
      </Routes>
    </MemoryRouter>,
  )
}

const setOnline = (v: boolean) => Object.defineProperty(navigator, 'onLine', { value: v, configurable: true })

beforeEach(async () => {
  vi.clearAllMocks()
  resetToastsForTests()
  setOnline(true)
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.status = { online: true, pending: 0, syncing: false }
  engine.subscribe.mockReturnValue(() => {})
  engine.syncNow.mockResolvedValue(undefined)
  listOps.renameList.mockResolvedValue(undefined)
  listOps.setListShared.mockResolvedValue(undefined)
  listOps.deleteList.mockResolvedValue(undefined)
  setEngineForTests(engine as unknown as SyncEngine)
  await db.meta.put({ key: 'userId', value: A })
  await db.profiles.bulkPut([{ id: A, display_name: 'Sam' }, { id: B, display_name: 'Alex' }])
  await db.lists.bulkPut([
    list(SHOP, 'Shopping', { is_household: true }),
    list(TODO, 'To do', { is_household: true }),
    list(MINE, 'Gift ideas', { owner_id: A, is_shared: true }),
    list(PRIV, 'Secrets', { owner_id: A, is_shared: false }),
    list(THEIRS, 'Alex list', { owner_id: B, is_shared: true }),
  ])
  await db.items.bulkPut([
    item('i1', 'Wrap paper'),
    item('i2', 'Ribbon', { created_at: '2026-01-02T00:00:00Z' }),
    item('i3', 'Old gift', { completed_at: '2026-01-03T00:00:00Z' }),
    item('i5', 'Older gift', { completed_at: '2026-01-02T00:00:00Z' }),
    item('i6', 'Alex job', { list_id: THEIRS }),
    item('i4', 'From partner', { list_id: HIDDEN, assignee_id: A, note: 'hello' }),
  ])
})

describe('ListScreen header', () => {
  it.each([
    [MINE, 'Gift ideas', 'Shared with Alex · 2 open'],
    [PRIV, 'Secrets', 'Private · 0 open'],
    [TODO, 'To do', 'For the house · 0 open'],
    [THEIRS, 'Alex list', "Alex's list · 1 open"],
  ])('shows the name and subtitle for %s', async (id, name, sub) => {
    renderAt([`/list/${id}`])
    expect(await screen.findByRole('heading', { level: 1, name })).toBeInTheDocument()
    expect(screen.getByText(sub)).toBeInTheDocument()
  })

  it('shows a fallback for a list that is not available', async () => {
    renderAt([`/list/${HIDDEN}`])
    expect(await screen.findByText("This list isn't available.")).toBeInTheDocument()
  })

  it('with no due dates, lists open items in the order they were added', async () => {
    renderAt([`/list/${MINE}`])
    await screen.findByText('Wrap paper')
    const rows = screen.getAllByRole('listitem').map((r) => r.textContent)
    expect(rows[0]).toContain('Wrap paper')
    expect(rows[1]).toContain('Ribbon')
  })

  it('lists open items by due date, soonest first, with undated ones at the bottom', async () => {
    const today = todayLocal()
    await db.items.bulkPut([
      item('d1', 'Next week', { due_date: addDays(today, 7), created_at: '2026-01-03T00:00:00Z' }),
      item('d2', 'Overdue', { due_date: addDays(today, -2), created_at: '2026-01-04T00:00:00Z' }),
      item('d3', 'Tomorrow', { due_date: addDays(today, 1), created_at: '2026-01-05T00:00:00Z' }),
    ])
    renderAt([`/list/${MINE}`])
    await screen.findByText('Next week')
    const names = screen.getAllByRole('listitem').map((r) => r.textContent ?? '')
    const order = ['Overdue', 'Tomorrow', 'Next week', 'Wrap paper', 'Ribbon'].map((t) => names.findIndex((n) => n.includes(t)))
    expect(order).toEqual([0, 1, 2, 3, 4])
  })
})

describe('back', () => {
  it('goes to the previous screen and reads "Lists" by default', async () => {
    const user = userEvent.setup()
    renderAt(['/prev', `/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'Back to Lists' }))
    expect(screen.getByTestId('loc')).toHaveTextContent('/prev')
  })

  it('reads "Today" when opened with state from today', async () => {
    renderAt(['/', { pathname: `/list/${MINE}`, state: { from: 'today' } }])
    expect(await screen.findByRole('button', { name: 'Back to Today' })).toBeInTheDocument()
  })

  it('goes to /lists when the list was opened directly', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'Back to Lists' }))
    expect(screen.getByTestId('loc')).toHaveTextContent('/lists')
  })

  it('from a list with an item sheet open closes the sheet and stays on the list', async () => {
    const user = userEvent.setup()
    renderAt(['/lists', `/list/${MINE}`])
    await user.click(await screen.findByText('Wrap paper'))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'history back' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('loc')).toHaveTextContent(`/list/${MINE}`)
    expect(screen.getByRole('heading', { level: 1, name: 'Gift ideas' })).toBeInTheDocument()
  })
})

describe('the ⋯ menu', () => {
  const menuItems = () => screen.getAllByRole('menuitem').map((m) => m.textContent)

  it("offers the owner Rename, Make private, Delete list…", async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    expect(menuItems()).toEqual(['Rename', 'Make private', 'Delete list…'])
  })

  it('offers Make shared on a private list', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${PRIV}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    expect(menuItems()).toEqual(['Rename', 'Make shared', 'Delete list…'])
  })

  it('offers Rename only on a household list', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${TODO}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    expect(menuItems()).toEqual(['Rename'])
  })

  it("has no ⋯ button on the partner's shared list", async () => {
    renderAt([`/list/${THEIRS}`])
    await screen.findByRole('heading', { level: 1, name: 'Alex list' })
    expect(screen.queryByRole('button', { name: 'List actions' })).not.toBeInTheDocument()
  })

  it('closes on Escape and on an outside tap', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'List actions' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()
    await user.click(screen.getByRole('heading', { level: 1 }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('Rename turns the title into a field; Enter saves via renameList', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const field = screen.getByRole('textbox', { name: 'List name' })
    expect(field).toHaveValue('Gift ideas')
    expect(field).toHaveFocus()
    await user.clear(field)
    await user.type(field, 'Presents{Enter}')
    await waitFor(() => expect(listOps.renameList).toHaveBeenCalledWith(MINE, 'Presents'))
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'List name' })).not.toBeInTheDocument())
  })

  it('Cancel restores the title without saving', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    await user.type(screen.getByRole('textbox', { name: 'List name' }), 'xyz')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Gift ideas' })).toBeInTheDocument()
    expect(listOps.renameList).not.toHaveBeenCalled()
  })

  it('Make private calls setListShared(id, false)', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Make private' }))
    await waitFor(() => expect(listOps.setListShared).toHaveBeenCalledWith(MINE, false))
  })

  it('Delete list… asks first; confirming deletes and goes to /lists', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }))
    const dlg = within(await screen.findByRole('dialog'))
    expect(dlg.getByRole('heading', { name: "Delete 'Gift ideas'?" })).toBeInTheDocument()
    expect(listOps.deleteList).not.toHaveBeenCalled()
    await user.click(dlg.getByRole('button', { name: 'Delete list' }))
    await waitFor(() => expect(listOps.deleteList).toHaveBeenCalledWith(MINE))
    await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/lists'))
  })

  it('cancelling the delete confirm does nothing', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(listOps.deleteList).not.toHaveBeenCalled()
    expect(screen.getByTestId('loc')).toHaveTextContent(`/list/${MINE}`)
  })

  it('shows a toast when the change fails', async () => {
    const user = userEvent.setup()
    listOps.setListShared.mockRejectedValue(new Error('boom'))
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Make private' }))
    expect(await screen.findByText("Couldn't change that. Try again.")).toBeInTheDocument()
  })

  it('offline, the actions are disabled with "Needs a connection"', async () => {
    const user = userEvent.setup()
    setOnline(false)
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    for (const m of screen.getAllByRole('menuitem')) expect(m).toBeDisabled()
    expect(screen.getAllByText('Needs a connection').length).toBeGreaterThan(0)
  })
})

describe('delete confirm and history', () => {
  it('back with the delete confirm open closes it and stays on the list', async () => {
    const user = userEvent.setup()
    renderAt(['/lists', `/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'history back', hidden: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('loc')).toHaveTextContent(`/list/${MINE}`)
    expect(listOps.deleteList).not.toHaveBeenCalled()
  })

  it('the confirm entry is marked as opened in the app, so a reload goes back to the list', async () => {
    const user = userEvent.setup()
    renderAt(['/lists', `/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }))
    await screen.findByRole('dialog')
    expect(JSON.parse(screen.getByTestId('loc').dataset.state!)).toMatchObject({ confirm: 'deleteList', opened: true })
  })

  it('deleting a list opened from Lists lands on Lists, and one back leaves Lists', async () => {
    const user = userEvent.setup()
    renderAt(['/start', '/lists', `/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete list' }))
    await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/lists'))
    await user.click(screen.getByRole('button', { name: 'history back' }))
    expect(screen.getByTestId('loc')).toHaveTextContent('/start')
  })

  it('deleting a list opened from Today lands on Lists, and one back goes to Today', async () => {
    const user = userEvent.setup()
    renderAt(['/', { pathname: `/list/${MINE}`, state: { from: 'today' } }])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete list' }))
    await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/lists'))
    await user.click(screen.getByRole('button', { name: 'history back' }))
    expect(screen.getByTestId('loc').textContent).toBe('/')
  })

  it('deleting a list opened directly lands on Lists with nothing behind it', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete list' }))
    await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/lists'))
    await user.click(screen.getByRole('button', { name: 'history back' }))
    expect(screen.getByTestId('loc')).toHaveTextContent('/lists')
  })

  it('Cancel on the confirm goes back one entry', async () => {
    const user = userEvent.setup()
    renderAt(['/lists', `/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete list…' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('loc')).toHaveTextContent(`/list/${MINE}`)
    await user.click(screen.getByRole('button', { name: 'Back to Lists' }))
    expect(screen.getByTestId('loc')).toHaveTextContent('/lists')
  })

  it('keeps the Today back label while an item sheet is open', async () => {
    const user = userEvent.setup()
    renderAt(['/', { pathname: `/list/${MINE}`, state: { from: 'today' } }])
    await user.click(await screen.findByText('Wrap paper'))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to Today', hidden: true })).toBeInTheDocument()
  })

  it('the rename field is limited to 80 characters', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: 'List actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    expect(screen.getByRole('textbox', { name: 'List name' })).toHaveAttribute('maxlength', '80')
  })

  it('pressing the send button does not take focus from the field', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.type(await screen.findByRole('textbox', { name: 'Add to Gift ideas' }), 'x')
    const send = screen.getByRole('button', { name: 'Add' })
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    send.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
  })
})

describe('n done', () => {
  it('does not appear when nothing is ticked', async () => {
    renderAt([`/list/${PRIV}`])
    await screen.findByRole('heading', { level: 1, name: 'Secrets' })
    expect(screen.queryByRole('button', { name: /done/ })).not.toBeInTheDocument()
  })

  it('reveals the ticked items, newest first', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.click(await screen.findByRole('button', { name: /2 done/ }))
    const rows = screen.getAllByRole('listitem').map((r) => r.textContent ?? '')
    const iNew = rows.findIndex((t) => t.includes('Old gift'))
    const iOld = rows.findIndex((t) => t.includes('Older gift'))
    expect(iNew).toBeGreaterThan(-1)
    expect(iNew).toBeLessThan(iOld)
    expect(screen.getByRole('button', { name: 'Mark Old gift not done' })).toBeInTheDocument()
  })
})

describe('add bar', () => {
  it('says "Add to <list>", adds on Enter, clears and keeps focus', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    const input = await screen.findByRole('textbox', { name: 'Add to Gift ideas' })
    expect(input).toHaveAttribute('placeholder', 'Add to Gift ideas')
    await user.type(input, 'Milk{Enter}')
    await waitFor(() => expect(input).toHaveValue(''))
    expect(input).toHaveFocus()
    const milk = (await db.items.toArray()).filter((i) => i.text === 'Milk')
    expect(milk).toHaveLength(1)
    expect(milk[0].list_id).toBe(MINE)
    expect(await screen.findByText('Milk')).toBeInTheDocument()
  })

  it('ignores whitespace-only text', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    const input = await screen.findByRole('textbox', { name: 'Add to Gift ideas' })
    const before = await db.items.count()
    await user.type(input, '   {Enter}')
    expect(await db.items.count()).toBe(before)
  })

  it('the send button adds too', async () => {
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    const input = await screen.findByRole('textbox', { name: 'Add to Gift ideas' })
    await user.type(input, 'Tape')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(async () => expect((await db.items.toArray()).filter((i) => i.text === 'Tape')).toHaveLength(1))
    expect(input).toHaveValue('')
    expect(input).toHaveFocus()
  })

  it('scrolls the new item into view and highlights it, so it never lands out of sight', async () => {
    const scrolled: Element[] = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this)
    }
    try {
      const user = userEvent.setup()
      renderAt([`/list/${MINE}`])
      const input = await screen.findByRole('textbox', { name: 'Add to Gift ideas' })
      await user.type(input, 'Candles{Enter}')
      const row = (await screen.findByText('Candles')).closest('li') as HTMLElement
      await waitFor(() => expect(scrolled).toContain(row))
      expect(row).toHaveClass('just-added')
      expect(input).toHaveFocus()
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })
})

describe('routes', () => {
  it('/list/:id/settings redirects to the list', async () => {
    renderAt([`/list/${MINE}/settings`])
    expect(await screen.findByRole('heading', { level: 1, name: 'Gift ideas' })).toBeInTheDocument()
    expect(screen.getByTestId('loc')).toHaveTextContent(`/list/${MINE}`)
  })
})

describe('useKeyboardInset', () => {
  it('measures from the page height when the browser shrinks innerHeight with the keyboard (Chrome)', () => {
    const vv = { height: 500, offsetTop: 0, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true })
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 800, configurable: true })
    const { unmount } = renderHook(() => useKeyboardInset())
    expect(document.documentElement.style.getPropertyValue('--kb')).toBe('300px')
    unmount()
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 0, configurable: true })
    Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true })
  })

  it('sets --kb from visualViewport and clears it on unmount', () => {
    const listeners: Record<string, () => void> = {}
    const vv = {
      height: 500,
      offsetTop: 0,
      addEventListener: vi.fn((t: string, f: () => void) => { listeners[t] = f }),
      removeEventListener: vi.fn(),
    }
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
    const { unmount } = renderHook(() => useKeyboardInset())
    expect(document.documentElement.style.getPropertyValue('--kb')).toBe('300px')
    expect(document.documentElement.hasAttribute('data-kb')).toBe(true)
    vv.height = 800
    listeners.resize()
    expect(document.documentElement.style.getPropertyValue('--kb')).toBe('0px')
    expect(document.documentElement.hasAttribute('data-kb')).toBe(false)
    unmount()
    expect(vv.removeEventListener).toHaveBeenCalled()
    expect(document.documentElement.style.getPropertyValue('--kb')).toBe('')
    Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true })
  })
})

describe('tags', () => {
  const heads = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent)

  it('with no tags the list has no group headings', async () => {
    renderAt([`/list/${MINE}`])
    await screen.findByText('Wrap paper')
    expect(heads()).toEqual([])
  })

  it('groups open items under their tags, A to Z, each by due date, untagged last under Other', async () => {
    const today = todayLocal()
    await db.items.bulkPut([
      item('g1', 'Bread', { tag: 'Bakery', created_at: '2026-01-05T00:00:00Z' }),
      item('g2', 'Milk', { tag: 'dairy', created_at: '2026-01-06T00:00:00Z' }),
      item('g3', 'Rolls', { tag: 'bakery', due_date: addDays(today, 1), created_at: '2026-01-07T00:00:00Z' }),
    ])
    renderAt([`/list/${MINE}`])
    await screen.findByText('Rolls')
    expect(heads()).toEqual(['Bakery', 'dairy', 'Other'])
    const names = (label: string) =>
      [...screen.getByRole('region', { name: label }).querySelectorAll('.trow-text')].map((t) => t.textContent)
    expect(names('Bakery')).toEqual(['Rolls', 'Bread'])
    expect(names('dairy')).toEqual(['Milk'])
    expect(names('Other')).toEqual(['Wrap paper', 'Ribbon'])
  })

  it('adding something already tagged on this list gives the new one the same tag', async () => {
    await db.items.put(item('g4', 'Milk', { tag: 'Dairy', completed_at: '2026-01-03T00:00:00Z' }))
    const user = userEvent.setup()
    renderAt([`/list/${MINE}`])
    await user.type(await screen.findByRole('textbox', { name: 'Add to Gift ideas' }), ' milk {Enter}')
    await waitFor(async () => {
      const added = (await db.items.toArray()).find((i) => i.id !== 'g4' && i.text === 'milk')
      expect(added?.tag).toBe('Dairy')
    })
  })
})
