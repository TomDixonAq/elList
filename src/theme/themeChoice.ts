/**
 * Light, dark, or match the phone. The choice is per device (localStorage) and
 * shows as `data-theme` on the root, which theme.css reads. index.html runs a
 * copy of readTheme + resolveTheme inline before the first paint; keep the key
 * and the rules in step with it.
 */
export type ThemeChoice = 'system' | 'light' | 'dark'

export const THEME_KEY = 'ellist.theme'

const DARK_QUERY = '(prefers-color-scheme: dark)'
// The phone's status bar: the page background in each theme.
const BAR = { light: '#FBF5EF', dark: '#1C1114' } as const

export function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

export function resolveTheme(choice: ThemeChoice, phoneDark: boolean): 'light' | 'dark' {
  if (choice === 'system') return phoneDark ? 'dark' : 'light'
  return choice
}

function phoneIsDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
}

export function applyTheme(choice: ThemeChoice): void {
  const theme = resolveTheme(choice, phoneIsDark())
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[theme])
}

export function setTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem(THEME_KEY, choice)
  } catch {
    // Storage unavailable: the choice applies now but won't be remembered.
  }
  applyTheme(choice)
}

/** On Match phone, follows the phone switching between light and dark while the app is open. */
export function watchSystemTheme(): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(DARK_QUERY)
  const onChange = () => {
    if (readTheme() === 'system') applyTheme('system')
  }
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
