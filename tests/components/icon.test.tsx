import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Icon, type IconName } from '../../src/components/Icon'

const NAMES: IconName[] = [
  'today', 'lists', 'plus', 'back', 'chevron', 'more', 'lock',
  'people', 'repeat', 'calendar', 'pencil', 'bin', 'close', 'send',
]

describe('Icon', () => {
  it('renders decorative by default', () => {
    const { container } = render(<Icon name="plus" />)
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('labels the icon when given a label', () => {
    render(<Icon name="lock" label="Private" />)
    expect(screen.getByRole('img', { name: 'Private' })).toBeTruthy()
  })

  it('renders every icon name', () => {
    for (const name of NAMES) {
      const { container, unmount } = render(<Icon name={name} />)
      const svg = container.querySelector('svg')
      expect(svg, name).toBeTruthy()
      expect(svg!.children.length, name).toBeGreaterThan(0)
      unmount()
    }
  })
})
