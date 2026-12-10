/**
 * After adding to a list: scroll the new row into view (stopping above the
 * add bar, via scroll-margin in theme.css) and flash it once. The row comes
 * from a live query, so wait a few frames for it to appear.
 */
export function revealRow(id: string, tries = 30): void {
  const row = document.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`)
  if (!row) {
    if (tries > 0) requestAnimationFrame(() => revealRow(id, tries - 1))
    return
  }
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  row.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
  row.classList.remove('just-added')
  void row.offsetWidth // restart the flash if it is still running
  row.classList.add('just-added')
  row.addEventListener('animationend', () => row.classList.remove('just-added'), { once: true })
}
