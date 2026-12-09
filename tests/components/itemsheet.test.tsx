import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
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

beforeEach(async () => {
  vi.clearAllMocks()
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.subscribe.mockReturnValue(() => {})
  engine.syncNow.mockResolvedValue(undefined)
  setEngineForTests(engine as unknown as SyncEngine)
  await db.meta.put({ key: 'userId', value: A })
  await db.profiles.bulkPut([{ id: A, display_name: 'Sam' }, { id: B, display_name: 'Alex' }])
  await db.lists.bulkPut([list(MINE, 'Gift ideas', { owner_id: A, is_shared: true })])
  await db.items.bulkPut([
    item('i1', 'Wrap paper'),
    item('i4', 'From partner', { list_id: HIDDEN, assignee_id: A, note: 'hello' }),
  ])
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
