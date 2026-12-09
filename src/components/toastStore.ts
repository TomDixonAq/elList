import { useSyncExternalStore } from 'react'

export type ToastInput = { message: string; action?: { label: string; run(): void }; ms?: number }
export type ToastItem = { id: number; message: string; action?: { label: string; run(): void } }

let toasts: ToastItem[] = []
let nextId = 1
const timers = new Map<number, ReturnType<typeof setTimeout>>()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((l) => l())
}

export function showToast(t: ToastInput): number {
  const id = nextId++
  toasts = [...toasts, { id, message: t.message, action: t.action }]
  timers.set(
    id,
    setTimeout(() => dismissToast(id), t.ms ?? 5000),
  )
  emit()
  return id
}

export function dismissToast(id: number): void {
  const timer = timers.get(id)
  if (timer !== undefined) clearTimeout(timer)
  timers.delete(id)
  if (!toasts.some((t) => t.id === id)) return
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

export function useToasts(): ToastItem[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => toasts,
  )
}

/** Test-only: drop every toast and timer. */
export function resetToastsForTests(): void {
  timers.forEach((t) => clearTimeout(t))
  timers.clear()
  toasts = []
  emit()
}
