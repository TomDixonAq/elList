/** How long any Supabase request may take before it is abandoned. */
export const REQUEST_TIMEOUT_MS = 15_000

/** A signal that aborts with a TimeoutError after `ms`. */
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms)
  // Older Safari (before 16) has no AbortSignal.timeout.
  const controller = new AbortController()
  setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), ms)
  return controller.signal
}

/** One signal that aborts when any of `signals` does. */
function anySignal(signals: AbortSignal[]): AbortSignal {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals)
  const controller = new AbortController()
  for (const s of signals) {
    if (s.aborted) {
      controller.abort(s.reason)
      break
    }
    s.addEventListener('abort', () => controller.abort(s.reason), { once: true })
  }
  return controller.signal
}

/**
 * Wraps fetch so every request gives up after `ms` (rejecting with a
 * TimeoutError) instead of hanging on a weak signal. A signal the caller
 * passes still works too.
 */
export function withTimeout(base?: typeof fetch, ms: number = REQUEST_TIMEOUT_MS): typeof fetch {
  return (input, init) => {
    const timeout = timeoutSignal(ms)
    const signal = init?.signal ? anySignal([init.signal, timeout]) : timeout
    return (base ?? fetch)(input, { ...init, signal })
  }
}
