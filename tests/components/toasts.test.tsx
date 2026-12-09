import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../../src/lib/supabase', () => ({ supabase: {} }))

import { db } from '../../src/data/db'
import { Toasts } from '../../src/components/Toasts'
import { resetToastsForTests, showToast } from '../../src/components/toastStore'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  resetToastsForTests()
})

afterEach(() => {
  vi.useRealTimers()
  resetToastsForTests()
})

describe('Toasts', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('showToast renders the message', () => {
    render(<Toasts />)
    act(() => {
      showToast({ message: 'Saved' })
    })
    expect(screen.getByText('Saved')).toBeInTheDocument()
  })

  it('the action runs and dismisses the toast', () => {
    const run = vi.fn()
    render(<Toasts />)
    act(() => {
      showToast({ message: 'Deleted', action: { label: 'Undo', run } })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(run).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Deleted')).not.toBeInTheDocument()
  })

  it('a throwing action still dismisses the toast', () => {
    render(<Toasts />)
    act(() => {
      showToast({ message: 'Boom', action: { label: 'Go', run: () => { throw new Error('x') } } })
    })
    const swallow = (e: ErrorEvent) => e.preventDefault()
    window.addEventListener('error', swallow)
    fireEvent.click(screen.getByRole('button', { name: 'Go' }))
    window.removeEventListener('error', swallow)
    expect(screen.queryByText('Boom')).not.toBeInTheDocument()
  })

  it('a toast disappears after its time', () => {
    render(<Toasts />)
    act(() => {
      showToast({ message: 'Short', ms: 1000 })
      showToast({ message: 'Default' })
    })
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.queryByText('Short')).not.toBeInTheDocument()
    expect(screen.getByText('Default')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(4000)
    })
    expect(screen.queryByText('Default')).not.toBeInTheDocument()
  })

  it('two toasts stack and each action affects only its own', () => {
    const a = vi.fn()
    const b = vi.fn()
    render(<Toasts />)
    act(() => {
      showToast({ message: 'First', action: { label: 'Undo first', run: a } })
      showToast({ message: 'Second', action: { label: 'Undo second', run: b } })
    })
    const texts = screen.getAllByRole('status').map((n) => n.textContent)
    expect(texts[0]).toContain('First')
    expect(texts[1]).toContain('Second')
    fireEvent.click(screen.getByRole('button', { name: 'Undo second' }))
    expect(b).toHaveBeenCalledTimes(1)
    expect(a).not.toHaveBeenCalled()
    expect(screen.queryByText('Second')).not.toBeInTheDocument()
    expect(screen.getByText('First')).toBeInTheDocument()
  })
})

describe('Toasts with Dexie notices', () => {
  it('shows how many times a merged notice happened', async () => {
    const message = "A change couldn't be saved: it wasn't valid"
    await db.notices.add({ message, at: '2026-12-07T10:00:00Z', count: 3 })
    render(<Toasts />)
    expect(await screen.findByText(`${message} (3)`)).toBeInTheDocument()
  })

  it('renders a notice and removes it on dismiss', async () => {
    const message = "A change couldn't be saved: you no longer have access"
    await db.notices.add({ message, at: '2026-12-07T10:00:00Z' })
    render(<Toasts />)
    expect(await screen.findByText(message)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))

    await waitFor(() => expect(screen.queryByText(message)).not.toBeInTheDocument())
    expect(await db.notices.count()).toBe(0)
  })
})
