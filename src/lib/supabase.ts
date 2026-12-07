import { createClient } from '@supabase/supabase-js'
import { withTimeout } from './fetchWithTimeout'

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
  // No request may hang: a weak signal times out and counts as offline.
  global: { fetch: withTimeout() },
})
