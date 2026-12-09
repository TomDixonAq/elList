import { createClient } from '@supabase/supabase-js'
import { withTimeout } from './fetchWithTimeout'

// Trimmed: a value pasted with a stray space or line break must not blank the
// app (createClient throws on an invalid URL before anything renders).
const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
  // No request may hang: a weak signal times out and counts as offline.
  global: { fetch: withTimeout() },
})
