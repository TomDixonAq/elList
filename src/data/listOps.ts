// Online-only list and profile operations. Each one calls an RPC, then syncs.
import { v4 as uuidv4 } from 'uuid'
import { supabase } from '../lib/supabase'
import { getEngine } from './hooks'
import { SupabaseServer } from './server'

async function run(name: string, args: Record<string, unknown>): Promise<void> {
  if (!navigator.onLine) throw new Error('offline')
  await new SupabaseServer(supabase).rpc(name, args)
  try {
    await getEngine().syncNow()
  } catch (e) {
    // The change is saved; a failed refresh must not look like a failed operation.
    console.warn('Sync after change failed', e)
  }
}

export async function createList(name: string, isShared = true): Promise<string> {
  const id = uuidv4()
  await run('create_list', { p_list_id: id, p_name: name, p_is_shared: isShared })
  return id
}

export const renameList = (id: string, name: string) => run('rename_list', { p_list_id: id, p_name: name })

export const setListShared = (id: string, isShared: boolean) =>
  run('set_list_shared', { p_list_id: id, p_is_shared: isShared })

export const deleteList = (id: string) => run('delete_list', { p_list_id: id })

export const updateProfile = (displayName: string) => run('update_profile', { p_display_name: displayName })
