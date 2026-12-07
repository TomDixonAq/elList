import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import { App } from '../src/app/App'

test('renders the app name', () => {
  render(<App />)
  expect(screen.getByText(/Blossom/)).toBeInTheDocument()
})
