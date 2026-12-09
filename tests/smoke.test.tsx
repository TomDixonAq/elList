import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}))

import { App } from '../src/app/App'

test('renders the sign-in screen when signed out', async () => {
  render(<App />)
  // The loading screen shows the title too, so wait for sign-in's own control.
  expect(await screen.findByRole('button', { name: 'Send code' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'elList' })).toBeInTheDocument()
  expect(screen.getByLabelText('Email')).toBeInTheDocument()
})
