import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react'

const DISMISS_DRAG_PX = 80

/** A bottom sheet over a dimmed backdrop. Backdrop tap, Escape, or dragging the grabber down closes it. */
export function Sheet({ label, onClose, children }: { label: string; onClose(): void; children: ReactNode }) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const dragFrom = useRef<number | null>(null)
  const dragged = useRef(0)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const move = (y: number) => {
    dragged.current = Math.max(0, y - (dragFrom.current ?? y))
    if (panel.current) panel.current.style.transform = `translateY(${dragged.current}px)`
  }

  const onPointerDown = (e: PointerEvent) => {
    dragFrom.current = e.clientY
    dragged.current = 0
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent) => {
    if (dragFrom.current !== null) move(e.clientY)
  }
  const onPointerUp = (e: PointerEvent) => {
    if (dragFrom.current === null) return
    move(e.clientY)
    const far = dragged.current > DISMISS_DRAG_PX
    dragFrom.current = null
    if (panel.current) panel.current.style.transform = ''
    if (far) onClose()
  }

  return (
    <div className="msheet-backdrop" data-testid="sheet-backdrop" onClick={onClose}>
      <div
        ref={panel}
        className="msheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="msheet-grabber-zone"
          data-testid="sheet-grabber"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            dragFrom.current = null
            if (panel.current) panel.current.style.transform = ''
          }}
        >
          <div className="msheet-grabber" />
        </div>
        {children}
      </div>
    </div>
  )
}
