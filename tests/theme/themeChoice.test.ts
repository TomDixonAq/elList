import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THEME_KEY, applyTheme, readTheme, resolveTheme, setTheme, watchSystemTheme } from '../../src/theme/themeChoice'

let phoneDark = false
let listeners: Array<() => void> = []

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
  document.head.innerHTML = '<meta name="theme-color" content="#FBF5EF" />'
  phoneDark = false
  listeners = []
  window.matchMedia = vi.fn(() => ({
    get matches() {
      return phoneDark
    },
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: (_: string, fn: () => void) => {
      listeners = listeners.filter((l) => l !== fn)
    },
  })) as unknown as typeof window.matchMedia
})

afterEach(() => vi.restoreAllMocks())

const themeColor = () => document.querySelector('meta[name="theme-color"]')?.getAttribute('content')

describe('theme choice', () => {
  it('matches the phone until a choice is saved', () => {
    expect(readTheme()).toBe('system')
    localStorage.setItem(THEME_KEY, 'dark')
    expect(readTheme()).toBe('dark')
    localStorage.setItem(THEME_KEY, 'purple')
    expect(readTheme()).toBe('system')
  })

  it('falls back to matching the phone when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readTheme()).toBe('system')
  })

  it('resolves Match phone from the phone setting, and Light or Dark as chosen', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('applies the colours to the page and the phone status bar', () => {
    applyTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(themeColor()).toBe('#1C1114')
    applyTheme('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(themeColor()).toBe('#FBF5EF')
    phoneDark = true
    applyTheme('system')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('saves the choice and applies it at once', () => {
    setTheme('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    setTheme('system')
    expect(localStorage.getItem(THEME_KEY)).toBe('system')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('still applies the choice when it cannot be saved', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    setTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('follows the phone switching to dark while open, but only on Match phone', () => {
    const stop = watchSystemTheme()
    setTheme('system')
    phoneDark = true
    listeners.forEach((l) => l())
    expect(document.documentElement.dataset.theme).toBe('dark')

    setTheme('light')
    listeners.forEach((l) => l())
    expect(document.documentElement.dataset.theme).toBe('light')

    stop()
    expect(listeners).toHaveLength(0)
  })
})
