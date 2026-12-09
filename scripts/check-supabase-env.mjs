// Checks the two Supabase values before a deploy builds them into the app.
// A malformed value would otherwise ship as a blank page (createClient throws
// on load), and a secret key would ship to every browser.
// Run: node scripts/check-supabase-env.mjs   (reads process.env)

const HELP = 'Fix it under Settings > Secrets and variables > Actions (see README, Setup).'

function jwtRole(key) {
  try {
    const part = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(part)).role
  } catch {
    return undefined
  }
}

/** @returns {string[]} one message per problem; empty when both values look right */
export function checkSupabaseEnv(env) {
  const errors = []
  const url = env.VITE_SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY
  const shape = (name, value) => {
    if (!value) return `${name} is empty or missing.`
    if (/^[A-Z_]+=/.test(value))
      return `${name} looks like a whole line (NAME=value). Paste only the value after the =.`
    if (value !== value.trim() || /["'\s]/.test(value))
      return `${name} contains spaces, quotes or line breaks. Paste only the bare value.`
    return null
  }

  const urlError = shape('VITE_SUPABASE_URL', url)
  if (urlError) errors.push(urlError)
  else {
    let ok = false
    try {
      const u = new URL(url)
      ok = u.protocol === 'https:' || u.protocol === 'http:'
    } catch {}
    if (!ok) errors.push('VITE_SUPABASE_URL must start with https:// (the Project URL, e.g. https://xyz.supabase.co).')
  }

  const keyError = shape('VITE_SUPABASE_ANON_KEY', key)
  if (keyError) errors.push(keyError)
  else if (key.startsWith('sb_secret_') || (key.startsWith('eyJ') && jwtRole(key) === 'service_role'))
    errors.push('VITE_SUPABASE_ANON_KEY is a secret key. Use the anon / publishable key; a secret key must never reach the browser.')
  else if (!key.startsWith('sb_publishable_') && !key.startsWith('eyJ'))
    errors.push('VITE_SUPABASE_ANON_KEY should start with sb_publishable_ or eyJ (the anon / publishable key).')

  return errors.map((e) => `${e} ${HELP}`)
}

if (process.argv[1]?.endsWith('check-supabase-env.mjs')) {
  const errors = checkSupabaseEnv(process.env)
  for (const e of errors) console.log(`::error::${e}`)
  process.exit(errors.length ? 1 : 0)
}
