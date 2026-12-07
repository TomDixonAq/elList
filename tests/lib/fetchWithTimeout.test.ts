// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { REQUEST_TIMEOUT_MS, withTimeout } from '../../src/lib/fetchWithTimeout'

/** A fetch that never answers, and rejects with the signal's reason once it is aborted. */
function hangingFetch() {
  return vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal
      if (!signal) return
      if (signal.aborted) reject(signal.reason)
      signal.addEventListener('abort', () => reject(signal.reason))
    })
  })
}

describe('withTimeout', () => {
  it('times out after 15 seconds by default', () => {
    expect(REQUEST_TIMEOUT_MS).toBe(15_000)
  })

  it('aborts a request that takes too long with a TimeoutError', async () => {
    const base = hangingFetch()
    const f = withTimeout(base, 20)
    await expect(f('https://example.test/rest', { method: 'POST', body: 'x' })).rejects.toMatchObject({
      name: 'TimeoutError',
    })
    expect(base.mock.calls[0][1]).toMatchObject({ method: 'POST', body: 'x' })
  })

  it("still honours the caller's own signal", async () => {
    const base = hangingFetch()
    const f = withTimeout(base, 60_000)
    const controller = new AbortController()
    const pending = f('https://example.test/rest', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('passes a fast answer straight through', async () => {
    const ok = new Response('{}')
    const f = withTimeout(vi.fn(async () => ok), 20)
    await expect(f('https://example.test/rest')).resolves.toBe(ok)
  })
})
