import type { RegisterSWOptions } from 'virtual:pwa-register'

type Register = (options: RegisterSWOptions) => unknown

const HOUR = 60 * 60 * 1000

function typing(doc: Document): boolean {
  const el = doc.activeElement as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

/**
 * Keeps an installed app on the latest version. It looks for a new version on
 * start, whenever the app comes back to the front, and hourly while open; once
 * one is ready the page reloads into it, but not while something is being
 * typed, so a half-written item is never lost.
 */
export function startAutoUpdate(register: Register, win: Window = window): void {
  const doc = win.document
  register({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return
      const check = () => {
        if (doc.visibilityState === 'visible') reg.update().catch(() => {})
      }
      doc.addEventListener('visibilitychange', check)
      win.setInterval(check, HOUR)
    },
    onNeedReload() {
      if (!typing(doc)) return win.location.reload()
      const later = () => {
        // focusout fires before focus lands on the next field: look after it settles.
        setTimeout(() => {
          if (typing(doc)) return
          doc.removeEventListener('focusout', later)
          win.location.reload()
        }, 0)
      }
      doc.addEventListener('focusout', later)
    },
  })
}
