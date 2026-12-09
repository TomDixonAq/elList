import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'

vi.mock('../../src/lib/supabase', () => ({ supabase: {} }))
const mutations = vi.hoisted(() => ({ completeItem: vi.fn(), uncompleteItem: vi.fn() }))
vi.mock('../../src/data/mutations', () => mutations)

import { TaskRow } from '../../src/components/TaskRow'
import { Toasts } from '../../src/components/Toasts'
import { resetToastsForTests } from '../../src/components/toastStore'
import type { Item, List, Profile } from '../../src/domain/types'

const ME = 'me'
const PARTNER = 'partner'
const TODAY = '2026-12-09'
const profiles: Profile[] = [
  { id: ME, display_name: 'Sam' },
  { id: PARTNER, display_name: 'Alex' },
]
const lists = [{ id: 'l1', name: 'To do' }] as List[]

function item(id: string, text: string, over: Partial<Item> = {}): Item {
  return {
    id, list_id: 'l1', text, assignee_id: null, due_date: null, repeat: null, repeat_assign: 'same',
    note: null, completed_at: null, completed_by: null, created_by: ME,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', deleted_at: null,
    ...over,
  } as Item
}

type Props = Partial<React.ComponentProps<typeof TaskRow>>
function row(it: Item, props: Props = {}) {
  return (
    <ul>
      <TaskRow item={it} me={ME} profiles={profiles} lists={lists} today={TODAY} variant="me" onOpen={() => {}} {...props} />
    </ul>
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  mutations.completeItem.mockReset().mockResolvedValue(undefined)
  mutations.uncompleteItem.mockReset().mockResolvedValue(undefined)
  resetToastsForTests()
})
afterEach(() => {
  vi.useRealTimers()
  resetToastsForTests()
})

const tick = (text: string) => screen.getByRole('button', { name: `Complete ${text}` })
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(260) })

describe('TaskRow second line', () => {
  it('shows the list name', () => {
    render(row(item('1', 'Bins')))
    expect(screen.getByText('To do')).toBeInTheDocument()
  })

  it('shows "From Alex" and no list name when the list is not stored', () => {
    render(row(item('1', 'Bins', { list_id: 'hidden' })))
    expect(screen.getByText('From Alex')).toBeInTheDocument()
    expect(screen.queryByText('To do')).not.toBeInTheDocument()
  })

  it('shows "From your partner" when the partner has no display name', () => {
    render(row(item('1', 'Bins', { list_id: 'hidden' }), { profiles: [{ id: ME, display_name: 'Sam' }, { id: PARTNER, display_name: null }] as Profile[] }))
    expect(screen.getByText('From your partner')).toBeInTheDocument()
  })

  it('everyone variant adds who and the day, and an initial circle (dashed for Anyone)', () => {
    const { unmount } = render(row(item('1', 'Mine', { assignee_id: ME, due_date: '2026-12-10' }), { variant: 'everyone' }))
    expect(screen.getByText('· You')).toBeInTheDocument()
    expect(screen.getByText('· Tomorrow')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'You' })).toHaveTextContent('S')
    unmount()
    const r2 = render(row(item('2', 'Theirs', { assignee_id: PARTNER }), { variant: 'everyone' }))
    expect(screen.getByText('· Alex')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Alex' })).toHaveTextContent('A')
    r2.unmount()
    render(row(item('3', 'Open'), { variant: 'everyone' }))
    expect(screen.getByText('· Anyone')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Anyone' })).toHaveClass('anyone')
  })

  it('everyone variant names a partner without a display name "your partner"', () => {
    render(row(item('1', 'Theirs', { assignee_id: PARTNER }), { variant: 'everyone', profiles: [{ id: ME, display_name: 'Sam' }, { id: PARTNER, display_name: null }] as Profile[] }))
    expect(screen.getByText('· your partner')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'your partner' })).toHaveTextContent('?')
  })

  it('list variant shows the assignee initial only when assigned', () => {
    const { unmount } = render(row(item('1', 'Assigned', { assignee_id: PARTNER }), { variant: 'list' }))
    expect(screen.getByRole('img', { name: 'Alex' })).toHaveTextContent('A')
    expect(screen.queryByText('To do')).not.toBeInTheDocument()
    unmount()
    render(row(item('2', 'Nobody'), { variant: 'list' }))
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('list variant shows the due day, and overdue wording in the late colour, without a leading dot', () => {
    const { unmount } = render(row(item('1', 'Soon', { due_date: '2026-12-10' }), { variant: 'list' }))
    expect(screen.getByText('Tomorrow')).not.toHaveClass('late')
    unmount()
    render(row(item('2', 'Late', { due_date: '2026-12-06' }), { variant: 'list' }))
    expect(screen.getByText('3 days late')).toHaveClass('late')
  })

  it('me variant with showDate shows a date pill; without it, none', () => {
    const it = item('1', 'Soon', { due_date: '2026-12-10' })
    const { unmount } = render(row(it, { showDate: true }))
    expect(screen.getByText('Tomorrow')).toBeInTheDocument()
    unmount()
    render(row(it))
    expect(screen.queryByText('Tomorrow')).not.toBeInTheDocument()
  })

  it('overdue items say Yesterday / 3 days late instead of a date', () => {
    const { unmount } = render(row(item('1', 'A', { due_date: '2026-12-08' }), { showDate: true }))
    expect(screen.getByText('Yesterday')).toBeInTheDocument()
    unmount()
    render(row(item('2', 'B', { due_date: '2026-12-06' }), { variant: 'everyone' }))
    expect(screen.getByText('· 3 days late')).toBeInTheDocument()
  })

  it('repeating items show a repeat icon labelled "Repeats weekly"', () => {
    render(row(item('1', 'Bins', { repeat: 'weekly' })))
    expect(screen.getByRole('img', { name: 'Repeats weekly' })).toBeInTheDocument()
  })
})

describe('TaskRow ticking', () => {
  it('fills the circle, completes after ~250 ms and shows an Undo toast', async () => {
    render(<><Toasts />{row(item('1', 'Bins'))}</>)
    fireEvent.click(tick('Bins'))
    expect(screen.getByRole('listitem')).toHaveClass('ticking')
    expect(mutations.completeItem).not.toHaveBeenCalled()
    await flush()
    expect(mutations.completeItem).toHaveBeenCalledWith('1')
    expect(screen.getByText('Done: Bins')).toBeInTheDocument()
  })

  it('Undo unticks that item', async () => {
    render(<><Toasts />{row(item('1', 'Bins'))}</>)
    fireEvent.click(tick('Bins'))
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(mutations.uncompleteItem).toHaveBeenCalledWith('1')
  })

  it('a failed Undo says so in a toast', async () => {
    mutations.uncompleteItem.mockRejectedValue(new Error('nope'))
    render(<><Toasts />{row(item('1', 'Bins'))}</>)
    fireEvent.click(tick('Bins'))
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await act(async () => {})
    expect(screen.getByText("Couldn't undo that.")).toBeInTheDocument()
  })

  it('two quick ticks give two toasts, each undoing its own item', async () => {
    render(<><Toasts />{row(item('1', 'Bins'))}{row(item('2', 'Milk'))}</>)
    fireEvent.click(tick('Bins'))
    fireEvent.click(tick('Milk'))
    await flush()
    const undos = screen.getAllByRole('button', { name: 'Undo' })
    expect(undos).toHaveLength(2)
    fireEvent.click(within(undos[1].closest('.toast') as HTMLElement).getByRole('button', { name: 'Undo' }))
    expect(mutations.uncompleteItem).toHaveBeenCalledTimes(1)
    expect(mutations.uncompleteItem).toHaveBeenCalledWith('2')
  })

  it('the row comes back if completing fails', async () => {
    mutations.completeItem.mockRejectedValue(new Error('nope'))
    render(<><Toasts />{row(item('1', 'Bins'))}</>)
    fireEvent.click(tick('Bins'))
    await flush()
    expect(screen.getByRole('listitem')).not.toHaveClass('ticking')
    expect(screen.queryByText('Done: Bins')).not.toBeInTheDocument()
  })

  it('tapping the circle of a row that is still ticking cancels it', async () => {
    render(<><Toasts />{row(item('1', 'Bins'))}</>)
    fireEvent.click(tick('Bins'))
    fireEvent.click(screen.getByRole('button', { name: 'Mark Bins not done' }))
    await flush()
    expect(mutations.completeItem).not.toHaveBeenCalled()
    expect(screen.getByRole('listitem')).not.toHaveClass('ticking')
  })

  it('a completed row unticks immediately when its circle is tapped', () => {
    render(row(item('1', 'Bins', { completed_at: '2026-12-09T08:00:00Z' })))
    fireEvent.click(screen.getByRole('button', { name: 'Mark Bins not done' }))
    expect(mutations.uncompleteItem).toHaveBeenCalledWith('1')
  })

  it('a failed untick says so in a toast', async () => {
    mutations.uncompleteItem.mockRejectedValue(new Error('nope'))
    render(<><Toasts />{row(item('1', 'Bins', { completed_at: '2026-12-09T08:00:00Z' }))}</>)
    fireEvent.click(screen.getByRole('button', { name: 'Mark Bins not done' }))
    await act(async () => {})
    expect(screen.getByText("Couldn't untick that.")).toBeInTheDocument()
  })
})

describe('TaskRow buttons', () => {
  it('tapping the text calls onOpen', () => {
    const onOpen = vi.fn()
    const it = item('1', 'Bins')
    render(row(it, { onOpen }))
    fireEvent.click(screen.getByText('Bins'))
    expect(onOpen).toHaveBeenCalledWith(it)
  })

  it('the tick button is 44 px and labelled "Complete <text>"', () => {
    render(row(item('1', 'Bins')))
    expect(tick('Bins')).toHaveStyle({ width: '44px', height: '44px' })
  })
})
