import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
const mutations = vi.hoisted(() => ({ addItem: vi.fn() }))
vi.mock('../../src/data/mutations', async (orig) => ({ ...(await orig<object>()), addItem: mutations.addItem }))

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { AddSheet } from '../../src/components/AddSheet'
import { resetToastsForTests } from '../../src/components/toastStore'
import { Toasts } from '../../src/components/Toasts'
import { nextSaturday, parseDate, toDateString, todayLocal } from '../../src/domain/dates'
import type { List } from '../../src/domain/types'

const ME = 'aaaaaaaa-0000-4000-8000-000000000001'
const ALEX = 'bbbbbbbb-0000-4000-8000-000000000002'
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

function renderSheet(onClose = vi.fn()) {
  return render(
    <MemoryRouter>
      <AddSheet onClose={onClose} />
      <Toasts />
    </MemoryRouter>,
  )
}

const tomorrow = () => {
  const d = parseDate(todayLocal())
  d.setUTCDate(d.getUTCDate() + 1)
  return toDateString(d)
}
const pressed = (name: string | RegExp) => screen.getByRole('button', { name })

async function ready() {
  const sheet = await screen.findByRole('dialog', { name: 'Add' })
  return sheet
}

beforeEach(async () => {
  vi.clearAllMocks()
  mutations.addItem.mockResolvedValue('new-id')
  resetToastsForTests()
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.subscribe.mockReturnValue(() => {})
  engine.syncNow.mockResolvedValue(undefined)
  setEngineForTests(engine as unknown as SyncEngine)
  await db.meta.put({ key: 'userId', value: ME })
  await db.profiles.bulkPut([{ id: ME, display_name: 'Sam' }, { id: ALEX, display_name: 'Alex' }])
  await db.lists.bulkPut([
    list(SHOP, 'Shopping', { is_household: true }),
    list(TODO, 'To do', { is_household: true }),
    list('l-mine', 'Gift ideas', { owner_id: ME, is_shared: false }),
    list('l-ours', 'Holiday', { owner_id: ME, is_shared: true }),
    list('l-theirs-shared', 'Garden', { owner_id: ALEX, is_shared: true }),
    list('l-gone', 'Old', { owner_id: ME, deleted_at: 't' }),
  ])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('AddSheet', () => {
  it('opens with the text field focused, To do selected, Anyone selected and no date', async () => {
    renderSheet()
    await ready()
    expect(screen.getByRole('textbox', { name: 'What needs doing?' })).toHaveFocus()
    expect(pressed('To do')).toHaveAttribute('aria-pressed', 'true')
    expect(pressed('Shopping')).toHaveAttribute('aria-pressed', 'false')
    expect(pressed('Anyone')).toHaveAttribute('aria-pressed', 'true')
    for (const w of ['Today', 'Tomorrow', 'Saturday', 'Pick']) expect(pressed(w)).toHaveAttribute('aria-pressed', 'false')
  })

  it('lists household lists first, then mine (padlock on private), then the partner\'s shared lists', async () => {
    renderSheet()
    await ready()
    const group = screen.getByRole('group', { name: 'List' })
    const names = within(group).getAllByRole('button').map((b) => b.textContent)
    expect(names).toEqual(['Shopping', 'To do', 'Gift ideas', 'Holiday', 'Garden'])
    expect(group.querySelectorAll('svg')).toHaveLength(1)
    expect(pressed('Gift ideas').querySelector('svg')).not.toBeNull()
  })

  it('When offers Today, Tomorrow, Saturday and Pick; on a Saturday it reads Next Saturday', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 12, 10, 0, 0)) // a Saturday
    renderSheet()
    await ready()
    expect(pressed('Next Saturday')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Saturday' })).toBeNull()
  })

  it('reads Saturday on other days, and tapping the selected day clears it', async () => {
    const user = userEvent.setup()
    renderSheet()
    await ready()
    await user.click(pressed('Saturday'))
    expect(pressed('Saturday')).toHaveAttribute('aria-pressed', 'true')
    await user.click(pressed('Saturday'))
    expect(pressed('Saturday')).toHaveAttribute('aria-pressed', 'false')
  })

  it('Pick sets the date from the date input', async () => {
    const user = userEvent.setup()
    renderSheet()
    await ready()
    fireEvent.change(screen.getByLabelText('Pick a date'), { target: { value: '2027-03-04' } })
    expect(pressed(/Pick|Thu 4 Mar/)).toHaveAttribute('aria-pressed', 'true')
    await user.type(screen.getByRole('textbox', { name: 'What needs doing?' }), 'Book dentist')
    await user.click(pressed('Add to To do'))
    expect(mutations.addItem).toHaveBeenCalledWith(expect.objectContaining({ dueDate: '2027-03-04' }))
  })

  it('Who offers Anyone, Me and Alex; no partner option without a partner profile', async () => {
    const { unmount } = renderSheet()
    await ready()
    const who = screen.getByRole('group', { name: 'Who' })
    expect(within(who).getAllByRole('button').map((b) => b.textContent)).toEqual(['Anyone', 'Me', 'Alex'])
    unmount()
    await db.profiles.delete(ALEX)
    renderSheet()
    await ready()
    await waitFor(() =>
      expect(within(screen.getByRole('group', { name: 'Who' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Anyone', 'Me']),
    )
  })

  it('a partner without a display name is "Your partner" on the Who buttons', async () => {
    await db.profiles.put({ id: ALEX, display_name: null })
    renderSheet()
    await ready()
    await waitFor(() =>
      expect(within(screen.getByRole('group', { name: 'Who' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Anyone', 'Me', 'Your partner']),
    )
  })

  it('Repeat expands to Never…Yearly; choosing Weekly with no date sets today', async () => {
    const user = userEvent.setup()
    renderSheet()
    await ready()
    expect(screen.queryByRole('group', { name: 'Repeat' })).toBeNull()
    await user.click(screen.getByRole('button', { name: /Repeat/ }))
    const group = screen.getByRole('group', { name: 'Repeat' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Never', 'Daily', 'Weekly', 'Fortnightly', 'Monthly', 'Yearly',
    ])
    await user.click(within(group).getByRole('button', { name: 'Weekly' }))
    expect(pressed('Today')).toHaveAttribute('aria-pressed', 'true')
    await user.type(screen.getByRole('textbox', { name: 'What needs doing?' }), 'Bins')
    await user.click(pressed('Add to To do'))
    expect(mutations.addItem).toHaveBeenCalledWith(expect.objectContaining({ repeat: 'weekly', dueDate: todayLocal() }))
  })

  it('Next time appears only with a repeat and a person, defaulting to the same person', async () => {
    const user = userEvent.setup()
    renderSheet()
    await ready()
    await user.click(screen.getByRole('button', { name: /Repeat/ }))
    await user.click(pressed('Weekly'))
    expect(screen.queryByRole('radiogroup', { name: 'Next time' })).toBeNull()
    await user.click(pressed('Alex'))
    const next = screen.getByRole('radiogroup', { name: 'Next time' })
    expect(within(next).getByRole('radio', { name: 'Alex again' })).toHaveAttribute('aria-checked', 'true')
    await user.click(within(next).getByRole('radio', { name: 'Anyone' }))
    await user.type(screen.getByRole('textbox', { name: 'What needs doing?' }), 'Bins')
    await user.click(pressed('Add to To do'))
    expect(mutations.addItem).toHaveBeenCalledWith(expect.objectContaining({ assigneeId: ALEX, repeatAssign: 'anyone' }))
    await user.click(pressed('Anyone'))
    expect(screen.queryByRole('radiogroup', { name: 'Next time' })).toBeNull()
  })

  it('Add is disabled until there is text, and the button names the list', async () => {
    const user = userEvent.setup()
    renderSheet()
    await ready()
    expect(pressed('Add to To do')).toBeDisabled()
    await user.click(pressed('Shopping'))
    expect(pressed('Add to Shopping')).toBeDisabled()
    await user.type(screen.getByRole('textbox', { name: 'What needs doing?' }), '  ')
    expect(pressed('Add to Shopping')).toBeDisabled()
    await user.type(screen.getByRole('textbox', { name: 'What needs doing?' }), 'Milk')
    expect(pressed('Add to Shopping')).toBeEnabled()
  })

  it('Add calls addItem with exactly the chosen list, text, assignee, date, repeat and repeat-assign', async () => {
    const user = userEvent.setup()
    renderSheet()
    await ready()
    await user.click(pressed('Holiday'))
    await user.click(pressed('Me'))
    await user.click(pressed('Tomorrow'))
    await user.click(screen.getByRole('button', { name: /Repeat/ }))
    await user.click(pressed('Monthly'))
    await user.type(screen.getByRole('textbox', { name: 'What needs doing?' }), '  Pay rent ')
    await user.click(pressed('Add to Holiday'))
    expect(mutations.addItem).toHaveBeenCalledTimes(1)
    expect(mutations.addItem).toHaveBeenCalledWith({
      listId: 'l-ours', text: 'Pay rent', assigneeId: ME, dueDate: tomorrow(), repeat: 'monthly', repeatAssign: 'same',
    })
  })

  it('Saturday sends the coming Saturday and a plain add sends no extras', async () => {
    const user = userEvent.setup()
    renderSheet()
    await ready()
    await user.type(screen.getByRole('textbox', { name: 'What needs doing?' }), 'Milk{Enter}')
    expect(mutations.addItem).toHaveBeenCalledWith({
      listId: TODO, text: 'Milk', assigneeId: null, dueDate: null, repeat: null, repeatAssign: 'same',
    })
    await user.click(pressed(nextSaturday(todayLocal()).label))
    await user.type(screen.getByRole('textbox', { name: 'What needs doing?' }), 'Walk')
    await user.click(pressed('Add to To do'))
    expect(mutations.addItem).toHaveBeenLastCalledWith(expect.objectContaining({ dueDate: nextSaturday(todayLocal()).date }))
  })

  it('after adding: text clears, the list stays, the other choices reset, the field keeps focus, and "Added to To do" shows', async () => {
    const user = userEvent.setup()
    renderSheet()
    await ready()
    await user.click(pressed('Shopping'))
    await user.click(pressed('Me'))
    await user.click(pressed('Today'))
    const field = screen.getByRole('textbox', { name: 'What needs doing?' })
    await user.type(field, 'Milk')
    await user.click(pressed('Add to Shopping'))
    expect(await screen.findByText('Added to Shopping')).toBeInTheDocument()
    expect(field).toHaveValue('')
    expect(field).toHaveFocus()
    expect(pressed('Shopping')).toHaveAttribute('aria-pressed', 'true')
    expect(pressed('Anyone')).toHaveAttribute('aria-pressed', 'true')
    expect(pressed('Today')).toHaveAttribute('aria-pressed', 'false')
  })

  it('shows a notice and keeps the text when the add fails', async () => {
    mutations.addItem.mockRejectedValueOnce(new Error('boom'))
    const user = userEvent.setup()
    renderSheet()
    await ready()
    await user.type(screen.getByRole('textbox', { name: 'What needs doing?' }), 'Milk{Enter}')
    expect(await screen.findByText("Couldn't add that. Try again.")).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'What needs doing?' })).toHaveValue('Milk')
    act(() => resetToastsForTests())
  })
})
