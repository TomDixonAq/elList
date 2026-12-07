import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SyncEngine } from '../../src/data/sync'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/supabase', () => ({ supabase: { rpc, auth: {} } }))

import { setEngineForTests } from '../../src/data/hooks'
import { createList, deleteList, renameList, setListShared, updateProfile } from '../../src/data/listOps'
import { RpcError } from '../../src/data/server'

const engine = { syncNow: vi.fn() }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

beforeEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  rpc.mockResolvedValue({ data: null, error: null, status: 200 })
  engine.syncNow.mockResolvedValue(undefined)
  setEngineForTests(engine as unknown as SyncEngine)
})

describe('listOps', () => {
  it('throws offline without calling the RPC', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await expect(createList('Trip')).rejects.toThrow('offline')
    await expect(renameList('a', 'b')).rejects.toThrow('offline')
    await expect(setListShared('a', true)).rejects.toThrow('offline')
    await expect(deleteList('a')).rejects.toThrow('offline')
    await expect(updateProfile('Sam')).rejects.toThrow('offline')
    expect(rpc).not.toHaveBeenCalled()
    expect(engine.syncNow).not.toHaveBeenCalled()
  })

  it('calls each RPC with the exact argument names, then syncs', async () => {
    const id = await createList('Trip', false)
    expect(id).toMatch(UUID)
    await renameList('l1', 'New')
    await setListShared('l1', true)
    await deleteList('l1')
    await updateProfile('Sam')
    expect(rpc.mock.calls).toEqual([
      ['create_list', { p_list_id: id, p_name: 'Trip', p_is_shared: false }],
      ['rename_list', { p_list_id: 'l1', p_name: 'New' }],
      ['set_list_shared', { p_list_id: 'l1', p_is_shared: true }],
      ['delete_list', { p_list_id: 'l1' }],
      ['update_profile', { p_display_name: 'Sam' }],
    ])
    expect(engine.syncNow).toHaveBeenCalledTimes(5)
  })

  it('shares new lists by default', async () => {
    await createList('Trip')
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_is_shared: true })
  })

  it('still returns the id when the sync after a successful RPC fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    engine.syncNow.mockRejectedValue(new Error('network'))
    const id = await createList('Trip')
    expect(id).toMatch(UUID)
    await expect(updateProfile('Sam')).resolves.toBeUndefined()
  })

  it('propagates the RPC error and does not sync', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'forbidden' }, status: 400 })
    await expect(renameList('l1', 'x')).rejects.toBeInstanceOf(RpcError)
    expect(engine.syncNow).not.toHaveBeenCalled()
  })
})
