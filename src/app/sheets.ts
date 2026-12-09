import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export type SheetState = { sheet: 'add' } | { sheet: 'item'; id: string } | { sheet: 'newList' } | { sheet: 'you' }

type LocationState = { sheet?: SheetState; opened?: true; confirm?: string; from?: string } | null

/**
 * Sheets live in history so the phone's back gesture closes them. `open` pushes
 * an entry on the same path; `close` pops it (or, if the sheet came from a
 * reload or a shared link, just replaces the entry).
 */
export function useSheets(): { current: SheetState | null; open(s: SheetState): void; close(): void } {
  const location = useLocation()
  const navigate = useNavigate()
  const state = location.state as LocationState
  return {
    current: state?.sheet ?? null,
    open: (s) => navigate(location.pathname, { state: { ...state, sheet: s, opened: true } }),
    close: () => {
      if (state?.opened) navigate(-1)
      else navigate(location.pathname, { replace: true, state: null })
    },
  }
}

/** Call once from the app shell: a reload must never reopen a sheet. */
export function useClearSheetOnLoad(): void {
  const location = useLocation()
  const navigate = useNavigate()
  const first = useRef(true)
  const had = (location.state as LocationState)?.sheet !== undefined || (location.state as LocationState)?.confirm !== undefined
  useEffect(() => {
    if (!first.current) return
    first.current = false
    if (had) navigate(location.pathname, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
