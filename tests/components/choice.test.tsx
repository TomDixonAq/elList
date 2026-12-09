import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChipGroup, Segmented } from '../../src/components/Choice'

const options = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
]

describe('ChipGroup', () => {
  it('marks the selected option with aria-pressed', () => {
    render(<ChipGroup label="Who" options={options} value="b" onChange={() => {}} />)
    expect(screen.getByRole('group', { name: 'Who' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Beta' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Alpha' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('tapping an option calls onChange with its value', async () => {
    const onChange = vi.fn()
    render(<ChipGroup label="Who" options={options} value={null} onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: 'Alpha' }))
    expect(onChange).toHaveBeenCalledWith('a')
  })

  it('clearable: tapping the selected option calls onChange(null)', async () => {
    const onChange = vi.fn()
    render(<ChipGroup label="Who" options={options} value="a" onChange={onChange} clearable />)
    await userEvent.click(screen.getByRole('button', { name: 'Alpha' }))
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('not clearable: tapping the selected option re-selects it', async () => {
    const onChange = vi.fn()
    render(<ChipGroup label="Who" options={options} value="a" onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: 'Alpha' }))
    expect(onChange).toHaveBeenCalledWith('a')
  })
})

describe('Segmented', () => {
  it('exposes radios with aria-checked', async () => {
    const onChange = vi.fn()
    render(<Segmented label="Mode" options={options} value="a" onChange={onChange} />)
    expect(screen.getByRole('radiogroup', { name: 'Mode' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Alpha' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(screen.getByRole('radio', { name: 'Beta' }))
    expect(onChange).toHaveBeenCalledWith('b')
  })
})
