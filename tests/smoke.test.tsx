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
  expect(await screen.findByText(/Blossom/)).toBeInTheDocument()
})
