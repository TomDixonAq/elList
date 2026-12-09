import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JS module run by Node in the deploy workflow
import { checkSupabaseEnv } from '../../scripts/check-supabase-env.mjs'

const URL_OK = 'https://abcdefghijklmnopqrst.supabase.co'
const PUBLISHABLE = 'sb_publishable_abcdefghijklmnopqrstuvwxyz0123'
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const jwt = (role: string) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'supabase', role })}.sig`

const check = (url: string | undefined, key: string | undefined) =>
  checkSupabaseEnv({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key }) as string[]

describe('checkSupabaseEnv', () => {
  it('accepts a project URL with a publishable key or an anon JWT', () => {
    expect(check(URL_OK, PUBLISHABLE)).toEqual([])
    expect(check(URL_OK, jwt('anon'))).toEqual([])
  })

  it('reports missing values', () => {
    const errors = check(undefined, '')
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatch(/VITE_SUPABASE_URL is empty or missing/)
    expect(errors[1]).toMatch(/VITE_SUPABASE_ANON_KEY is empty or missing/)
  })

  it('rejects whole lines pasted from the Connect dialog', () => {
    const errors = check(
      `NEXT_PUBLIC_SUPABASE_URL=${URL_OK}`,
      `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${PUBLISHABLE}`,
    )
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatch(/VITE_SUPABASE_URL .*only the value after the =/)
    expect(errors[1]).toMatch(/VITE_SUPABASE_ANON_KEY .*only the value after the =/)
  })

  it('accepts stray spaces or line breaks around a value (the app trims them)', () => {
    expect(check(`${URL_OK}\n`, ` ${PUBLISHABLE} \r\n`)).toEqual([])
  })

  it('names the problem when a value has quotes or an inner space', () => {
    expect(check(`"${URL_OK}"`, PUBLISHABLE)[0]).toMatch(/VITE_SUPABASE_URL contains quotes/)
    expect(check(URL_OK, 'sb_publishable_abc def')[0]).toMatch(/VITE_SUPABASE_ANON_KEY contains a space or line break inside it/)
  })

  it('rejects a URL that is not http(s)', () => {
    expect(check('abcdefghijklmnopqrst.supabase.co', PUBLISHABLE)[0]).toMatch(/VITE_SUPABASE_URL must start with https:\/\//)
  })

  it('refuses secret and service_role keys, which must never ship to browsers', () => {
    expect(check(URL_OK, 'sb_secret_abcdefghijklmnopqrstuvwxyz')[0]).toMatch(/secret key/)
    expect(check(URL_OK, jwt('service_role'))[0]).toMatch(/secret key/)
  })

  it('rejects a key that is neither publishable nor a JWT', () => {
    expect(check(URL_OK, 'hello')[0]).toMatch(/VITE_SUPABASE_ANON_KEY should start with sb_publishable_ or eyJ/)
  })
})
