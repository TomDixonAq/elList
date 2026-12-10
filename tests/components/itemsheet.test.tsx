import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
const mutations = vi.hoisted(() => ({ patchItem: vi.fn(), uncompleteItem: vi.fn() }))
vi.mock('../../src/data/mutations', async (orig) => {
  const real = await orig<typeof import('../../src/data/mutations')>()
  mutations.patchItem.mockImplementation(real.patchItem)
  mutations.uncompleteItem.mockImplementation(real.uncompleteItem)
  return { ...real, patchItem: mutations.patchItem, uncompleteItem: mutations.uncompleteItem }
})

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { ItemSheet } from '../../src/components/ItemSheet'
import { SheetHost } from '../../src/app/SheetHost'
import { useSheets } from '../../src/app/sheets'
import { resetToastsForTests } from '../../src/components/toastStore'
import { Toasts } from '../../src/components/Toasts'
import { nextSaturday, parseDate, toDateString, todayLocal } from '../../src/domain/dates'
import type { Item, List } from '../../src/domain/types'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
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

const tomorrow = () => {
  const d = parseDate(todayLocal())
  d.setUTCDate(d.getUTCDate() + 1)
  return toDateString(d)
}

function Probe() {
  const loc = useLocation()
  const type = useNavigationType()
  return <div data-testid="probe">{`${loc.pathname}|${type}|${JSON.stringify(loc.state)}`}</div>
}

function renderSheet(id: string, onClose = vi.fn(), path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<ItemSheet itemId={id} onClose={onClose} />} />
      </Routes>
      <Probe />
      <Toasts />
    </MemoryRouter>,
  )
  return onClose
}

/** The sheet really goes away when it closes (onClose unmounts it), as in the app. */
function Closable({ id }: { id: string }) {
  const [open, setOpen] = useState(true)
  return open ? <ItemSheet itemId={id} onClose={() => setOpen(false)} /> : <p>closed</p>
}
function renderClosable(id: string) {
  render(
    <MemoryRouter>
      <Closable id={id} />
    </MemoryRouter>,
  )
}

/** The item sheet hosted in history, closed with the back gesture. */
function Opener({ id }: { id: string }) {
  const sheets = useSheets()
  const navigate = useNavigate()
  return (
    <>
      <button type="button" onClick={() => sheets.open({ sheet: 'item', id })}>open</button>
      <button type="button" onClick={() => navigate(-1)}>history back</button>
    </>
  )
}

const dialog = async () => within(await screen.findByRole('dialog', { name: 'Item details' }))
const stored = async (id: string) => (await db.items.get(id))!

beforeEach(async () => {
  vi.clearAllMocks()
  resetToastsForTests()
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.subscribe.mockReturnValue(() => {})
  engine.syncNow.mockResolvedValue(undefined)
  setEngineForTests(engine as unknown as SyncEngine)
  await db.meta.put({ key: 'userId', value: A })
  await db.profiles.bulkPut([{ id: A, display_name: 'Sam' }, { id: B, display_name: 'Alex' }])
  await db.lists.bulkPut([list(MINE, 'House jobs', { owner_id: A, is_shared: true })])
  await db.items.bulkPut([
    item('i1', 'Wrap paper'),
    item('i2', 'Hoover stairs', { due_date: '2030-01-05', repeat: 'weekly', assignee_id: B }),
    item('i3', 'Done thing', { completed_at: '2026-01-02T00:00:00Z', completed_by: A }),
    item('i4', 'From partner', { list_id: HIDDEN, assignee_id: A, note: 'hello', created_by: B, due_date: '2030-01-05', repeat: 'daily' }),
  ])
})

describe('ItemSheet', () => {
  it('shows the text large and "In House jobs · added by you"', async () => {
    renderSheet('i1')
    const dlg = await dialog()
    expect(dlg.getByRole('textbox', { name: 'Item' })).toHaveValue('Wrap paper')
    expect(dlg.getByText(/^In /).closest('p')).toHaveTextContent('In House jobs · added by you')
  })

  it('for an item whose list is not stored: "From Alex"', async () => {
    renderSheet('i4')
    const dlg = await dialog()
    expect(dlg.getByText('From Alex')).toBeInTheDocument()
    expect(dlg.queryByText(/^In /)).not.toBeInTheDocument()
    expect(dlg.queryByRole('link')).not.toBeInTheDocument()
  })

  it('the list name is a link that opens the list, passing { from: "today" } when opened from Today', async () => {
    const user = userEvent.setup()
    renderSheet('i1', vi.fn(), '/')
    const link = (await dialog()).getByRole('link', { name: 'House jobs' })
    expect(link).toHaveAttribute('href', `/list/${MINE}`)
    await user.click(link)
    expect(screen.getByTestId('probe')).toHaveTextContent(`/list/${MINE}|REPLACE|{"from":"today"}`)
  })

  it('opening the list from anywhere else replaces the entry without a from', async () => {
    const user = userEvent.setup()
    renderSheet('i1', vi.fn(), '/lists')
    await user.click((await dialog()).getByRole('link', { name: 'House jobs' }))
    expect(screen.getByTestId('probe')).toHaveTextContent(`/list/${MINE}|REPLACE|null`)
  })

  it('on its own list the list name is plain text, not a link', async () => {
    renderSheet('i1', vi.fn(), `/list/${MINE}`)
    const dlg = await dialog()
    expect(dlg.getByText(/^In /).closest('p')).toHaveTextContent('In House jobs · added by you')
    expect(dlg.queryByRole('link')).not.toBeInTheDocument()
  })

  it('a partner without a display name is "Your partner" on a button and "your partner" mid-sentence', async () => {
    await db.profiles.put({ id: B, display_name: null })
    await db.items.put(item('i9', 'Mow lawn', { created_by: B, assignee_id: B, repeat: 'weekly', due_date: '2030-01-05' }))
    renderSheet('i9')
    const dlg = await dialog()
    expect(dlg.getByText(/^In /).closest('p')).toHaveTextContent('In House jobs · added by your partner')
    expect(within(dlg.getByRole('group', { name: 'Who' })).getByRole('button', { name: 'Your partner' })).toHaveAttribute('aria-pressed', 'true')
    expect(dlg.getByRole('radio', { name: 'Your partner again' })).toBeInTheDocument()
  })

  it('the large tick completes the item with an Undo toast and closes the sheet', async () => {
    const user = userEvent.setup()
    const onClose = renderSheet('i1')
    await user.click((await dialog()).getByRole('button', { name: 'Complete Wrap paper' }))
    await waitFor(async () => expect((await stored('i1')).completed_at).not.toBeNull())
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Done: Wrap paper')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await stored('i1')).completed_at).toBeNull())
  })

  it('a failed Undo says so in a toast', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    await user.click((await dialog()).getByRole('button', { name: 'Complete Wrap paper' }))
    await screen.findByText('Done: Wrap paper')
    mutations.uncompleteItem.mockRejectedValueOnce(new Error('nope'))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText("Couldn't undo that.")).toBeInTheDocument()
  })

  it('on a ticked item the tick unticks and the sheet stays open', async () => {
    const user = userEvent.setup()
    const onClose = renderSheet('i3')
    await user.click((await dialog()).getByRole('button', { name: 'Mark Done thing not done' }))
    await waitFor(async () => expect((await stored('i3')).completed_at).toBeNull())
    expect(onClose).not.toHaveBeenCalled()
  })

  it('text saves on blur and on Enter, not while typing; empty text restores the old text', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    const field = (await dialog()).getByRole('textbox', { name: 'Item' })
    await user.clear(field)
    await user.type(field, 'Wrap paper roll')
    expect((await stored('i1')).text).toBe('Wrap paper')
    await user.tab()
    await waitFor(async () => expect((await stored('i1')).text).toBe('Wrap paper roll'))

    await user.click(field)
    await user.type(field, ' 2{Enter}')
    await waitFor(async () => expect((await stored('i1')).text).toBe('Wrap paper roll 2'))
    expect(mutations.patchItem).toHaveBeenCalledTimes(2)

    await user.clear(field)
    await user.tab()
    expect(field).toHaveValue('Wrap paper roll 2')
    expect((await stored('i1')).text).toBe('Wrap paper roll 2')
  })

  it('Who buttons save assignee_id (Anyone → null, Me → me, Alex → partner)', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    const who = within((await dialog()).getByRole('group', { name: 'Who' }))
    expect(who.getByRole('button', { name: 'Anyone' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(who.getByRole('button', { name: 'Me' }))
    await waitFor(async () => expect((await stored('i1')).assignee_id).toBe(A))
    expect(who.getByRole('button', { name: 'Me' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(who.getByRole('button', { name: 'Alex' }))
    await waitFor(async () => expect((await stored('i1')).assignee_id).toBe(B))
    await user.click(who.getByRole('button', { name: 'Anyone' }))
    await waitFor(async () => expect((await stored('i1')).assignee_id).toBeNull())
  })

  it('without a date, When offers Today, Tomorrow, Saturday, Pick and saves the chosen day', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    const when = within((await dialog()).getByRole('group', { name: 'When' }))
    const sat = nextSaturday(todayLocal())
    for (const n of ['Today', 'Tomorrow', sat.label, 'Pick']) expect(when.getByRole('button', { name: n })).toBeInTheDocument()
    await user.click(when.getByRole('button', { name: 'Tomorrow' }))
    await waitFor(async () => expect((await stored('i1')).due_date).toBe(tomorrow()))
  })

  it('Pick opens the date input, and a picked date is saved', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    const dlg = await dialog()
    const input = dlg.getByLabelText('Pick a date')
    const show = vi.fn()
    ;(input as HTMLInputElement).showPicker = show
    await user.click(dlg.getByRole('button', { name: 'Pick' }))
    expect(show).toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '2030-02-03' } })
    await waitFor(async () => expect((await stored('i1')).due_date).toBe('2030-02-03'))
  })

  it('with a date, When shows a date pill and a clear ×; clearing also clears the repeat', async () => {
    const user = userEvent.setup()
    renderSheet('i2')
    const dlg = await dialog()
    expect(dlg.getByRole('button', { name: 'Sat 5 Jan' })).toBeInTheDocument()
    expect(dlg.queryByRole('button', { name: 'Tomorrow' })).not.toBeInTheDocument()
    await user.click(dlg.getByRole('button', { name: 'Clear date' }))
    await waitFor(async () => {
      const s = await stored('i2')
      expect(s.due_date).toBeNull()
      expect(s.repeat).toBeNull()
    })
    expect(await dlg.findByRole('button', { name: 'Tomorrow' })).toBeInTheDocument()
  })

  it('Repeat offers Never, Daily, Weekly and More… revealing Fortnightly, Monthly, Yearly', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    const dlg = await dialog()
    const rep = within(dlg.getByRole('group', { name: 'Repeat' }))
    for (const n of ['Never', 'Daily', 'Weekly', 'More…']) expect(rep.getByRole('button', { name: n })).toBeInTheDocument()
    for (const n of ['Fortnightly', 'Monthly', 'Yearly']) expect(dlg.queryByRole('button', { name: n })).not.toBeInTheDocument()
    await user.click(rep.getByRole('button', { name: 'More…' }))
    await user.click(dlg.getByRole('button', { name: 'Monthly' }))
    // no date: choosing a repeat sets today
    await waitFor(async () => {
      const s = await stored('i1')
      expect(s.repeat).toBe('monthly')
      expect(s.due_date).toBe(todayLocal())
    })
  })

  it('choosing Never clears the repeat and keeps the date', async () => {
    const user = userEvent.setup()
    renderSheet('i2')
    const rep = within((await dialog()).getByRole('group', { name: 'Repeat' }))
    expect(rep.getByRole('button', { name: 'Weekly' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(rep.getByRole('button', { name: 'Never' }))
    await waitFor(async () => expect((await stored('i2')).repeat).toBeNull())
    expect((await stored('i2')).due_date).toBe('2030-01-05')
  })

  it('Next time shows only with a repeat and a person and saves repeat_assign', async () => {
    const user = userEvent.setup()
    renderSheet('i2')
    const dlg = await dialog()
    const next = within(dlg.getByRole('radiogroup', { name: 'Next time' }))
    expect(next.getByRole('radio', { name: 'Alex again' })).toHaveAttribute('aria-checked', 'true')
    await user.click(next.getByRole('radio', { name: 'Anyone' }))
    await waitFor(async () => expect((await stored('i2')).repeat_assign).toBe('anyone'))
    await user.click(within(dlg.getByRole('group', { name: 'Who' })).getByRole('button', { name: 'Anyone' }))
    await waitFor(() => expect(dlg.queryByRole('radiogroup', { name: 'Next time' })).not.toBeInTheDocument())
  })

  it('Next time is hidden without a repeat', async () => {
    renderSheet('i1')
    await dialog()
    expect(screen.queryByRole('radiogroup', { name: 'Next time' })).not.toBeInTheDocument()
  })

  it('note saves on blur', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    const note = (await dialog()).getByRole('textbox', { name: 'Note' })
    await user.type(note, 'Use the red one')
    expect((await stored('i1')).note).toBeNull()
    await user.tab()
    await waitFor(async () => expect((await stored('i1')).note).toBe('Use the red one'))
  })

  it('note saves trimmed', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    const note = (await dialog()).getByRole('textbox', { name: 'Note' })
    await user.type(note, '  Use the red one  ')
    await user.tab()
    await waitFor(() => expect(mutations.patchItem).toHaveBeenCalledWith('i1', { note: 'Use the red one' }))
  })

  it('a note typed and closed with Escape (no blur) is still saved', async () => {
    const user = userEvent.setup()
    renderClosable('i1')
    await user.type((await dialog()).getByRole('textbox', { name: 'Note' }), 'Use the red one')
    await user.keyboard('{Escape}')
    expect(await screen.findByText('closed')).toBeInTheDocument()
    await waitFor(() => expect(mutations.patchItem).toHaveBeenCalledWith('i1', { note: 'Use the red one' }))
    await waitFor(async () => expect((await stored('i1')).note).toBe('Use the red one'))
  })

  it('text typed and closed with the back gesture (no blur) is still saved', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <Opener id="i1" />
        <SheetHost />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: 'open' }))
    const field = (await dialog()).getByRole('textbox', { name: 'Item' })
    await user.clear(field)
    await user.type(field, ' Gift wrap ')
    // fireEvent, not user.click: a real back gesture doesn't move focus, so no blur.
    fireEvent.click(screen.getByRole('button', { name: 'history back', hidden: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(mutations.patchItem).toHaveBeenCalledWith('i1', { text: 'Gift wrap' }))
    await waitFor(async () => expect((await stored('i1')).text).toBe('Gift wrap'))
  })

  it('closing after a blur has saved does not save the same change again', async () => {
    const user = userEvent.setup()
    renderClosable('i1')
    const dlg = await dialog()
    await user.type(dlg.getByRole('textbox', { name: 'Note' }), 'Use the red one')
    await user.click(dlg.getByRole('button', { name: 'Done' }))
    expect(await screen.findByText('closed')).toBeInTheDocument()
    await waitFor(async () => expect((await stored('i1')).note).toBe('Use the red one'))
    expect(mutations.patchItem).toHaveBeenCalledTimes(1)
  })

  it('emptied text closed without a blur keeps the old text', async () => {
    const user = userEvent.setup()
    renderClosable('i1')
    await user.clear((await dialog()).getByRole('textbox', { name: 'Item' }))
    await user.keyboard('{Escape}')
    expect(await screen.findByText('closed')).toBeInTheDocument()
    expect(mutations.patchItem).not.toHaveBeenCalled()
    expect((await stored('i1')).text).toBe('Wrap paper')
  })

  it('a failed save shows "Couldn\'t save that change."', async () => {
    const user = userEvent.setup()
    mutations.patchItem.mockRejectedValueOnce(new Error('nope'))
    renderSheet('i1')
    await user.click(within((await dialog()).getByRole('group', { name: 'Who' })).getByRole('button', { name: 'Me' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save that change.")
  })

  it('Delete asks in a confirm sheet, then deletes and closes', async () => {
    const user = userEvent.setup()
    const onClose = renderSheet('i1')
    await user.click((await dialog()).getByRole('button', { name: 'Delete' }))
    const confirm = within(await screen.findByRole('dialog', { name: /Delete/ }))
    expect(confirm.getByText('It will be removed from House jobs.')).toBeInTheDocument()
    expect((await stored('i1')).deleted_at).toBeNull()
    await user.click(confirm.getByRole('button', { name: 'Delete' }))
    await waitFor(async () => expect((await stored('i1')).deleted_at).not.toBeNull())
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('cancel keeps it', async () => {
    const user = userEvent.setup()
    const onClose = renderSheet('i1')
    await user.click((await dialog()).getByRole('button', { name: 'Delete' }))
    const confirm = within(await screen.findByRole('dialog', { name: /Delete/ }))
    await user.click(confirm.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: /Delete/ })).not.toBeInTheDocument()
    expect((await stored('i1')).deleted_at).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Done closes', async () => {
    const user = userEvent.setup()
    const onClose = renderSheet('i1')
    await user.click((await dialog()).getByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('tapping the backdrop closes', async () => {
    const user = userEvent.setup()
    const onClose = renderSheet('i1')
    await dialog()
    await user.click(screen.getByTestId('sheet-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('partner-private item: only the tick and note are editable; other rows are plain text; no Delete', async () => {
    const user = userEvent.setup()
    const onClose = renderSheet('i4')
    const dlg = await dialog()
    expect(dlg.getByText('From Alex')).toBeInTheDocument()
    // plain text, not controls
    expect(dlg.queryByRole('textbox', { name: 'Item' })).not.toBeInTheDocument()
    expect(dlg.getByRole('heading', { name: 'From partner' })).toBeInTheDocument()
    expect(dlg.queryByRole('group')).not.toBeInTheDocument()
    expect(dlg.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(dlg.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    expect(dlg.queryByRole('button', { name: 'Clear date' })).not.toBeInTheDocument()
    expect(dlg.getByText('You')).toBeInTheDocument()
    expect(dlg.getByText('Daily')).toBeInTheDocument()
    // the note is editable
    const note = dlg.getByRole('textbox', { name: 'Note' })
    expect(note).toBeEnabled()
    await user.type(note, '!')
    await user.tab()
    await waitFor(async () => expect((await stored('i4')).note).toBe('hello!'))
    // so is the tick
    await user.click(dlg.getByRole('button', { name: 'Complete From partner' }))
    await waitFor(async () => expect((await stored('i4')).completed_at).not.toBeNull())
    expect(onClose).toHaveBeenCalled()
  })
})

describe('ItemSheet tag', () => {
  beforeEach(async () => {
    await db.items.bulkPut([
      item('t1', 'Bread', { tag: 'Bakery' }),
      item('t2', 'Milk', { tag: 'Dairy', completed_at: '2026-01-02T00:00:00Z' }),
      item('t3', 'Elsewhere', { list_id: HIDDEN, tag: 'Garage' }),
    ])
  })

  it("offers the list's tags, and none is chosen on an untagged item", async () => {
    renderSheet('i1')
    const group = (await dialog()).getByRole('group', { name: 'Tag' })
    const chips = within(group).getAllByRole('button').map((b) => b.textContent)
    expect(chips).toEqual(['Bakery', 'Dairy', '+ New'])
    expect(within(group).getByRole('button', { name: 'Bakery' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('tapping a tag sets it, and tapping it again clears it', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    const dlg = await dialog()
    await user.click(dlg.getByRole('button', { name: 'Bakery' }))
    await waitFor(async () => expect((await stored('i1')).tag).toBe('Bakery'))
    await waitFor(() => expect(dlg.getByRole('button', { name: 'Bakery' })).toHaveAttribute('aria-pressed', 'true'))
    await user.click(dlg.getByRole('button', { name: 'Bakery' }))
    await waitFor(async () => expect((await stored('i1')).tag).toBeNull())
  })

  it('+ New takes a typed tag, spelt the way the list already spells it', async () => {
    const user = userEvent.setup()
    renderSheet('i1')
    const dlg = await dialog()
    await user.click(dlg.getByRole('button', { name: '+ New' }))
    await user.type(dlg.getByRole('textbox', { name: 'New tag' }), '  dairy {Enter}')
    await waitFor(async () => expect((await stored('i1')).tag).toBe('Dairy'))
    expect(dlg.queryByRole('textbox', { name: 'New tag' })).not.toBeInTheDocument()

    await user.click(dlg.getByRole('button', { name: '+ New' }))
    await user.type(dlg.getByRole('textbox', { name: 'New tag' }), 'Living Room{Enter}')
    await waitFor(async () => expect((await stored('i1')).tag).toBe('Living Room'))
  })

  it('a blank new tag, or Escape, changes nothing', async () => {
    const user = userEvent.setup()
    renderSheet('t1')
    const dlg = await dialog()
    await user.click(dlg.getByRole('button', { name: '+ New' }))
    await user.type(dlg.getByRole('textbox', { name: 'New tag' }), '   {Enter}')
    await user.click(dlg.getByRole('button', { name: '+ New' }))
    await user.type(dlg.getByRole('textbox', { name: 'New tag' }), 'Oops{Escape}')
    expect(dlg.queryByRole('textbox', { name: 'New tag' })).not.toBeInTheDocument()
    expect((await stored('t1')).tag).toBe('Bakery')
  })

  it("on the partner's private list, an assigned item shows its tag but it can't be changed", async () => {
    await db.items.update('i4', { tag: 'Garage' })
    renderSheet('i4')
    const dlg = await dialog()
    expect(dlg.queryByRole('group', { name: 'Tag' })).not.toBeInTheDocument()
    expect(dlg.getByText('Garage')).toBeInTheDocument()
  })
})
