import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { useClearSheetOnLoad, useSheets } from '../../src/app/sheets'
import { Sheet } from '../../src/components/Sheet'

function Harness({ onClose }: { onClose?: () => void }) {
  useClearSheetOnLoad()
  const { current, open, close } = useSheets()
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <div>
      <span data-testid="path">{location.pathname}</span>
      <span data-testid="from">{String((location.state as { from?: string } | null)?.from ?? '')}</span>
      <button onClick={() => open({ sheet: 'you' })}>open</button>
      <button onClick={() => navigate(-1)}>back</button>
      {current && (
        <Sheet
          label="You"
          onClose={() => {
            onClose?.()
            close()
          }}
        >
          <button>inside</button>
        </Sheet>
      )}
    </div>
  )
}

function setup(entries: Parameters<typeof MemoryRouter>[0]['initialEntries'] = ['/x'], onClose?: () => void) {
  render(
    <MemoryRouter initialEntries={entries}>
      <Harness onClose={onClose} />
    </MemoryRouter>,
  )
}

describe('sheets', () => {
  it('open keeps other state fields such as from', async () => {
    setup([{ pathname: '/x', state: { from: 'today' } }])
    await userEvent.click(screen.getByText('open'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByTestId('from')).toHaveTextContent('today')
  })

  it('open pushes a state and renders the sheet', async () => {
    setup()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByText('open'))
    expect(screen.getByRole('dialog', { name: 'You' })).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true')
  })

  it('back closes the sheet and stays on the same path', async () => {
    setup()
    await userEvent.click(screen.getByText('open'))
    await userEvent.click(screen.getByText('back'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('path')).toHaveTextContent('/x')
  })

  it('close() after open returns to the entry before it (one back, not two)', async () => {
    setup(['/a', '/x'])
    await userEvent.click(screen.getByText('open'))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('path')).toHaveTextContent('/x')
    await userEvent.click(screen.getByText('back'))
    expect(screen.getByTestId('path')).toHaveTextContent('/a')
  })

  it('backdrop click and Escape call onClose once each', async () => {
    const onClose = vi.fn()
    setup(['/x'], onClose)
    await userEvent.click(screen.getByText('open'))
    await userEvent.click(screen.getByTestId('sheet-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByText('open'))
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('dragging the grabber down 100 px closes; 40 px does not', async () => {
    const onClose = vi.fn()
    setup(['/x'], onClose)
    await userEvent.click(screen.getByText('open'))
    const grabber = screen.getByTestId('sheet-grabber')
    act(() => {
      fireEvent.pointerDown(grabber, { clientY: 100, pointerId: 1 })
      fireEvent.pointerMove(grabber, { clientY: 140, pointerId: 1 })
      fireEvent.pointerUp(grabber, { clientY: 140, pointerId: 1 })
    })
    expect(onClose).not.toHaveBeenCalled()
    act(() => {
      fireEvent.pointerDown(grabber, { clientY: 100, pointerId: 1 })
      fireEvent.pointerMove(grabber, { clientY: 200, pointerId: 1 })
      fireEvent.pointerUp(grabber, { clientY: 200, pointerId: 1 })
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('clicking inside the dialog does not close it', async () => {
    const onClose = vi.fn()
    setup(['/x'], onClose)
    await userEvent.click(screen.getByText('open'))
    await userEvent.click(screen.getByText('inside'))
    await userEvent.click(screen.getByRole('dialog'))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('a sheet state present on first load is cleared', () => {
    setup([{ pathname: '/', state: { sheet: { sheet: 'you' } } }])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
