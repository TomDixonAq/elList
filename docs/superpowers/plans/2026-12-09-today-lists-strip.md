# Today lists strip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a sideways-scrolling strip of list tiles at the top of Today.

**Architecture:** List grouping and count wording move from `Lists.tsx` into
`selectors.ts`, so the Lists screen and the new strip share them. A new
`ListsStrip` component renders the tiles; Today places it under the
Me | Everyone switch.

**Tech Stack:** React 18, TypeScript strict, react-router-dom 7, Vitest + Testing Library, plain CSS in `src/theme/theme.css`.

**Spec:** `docs/superpowers/specs/2026-12-09-today-lists-strip-design.md`

## Global Constraints

- No changes to data, sync, the database, `src/data/*`, `supabase/`.
- Lists screen output stays exactly as it is today (its tests stay green unchanged).
- Tile order: household (Shopping first, then by name), then mine (as `myLists`), then the partner's shared lists.
- Count wording: Shopping `"<n> to get"`; others `"<n> open"`, or `"<n> open · <k> overdue"` when k > 0. Partner's shared lists: `"<Partner>'s · <count>"`, partner name from `partnerName`, capitalised.
- Tiles 132px wide, name clamped to two lines; touch targets ≥ 44px; icons from `Icon`, no typed glyphs.
- Opening a list from the strip navigates with `state: { from: 'today' }` so its back button reads "Today".
- The strip shows in both Me and Everyone, above the empty state.

## Review Focus

- A list name 80 characters long, or one long word: the tile must not grow wider than 132px or push the strip.
- No partner yet, or a partner without a display name: the strip shows no partner tiles, or "Your partner's · …".
- A partner's private list must never appear (it is not stored, but `sharedLists` must still be the filter).
- Swiping the strip sideways must not scroll the whole page sideways (no horizontal page scroll at 375px).
- The strip's heading must not break screen-reader order: Lists comes before Overdue.

---

### Task 1: Shared list grouping and count wording

**Files:**
- Modify: `src/domain/selectors.ts`
- Modify: `src/screens/Lists.tsx` (use the helpers, output unchanged)
- Test: `tests/domain/selectors.test.ts`

**Interfaces:**
- Produces:
  - `export const SHOPPING_ID = '00000000-0000-4000-8000-000000000001'`
  - `export function groupLists(lists: List[], profiles: Profile[], me: string): { house: List[]; mine: List[]; theirs: List[] }`
  - `export function listCountLabel(list: List, items: Item[], today: string): string`

- [ ] **Step 1: Write the failing tests** in `tests/domain/selectors.test.ts`:
  - `groupLists` puts Shopping first in `house`, then other household lists by name; `mine` excludes household lists; `theirs` holds only the partner's shared non-household lists; with no partner profile `theirs` is `[]`.
  - `listCountLabel` gives `"2 to get"` for Shopping, `"3 open"` for a list with three open items, `"3 open · 1 overdue"` when one has a past due date; deleted and completed items are not counted.
- [ ] **Step 2: Run** `npx vitest run tests/domain/selectors.test.ts` — expect FAIL (not exported).
- [ ] **Step 3: Implement** both in `selectors.ts` (logic moved from `Lists.tsx`'s `house`/`mine`/`theirs` and `houseCount`; overdue via `isOverdue`). Make `Lists.tsx` use them and drop its local `SHOPPING` and `houseCount`.
- [ ] **Step 4: Run** `npx vitest run tests/domain tests/screens/lists.test.tsx` — expect PASS.
- [ ] **Step 5: Commit** `refactor: list grouping and count wording shared from selectors`.

### Task 2: The strip on Today

**Files:**
- Create: `src/components/ListsStrip.tsx`
- Modify: `src/screens/Today.tsx`, `src/theme/theme.css`
- Test: `tests/screens/today.test.tsx` (new `describe('lists strip')`; update heading-order assertions to start with "Lists")

**Interfaces:**
- Consumes: Task 1's `groupLists`, `listCountLabel`, `SHOPPING_ID`; `partnerName`; `useSheets().open({ sheet: 'newList' })`.
- Produces: `export function ListsStrip({ me, profiles, lists, items, today }: { me: string; profiles: Profile[]; lists: List[]; items: Item[]; today: string })`

- [ ] **Step 1: Write the failing tests** (seed: To do household, Shopping household, "Gift ideas" mine private, partner "Alex" shared "Garden", partner private "Surprise"):
  - A `region` named "Lists" appears before the Overdue section; it has a "See all" link/button that goes to `/lists`.
  - Its buttons, in order, are named for Shopping, To do, Gift ideas, Garden, then "New list"; "Surprise" is absent.
  - Shopping's tile says "to get"; Garden's says "Alex's · 0 open"; Gift ideas has the private lock (`aria-label` "Private").
  - Tapping Garden goes to `/list/<id>` with state `{"from":"today"}`.
  - Tapping "New list" opens the New list sheet (dialog named "New list").
  - The strip is present in Everyone too, and above "Nothing for you today" when empty.
- [ ] **Step 2: Run** `npx vitest run tests/screens/today.test.tsx` — expect FAIL.
- [ ] **Step 3: Implement** `ListsStrip` as a `<section aria-label="Lists">` with an `h2` "Lists", a "See all" button (`navigate('/lists')`), and a `<ul className="strip">` of `<li><button className="strip-tile">` (filled for Shopping); last tile dashed "New list". Place it in `Today.tsx` right after the switch / Everyone note, before the empty state. CSS: `.strip` flex, `overflow-x: auto`, `scroll-snap-type: x proximity`, hidden scrollbar, `margin: 0 -20px; padding: 0 20px` so tiles bleed to the edges; `.strip-tile` `flex: none; width: 132px; min-height: 96px`; name `-webkit-line-clamp: 2; overflow-wrap: anywhere`.
- [ ] **Step 4: Run** the full suite `npx vitest run` and `npx tsc --noEmit` — expect PASS.
- [ ] **Step 5: Commit** `feat(ui): a strip of lists at the top of Today`.
