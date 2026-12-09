import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { SyncEngine } from '../../src/data/sync'

vi.mock('../../src/lib/supabase', () => ({ supabase: {} }))

import { db } from '../../src/data/db'
import { setEngineForTests } from '../../src/data/hooks'
import { OfflineBadge } from '../../src/components/OfflineBadge'

const engine = {
  syncNow: vi.fn(),
  idle: vi.fn(),
  start: vi.fn(),
  status: { online: true, pending: 0, syncing: false },
  subscribe: vi.fn(),
}

function setOnLine(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)
}

beforeEach(async () => {
  vi.clearAllMocks()
  await Promise.all(db.tables.map((t) => t.clear()))
  engine.subscribe.mockReturnValue(() => {})
  engine.status = { online: true, pending: 0, syncing: false }
  setEngineForTests(engine as unknown as SyncEngine)
  setOnLine(true)
})

afterEach(() => {
  vi.restoreAllMocks()
  setEngineForTests(null)
})

describe('OfflineBadge', () => {
  it('shows "Offline · 2 waiting" when offline with two outbox rows', () => {
    setOnLine(false)
    engine.status = { online: false, pending: 2, syncing: false }
    render(<OfflineBadge />)
    expect(screen.getByText('Offline · 2 waiting')).toBeInTheDocument()
  })

  it('shows offline when the browser says offline even if the engine says online', () => {
    setOnLine(false)
    engine.status = { online: true, pending: 1, syncing: false }
    render(<OfflineBadge />)
    expect(screen.getByText('Offline · 1 waiting')).toBeInTheDocument()
  })

  it('shows nothing while a sync pass runs online, so the layout never jumps', () => {
    engine.status = { online: true, pending: 1, syncing: true }
    const { container } = render(<OfflineBadge />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows just "Offline" when offline with an empty outbox', () => {
    setOnLine(false)
    engine.status = { online: false, pending: 0, syncing: false }
    render(<OfflineBadge />)
    expect(screen.getByText('Offline')).toBeInTheDocument()
    expect(screen.queryByText(/waiting/)).not.toBeInTheDocument()
  })

  it('stays on the offline strip while a pass runs offline', () => {
    setOnLine(false)
    engine.status = { online: false, pending: 2, syncing: true }
    render(<OfflineBadge />)
    expect(screen.getByText('Offline · 2 waiting')).toBeInTheDocument()
  })

  it('shows nothing when online and the outbox is empty', () => {
    const { container } = render(<OfflineBadge />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows nothing when online, idle, with changes pending', () => {
    engine.status = { online: true, pending: 3, syncing: false }
    const { container } = render(<OfflineBadge />)
    expect(container).toBeEmptyDOMElement()
  })
})
