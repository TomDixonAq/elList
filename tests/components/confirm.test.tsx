import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfirmSheet } from '../../src/components/ConfirmSheet'
import { Sheet } from '../../src/components/Sheet'

function confirm(props: Partial<Parameters<typeof ConfirmSheet>[0]> = {}) {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(
    <ConfirmSheet title="Delete list?" body="Gone for good." confirmLabel="Delete list" onConfirm={onConfirm} onCancel={onCancel} {...props} />,
  )
  return { onConfirm, onCancel }
}

describe('ConfirmSheet', () => {
  it('confirm calls onConfirm, with the given label in the danger style', async () => {
    const { onConfirm, onCancel } = confirm()
    const button = screen.getByRole('button', { name: 'Delete list' })
    expect(button).toHaveClass('danger')
    await userEvent.click(button)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('Cancel calls onCancel', async () => {
    const { onConfirm, onCancel } = confirm()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('over a Sheet, one Escape closes only the confirm', async () => {
    const onClose = vi.fn()
    const onCancel = vi.fn()
    render(
      <>
        <Sheet label="Under" onClose={onClose}>
          <p>under</p>
        </Sheet>
        <ConfirmSheet title="Sure?" body="b" confirmLabel="Yes" onConfirm={() => {}} onCancel={onCancel} />
      </>,
    )
    await userEvent.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('Sheet focus', () => {
  it('moves focus into the dialog and restores it on unmount', () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    const { unmount } = render(<Sheet label="F" onClose={() => {}}><p>x</p></Sheet>)
    expect(screen.getByRole('dialog')).toHaveFocus()
    unmount()
    expect(trigger).toHaveFocus()
    trigger.remove()
  })

  it('leaves focus on an autoFocus child', () => {
    render(
      <Sheet label="F" onClose={() => {}}>
        {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
        <input aria-label="name" autoFocus />
      </Sheet>,
    )
    expect(screen.getByLabelText('name')).toHaveFocus()
  })
})
