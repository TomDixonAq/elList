import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegisterSWOptions } from 'virtual:pwa-register'
import { startAutoUpdate } from '../../src/app/pwaUpdate'

let options: RegisterSWOptions
const register = vi.fn((o: RegisterSWOptions) => {
  options = o
})
let reload: ReturnType<typeof vi.fn>
let win: Window
let visibility: DocumentVisibilityState

function fakeWindow(): Window {
  return { document, location: { reload }, setInterval: vi.fn() } as unknown as Window
}

beforeEach(() => {
  vi.useFakeTimers()
  register.mockClear()
  reload = vi.fn()
  win = fakeWindow()
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  document.body.innerHTML = ''
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('startAutoUpdate', () => {
  it('registers the service worker straight away', () => {
    startAutoUpdate(register, win)
    expect(register).toHaveBeenCalledTimes(1)
    expect(options.immediate).toBe(true)
  })

  it('checks for a new version when the app comes back to the front', () => {
    startAutoUpdate(register, win)
    const update = vi.fn().mockResolvedValue(undefined)
    options.onRegisteredSW!('sw.js', { update } as unknown as ServiceWorkerRegistration)

    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(update).not.toHaveBeenCalled()

    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('also checks every hour while the app stays open', () => {
    startAutoUpdate(register, win)
    const update = vi.fn().mockResolvedValue(undefined)
    options.onRegisteredSW!('sw.js', { update } as unknown as ServiceWorkerRegistration)
    expect(win.setInterval).toHaveBeenCalledWith(expect.any(Function), 60 * 60 * 1000)
    const tick = vi.mocked(win.setInterval).mock.calls[0][0] as () => void
    tick()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('does not throw when the check fails offline', async () => {
    startAutoUpdate(register, win)
    const update = vi.fn().mockRejectedValue(new Error('offline'))
    options.onRegisteredSW!('sw.js', { update } as unknown as ServiceWorkerRegistration)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.runAllTimersAsync()
    expect(update).toHaveBeenCalled()
  })

  it('does nothing more when registration gave no registration', () => {
    startAutoUpdate(register, win)
    expect(() => options.onRegisteredSW!('sw.js', undefined)).not.toThrow()
    expect(win.setInterval).not.toHaveBeenCalled()
  })

  it('reloads into the new version at once when nothing is being typed', () => {
    startAutoUpdate(register, win)
    options.onNeedReload!()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('waits until typing stops before reloading, so a draft is not lost', () => {
    document.body.innerHTML = '<input id="a" /><textarea id="b"></textarea><button id="c">x</button>'
    const input = document.getElementById('a') as HTMLInputElement
    const notes = document.getElementById('b') as HTMLTextAreaElement
    input.focus()

    startAutoUpdate(register, win)
    options.onNeedReload!()
    expect(reload).not.toHaveBeenCalled()

    // Moving to another field is still typing.
    notes.focus()
    vi.runAllTimers()
    expect(reload).not.toHaveBeenCalled()

    // Leaving the fields reloads.
    notes.blur()
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(1)

    // And only once.
    notes.focus()
    notes.blur()
    vi.runAllTimers()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
