import { PGlite } from '@electric-sql/pglite'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'
import authShim from './auth_shim.sql?raw'

const migrations = import.meta.glob<string>('../../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})

export const USER_A = '00000000-0000-4000-8000-00000000000a'
export const USER_B = '00000000-0000-4000-8000-00000000000b'
export const STRANGER = '00000000-0000-4000-8000-00000000000c'

/** Fresh in-memory Postgres with the auth shim and every migration applied, in name order. */
export async function createTestDb(): Promise<PGlite> {
  const files = Object.keys(migrations).sort()
  if (files.length === 0) throw new Error('No migrations found in supabase/migrations')

  const db = new PGlite({ extensions: { uuid_ossp } })
  await db.exec('create extension "uuid-ossp"')
  await db.exec(authShim)
  for (const file of files) {
    try {
      await db.exec(migrations[file])
    } catch (err) {
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`)
    }
  }
  return db
}

/** Creates an auth user (the trigger creates the profile) and sets its display name. */
export async function addUser(db: PGlite, id: string, displayName: string): Promise<void> {
  await db.query('insert into auth.users (id) values ($1)', [id])
  await db.query('update public.profiles set display_name = $2 where id = $1', [id, displayName])
}

/**
 * Runs `fn` as a signed-in user (role `authenticated` with that JWT subject),
 * or anonymously (role `anon`, empty subject) when `userId` is null.
 */
export async function asUser<T>(db: PGlite, userId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query(userId === null ? 'set role anon' : 'set role authenticated')
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ''])
    return await fn()
  } finally {
    await db.query('reset role')
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
  }
}
