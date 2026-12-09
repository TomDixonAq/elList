import { useEffect } from 'react'

/** Publishes the on-screen keyboard's height as --kb on the root, so fixed bars and sheets can sit above it. */
export function useKeyboardInset(): void {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement
    const update = () => {
      // Chrome shrinks innerHeight along with the keyboard; the page height doesn't.
      const page = Math.max(window.innerHeight, root.clientHeight)
      const kb = Math.max(0, page - vv.height - vv.offsetTop)
      root.style.setProperty('--kb', `${kb}px`)
      // A real keyboard, not the browser toolbar sliding away.
      root.toggleAttribute('data-kb', kb > 80)
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
      root.style.removeProperty('--kb')
      root.removeAttribute('data-kb')
    }
  }, [])
}
