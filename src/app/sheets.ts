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
  // Two closes for one sheet (a tick and Done tapped together) must not go back twice.
  const closing = useRef(false)
  useEffect(() => {
    closing.current = false
  }, [location.key])
  return {
    current: state?.sheet ?? null,
    open: (s) => navigate(location.pathname, { state: { ...state, sheet: s, opened: true } }),
    close: () => {
      if (closing.current) return
      closing.current = true
      if (state?.opened) navigate(-1)
      else navigate(location.pathname, { replace: true, state: null })
    },
  }
}

/**
 * Call once from the app shell: a reload must never reopen a sheet. A sheet
 * opened in the app sits on its own entry above the screen, so go back to the
 * screen rather than leave a duplicate of it behind.
 */
export function useClearSheetOnLoad(): void {
  const location = useLocation()
  const navigate = useNavigate()
  const first = useRef(true)
  const state = location.state as LocationState
  const had = state?.sheet !== undefined || state?.confirm !== undefined
  // A key of "default" is the first entry: there is nothing to go back to.
  const back = had && state?.opened === true && location.key !== 'default'
  useEffect(() => {
    if (!first.current) return
    first.current = false
    if (back) navigate(-1)
    else if (had) navigate(location.pathname, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
