import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
const listOps = vi.hoisted(() => ({ renameList: vi.fn(), setListShared: vi.fn(), deleteList: vi.fn() }))
vi.mock('../../src/data/listOps', () => listOps)

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { ListScreen } from '../../src/screens/ListScreen'
import { ListSettings } from '../../src/screens/ListSettings'
import type { Item, List } from '../../src/domain/types'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const TODO = '00000000-0000-4000-8000-000000000002'
const MINE = 'dddddddd-0000-4000-8000-000000000004'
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
  return <p data-testid="loc">{useLocation().pathname}</p>
}
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/list/:id" element={<ListScreen />} />
        <Route path="/list/:id/settings" element={<ListSettings />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.subscribe.mockReturnValue(() => {})
  engine.syncNow.mockResolvedValue(undefined)
  setEngineForTests(engine as unknown as SyncEngine)
  await db.meta.put({ key: 'userId', value: A })
  await db.profiles.bulkPut([{ id: A, display_name: 'Sam' }, { id: B, display_name: 'Ellis' }])
  await db.lists.bulkPut([
    list(TODO, 'To do', { is_household: true }),
    list(MINE, 'Gift ideas', { owner_id: A, is_shared: true }),
    list('theirs', 'Ellis list', { owner_id: B }),
  ])
  await db.items.bulkPut([
    item('i1', 'Wrap paper'),
    item('i2', 'Ribbon', { created_at: '2026-01-02T00:00:00Z' }),
    item('i3', 'Old gift', { completed_at: '2026-01-03T00:00:00Z' }),
    item('i4', 'From partner', { list_id: HIDDEN, assignee_id: A, note: 'hello' }),
  ])
})

describe('ListScreen', () => {
  it('shows the list name, open items in order, and Show completed', async () => {
    renderAt(`/list/${MINE}`)
    expect(await screen.findByRole('heading', { name: 'Gift ideas' })).toBeInTheDocument()
    const rows = screen.getAllByRole('listitem').map((r) => r.textContent)
    expect(rows[0]).toContain('Wrap paper')
    expect(rows[1]).toContain('Ribbon')
    expect(screen.getByRole('button', { name: 'Show completed (1)' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/')
  })

  it('shows a fallback for a list that is not available', async () => {
    renderAt(`/list/${HIDDEN}`)
    expect(await screen.findByText("This list isn't available.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
  })

  it('shows the settings cog for the owner and on household lists, not on a partner list', async () => {
    renderAt(`/list/${TODO}`)
    expect(await screen.findByRole('link', { name: 'List settings' })).toHaveAttribute('href', `/list/${TODO}/settings`)
  })

  it('hides the settings cog on a list the partner owns', async () => {
    renderAt('/list/theirs')
    await screen.findByRole('heading', { name: 'Ellis list' })
    expect(screen.queryByRole('link', { name: 'List settings' })).not.toBeInTheDocument()
  })

  it('autofocuses quick add', async () => {
    renderAt(`/list/${TODO}`)
    expect(await screen.findByRole('textbox', { name: 'Add an item' })).toHaveFocus()
  })
})

describe('QuickAdd', () => {
  it('adds on Enter, clears, and keeps focus', async () => {
    const user = userEvent.setup()
    renderAt(`/list/${MINE}`)
    const input = await screen.findByRole('textbox', { name: 'Add an item' })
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
    renderAt(`/list/${MINE}`)
    const input = await screen.findByRole('textbox', { name: 'Add an item' })
    const before = await db.items.count()
    await user.type(input, '   {Enter}')
    expect(await db.items.count()).toBe(before)
  })
})

describe('ItemSheet', () => {
  const open = async (user: ReturnType<typeof userEvent.setup>, text: string) => {
    await user.click(await screen.findByText(text))
    return screen.getByRole('dialog')
  }

  it('saves text on blur only, and the note on blur', async () => {
    const user = userEvent.setup()
    renderAt(`/list/${MINE}`)
    const dlg = within(await open(user, 'Wrap paper'))
    const text = dlg.getByRole('textbox', { name: 'Text' })
    await user.clear(text)
    await user.type(text, 'Wrap paper roll')
    expect((await db.items.get('i1'))!.text).toBe('Wrap paper')
    await user.tab()
    expect((await db.items.get('i1'))!.text).toBe('Wrap paper roll')
    await user.type(dlg.getByRole('textbox', { name: 'Note' }), 'red one')
    await user.tab()
    expect((await db.items.get('i1'))!.note).toBe('red one')
  })

  it('saves text on Enter', async () => {
    const user = userEvent.setup()
    renderAt(`/list/${MINE}`)
    const dlg = within(await open(user, 'Wrap paper'))
    const text = dlg.getByRole('textbox', { name: 'Text' })
    await user.type(text, ' x{Enter}')
    expect((await db.items.get('i1'))!.text).toBe('Wrap paper x')
  })

  it('assignee options are You, the partner and Nobody, saved on change', async () => {
    const user = userEvent.setup()
    renderAt(`/list/${MINE}`)
    const dlg = within(await open(user, 'Wrap paper'))
    const sel = dlg.getByRole('combobox', { name: 'Assignee' })
    expect(within(sel).getAllByRole('option').map((o) => o.textContent)).toEqual(['Nobody', 'You', 'Ellis'])
    await user.selectOptions(sel, 'Ellis')
    expect((await db.items.get('i1'))!.assignee_id).toBe(B)
  })

  it('repeat is disabled without a due date; who-next appears only with repeat + assignee', async () => {
    const user = userEvent.setup()
    renderAt(`/list/${MINE}`)
    const dlg = within(await open(user, 'Wrap paper'))
    const repeat = dlg.getByRole('combobox', { name: 'Repeat' })
    expect(repeat).toBeDisabled()
    expect(within(repeat).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'None', 'Daily', 'Weekly', 'Fortnightly', 'Monthly', 'Yearly',
    ])
    await user.type(dlg.getByLabelText('Due date'), '2026-02-03')
    expect((await db.items.get('i1'))!.due_date).toBe('2026-02-03')
    await waitFor(() => expect(repeat).toBeEnabled())
    await user.selectOptions(repeat, 'Weekly')
    expect((await db.items.get('i1'))!.repeat).toBe('weekly')
    expect(dlg.queryByRole('combobox', { name: 'Who gets it next time' })).not.toBeInTheDocument()
    await user.selectOptions(dlg.getByRole('combobox', { name: 'Assignee' }), 'You')
    const next = await dlg.findByRole('combobox', { name: 'Who gets it next time' })
    expect(within(next).getAllByRole('option').map((o) => o.textContent)).toEqual(['Same person', 'Back to anyone'])
    await user.selectOptions(next, 'Back to anyone')
    expect((await db.items.get('i1'))!.repeat_assign).toBe('anyone')
  })

  it('Clear on the due date also clears the repeat', async () => {
    const user = userEvent.setup()
    await db.items.update('i1', { due_date: '2026-02-03', repeat: 'weekly' })
    renderAt(`/list/${MINE}`)
    const dlg = within(await open(user, 'Wrap paper'))
    await user.click(dlg.getByRole('button', { name: 'Clear' }))
    const saved = (await db.items.get('i1'))!
    expect(saved.due_date).toBeNull()
    expect(saved.repeat).toBeNull()
  })

  it('Delete confirms, deletes and closes', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderAt(`/list/${MINE}`)
    const dlg = within(await open(user, 'Wrap paper'))
    await user.click(dlg.getByRole('button', { name: 'Delete' }))
    expect(confirm).toHaveBeenCalledWith('Delete this item?')
    expect((await db.items.get('i1'))!.deleted_at).not.toBeNull()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('Delete does nothing when not confirmed', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderAt(`/list/${MINE}`)
    const dlg = within(await open(user, 'Wrap paper'))
    await user.click(dlg.getByRole('button', { name: 'Delete' }))
    expect((await db.items.get('i1'))!.deleted_at).toBeNull()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('closes with Done and on a backdrop tap', async () => {
    const user = userEvent.setup()
    renderAt(`/list/${MINE}`)
    const dlg = within(await open(user, 'Wrap paper'))
    await user.click(dlg.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await open(user, 'Wrap paper')
    await user.click(screen.getByTestId('sheet-backdrop'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('ItemSheet on a partner-private item', () => {
  it('only allows the note, hides Delete, and has no Open list link', async () => {
    const { ItemSheet } = await import('../../src/components/ItemSheet')
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <ItemSheet itemId="i4" onClose={() => {}} />
      </MemoryRouter>,
    )
    const dlg = within(await screen.findByRole('dialog'))
    expect(dlg.getByRole('textbox', { name: 'Text' })).toBeDisabled()
    expect(dlg.getByRole('combobox', { name: 'Assignee' })).toBeDisabled()
    expect(dlg.getByLabelText('Due date')).toBeDisabled()
    expect(dlg.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    expect(dlg.queryByRole('link', { name: 'Open list' })).not.toBeInTheDocument()
    const note = dlg.getByRole('textbox', { name: 'Note' })
    expect(note).toBeEnabled()
    await user.type(note, '!')
    await user.tab()
    expect((await db.items.get('i4'))!.note).toBe('hello!')
  })

  it('shows an Open list link when the list is local', async () => {
    const { ItemSheet } = await import('../../src/components/ItemSheet')
    render(
      <MemoryRouter>
        <ItemSheet itemId="i1" onClose={() => {}} />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('link', { name: 'Open list' })).toHaveAttribute('href', `/list/${MINE}`)
  })
})

describe('ListSettings', () => {
  const online = (v: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(v)

  it('owner can rename, toggle private and delete', async () => {
    const user = userEvent.setup()
    online(true)
    listOps.renameList.mockResolvedValue(undefined)
    listOps.setListShared.mockResolvedValue(undefined)
    listOps.deleteList.mockResolvedValue(undefined)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderAt(`/list/${MINE}/settings`)
    const name = await screen.findByRole('textbox', { name: 'List name' })
    await user.clear(name)
    await user.type(name, 'Presents')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(listOps.renameList).toHaveBeenCalledWith(MINE, 'Presents')
    await user.click(screen.getByRole('checkbox', { name: 'Private: only you can see this list' }))
    expect(listOps.setListShared).toHaveBeenCalledWith(MINE, false)
    await user.click(screen.getByRole('button', { name: 'Delete list' }))
    expect(confirm).toHaveBeenCalledWith("Delete 'Gift ideas' and everything on it?")
    expect(listOps.deleteList).toHaveBeenCalledWith(MINE)
    expect(await screen.findByTestId('loc')).toHaveTextContent('/')
  })

  it('does not delete when the confirmation is declined', async () => {
    const user = userEvent.setup()
    online(true)
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderAt(`/list/${MINE}/settings`)
    await user.click(await screen.findByRole('button', { name: 'Delete list' }))
    expect(listOps.deleteList).not.toHaveBeenCalled()
  })

  it('household list settings show rename but not privacy or delete', async () => {
    online(true)
    renderAt(`/list/${TODO}/settings`)
    expect(await screen.findByRole('textbox', { name: 'List name' })).toBeEnabled()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete list' })).not.toBeInTheDocument()
  })

  it('is disabled offline with the offline message', async () => {
    online(false)
    renderAt(`/list/${MINE}/settings`)
    expect(await screen.findByText("You're offline. List changes need a connection.")).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'List name' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Delete list' })).toBeDisabled()
  })

  it('shows the offline message when listOps throws offline', async () => {
    const user = userEvent.setup()
    online(true)
    listOps.renameList.mockRejectedValue(new Error('offline'))
    renderAt(`/list/${MINE}/settings`)
    await user.type(await screen.findByRole('textbox', { name: 'List name' }), 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText("You're offline. List changes need a connection.")).toBeInTheDocument()
  })

  it('shows a generic message for other errors', async () => {
    const user = userEvent.setup()
    online(true)
    listOps.renameList.mockRejectedValue(new Error('boom'))
    renderAt(`/list/${MINE}/settings`)
    await user.type(await screen.findByRole('textbox', { name: 'List name' }), 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument()
  })

  it('shows a fallback when the list is not available', async () => {
    online(true)
    renderAt(`/list/${HIDDEN}/settings`)
    expect(await screen.findByText("This list isn't available.")).toBeInTheDocument()
  })
})
