# elList Mobile Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild elList's screens as a phone app: a Today screen (Me / Everyone), a Lists screen, a list screen with a ⋯ menu and fixed add bar, and bottom sheets for adding, editing, new lists and your profile, in the refreshed Rust and spice look.

**Architecture:** Front end only. The Dexie store, sync engine, Supabase RPCs and privacy rules are untouched; screens keep rendering from `useItems/useLists/useProfiles/useMe`. New pure selectors decide Today's contents; sheets are driven by router location state so the phone's back gesture closes them; a small toast store carries Undo and confirmations alongside the existing server notices.

**Tech Stack:** Vite 8, React 18, TypeScript (strict), react-router-dom 7 (HashRouter), Dexie + dexie-react-hooks, Vitest + Testing Library + fake-indexeddb, vite-plugin-pwa, `@fontsource/figtree` (new).

**Spec:** `docs/superpowers/specs/2026-12-09-mobile-redesign-design.md` (builds on `docs/superpowers/specs/2026-12-07-shared-lists-app-design.md`). Approved mockups: https://claude.ai/artifact/5nwc7THhkG9y65R8G4oXkP (visual reference; the spec wins where they differ).

## Global Constraints

- No changes under `supabase/`, `src/data/db.ts`, `src/data/sync.ts`, `src/data/server.ts`, `src/data/mutations.ts`. `src/data/listOps.ts` and `src/auth/useSession.ts` change only where a task says so.
- Online-only: create, rename, delete list; switch shared/private; change display name. Offline these show disabled with the text `Needs a connection`.
- Permissions: only the owner renames, deletes or switches privacy of their list; either person renames household lists; household lists can't be deleted or made private; on an item whose list is not stored locally (the partner's private list) only tick, untick and note are editable.
- The partner's name is their `display_name`; fallback `your partner` (initial `?`). With no partner profile at all: hide the partner option on Who buttons and the partner section on Lists; "Shared with <partner>" becomes "Shared". You are "You" in text and "Me" on who-buttons.
- Colour tokens exactly as spec §6.1 (light / dark): ground `#FBF5EF`/`#1C1114`, card `#FFFFFF`/`#2A1B1F`, card edge `#F1E3DA`/`#3A2A2E`, divider `#F3E7E0`/`#34252A`, ink `#2E1712`/`#F3E1DB`, soft `#8A5E52`/`#C4A39A`, accent `#A8382A` (ink `#FFFFFF`) / `#E0705A` (ink `#2A1410`), accent tint `#F6E1DA` text `#8E2A1E` / `#E0705A2A` text `#FFB8A6`, switch track `#F2E4DA`/`#2F2024`, partner `#8A5414` (ink `#FFFFFF`) / `#E9A24A` (ink `#2A1410`), danger `#A3241A`/`#FF9A8A`, leaves `#C9573A`,`#D98A3D` / `#E0705A`,`#E9A24A`. Flat grounds, no gradients. Light/dark follow `prefers-color-scheme`; no in-app switch.
- Figtree 400/600/700/800, bundled (no request to Google), system-ui fallback. Titles 28–30 px weight 800; section headings 14 px bold; row text 16 px semibold; second lines 13 px; nothing under 12 px.
- Every tap target ≥ 44×44 px; every input ≥ 16 px text; no `-webkit-tap-highlight-color`; `user-select: none` on buttons; safe-area insets top and bottom; sheets animate in ~220 ms and not at all under `prefers-reduced-motion: reduce`.
- Drawn line icons only (no emoji or typed symbols as icons). Cards 18 px radius; sheets 24 px top radius with a grabber; buttons and chips fully rounded.
- Copy fixed by the spec: `Me` / `Everyone`; `Jobs on shared lists, for both of you. Private lists stay out.`; section names `Overdue`, `Today`, `Coming up`, `Any time`, `Done today`; `n later` / `Show less`; `Yesterday` / `n days late`; `From <partner>`; `For the house`, `Yours`, `<Partner>'s`; `Needs a connection`; `What needs doing?`; `Add to <list>`; `Saturday` / `Next Saturday`; `Shared with <partner>` / `Private` cards with the spec's descriptions; `Create list`; `Delete list…`.
- Tests run with `npx vitest run`; types with `npx tsc --noEmit`. All existing data, sync, auth and DB tests keep passing untouched (except the `signOut` addition in Task 5).

## Review Focus

1. **The day changes while the app is open** (left open overnight, or reopened next morning from the background). Expect Today to re-bucket: yesterday's "Today" items move to Overdue without a reload. Pinned in Task 6 (`useToday`).
2. **Back gesture with a sheet open**, including over a list screen and a sheet opened then followed by a navigation. Expect back to close the sheet and stay on the screen underneath, and never to need two backs to leave a screen. Pinned in Task 3 (`useSheets`) and Task 9.
3. **The keyboard on iPhone covering the list's add bar.** Expect the add bar to sit just above the keyboard while typing. Pinned in Task 9 (`useKeyboardInset`) plus a manual check in Task 11.
4. **Ticking several items quickly.** Expect one Undo per tick, each restoring its own item, and none lost when toasts overlap. Pinned in Task 4.
5. **Partner with no display name, or no partner yet.** Expect "your partner" wording and no broken Who buttons or empty sections. Pinned in Tasks 1, 7 and 8.

---

### Task 1: Today rules (pure selectors)

**Files:**
- Create: `src/domain/today.ts`
- Modify: `src/domain/dates.ts` (add `localDateOf`, `overdueLabel`, `nextSaturday`), `src/domain/selectors.ts` (add `partnerOf`, `partnerName`, `partnerInitial`)
- Test: `tests/domain/today.test.ts`, `tests/domain/dates.test.ts`, `tests/domain/selectors.test.ts`

**Interfaces:**
- Produces:
  - `type TodayView = 'me' | 'everyone'`
  - `inView(view: TodayView, item: Item, lists: List[], me: string): boolean` — membership ignoring completion; caller filters ticked/deleted.
  - `todayItems(view, items, lists, me): Item[]` — unticked, not deleted, `inView`.
  - `interface TodaySections { overdue: Item[]; today: Item[]; comingUp: Item[]; later: Item[]; anyTime: Item[] }`
  - `bucketToday(items: Item[], today: string): TodaySections` — overdue `< today` (oldest first); today `=== today`; comingUp `today+1 … today+7`; later `> today+7`; anyTime no date. Dated buckets sort by due date then `created_at`; anyTime by `created_at`.
  - `doneToday(view, items, lists, me, today: string): Item[]` — not deleted, `completed_at !== null`, `localDateOf(completed_at) === today`, `inView`; newest first.
  - `localDateOf(iso: string): string` — local `YYYY-MM-DD` of a timestamp.
  - `overdueLabel(due: string, today: string): string` — `'Yesterday'` for 1 day, else `` `${n} days late` ``.
  - `nextSaturday(today: string): { date: string; label: 'Saturday' | 'Next Saturday' }`.
  - `partnerOf(profiles: Profile[], me: string): Profile | null`, `partnerName(profiles, me): string` (display name, else `'your partner'`), `partnerInitial(profiles, me): string` (first letter upper-cased, else `'?'`).

- [ ] **Step 1: Write the failing tests** in `tests/domain/today.test.ts`. Fixture: me `A`, partner `B`; lists `SH` shared (owner B), `HH` household, `MP` my private (owner A); `PP` absent (partner private). Tests:
  - `inView covers the spec visibility table` — one `it.each` row per spec §8 row, asserting `[me, everyone]`:
    `assignee A on SH → [true,true]`, `A on HH → [true,true]`, `A on MP → [true,false]`, `A on PP → [true,true]`, `B on SH → [false,true]`, `B on MP → [false,true]`, `null+date on SH → [true,true]`, `null+date on MP → [true,false]`, `null no date on SH → [false,false]`, `null no date on MP → [false,false]`, `B on PP → [false,false]`, `A on a deleted list → [false,false]`.
  - `todayItems drops ticked and deleted items`.
  - `bucketToday splits overdue, today, the next 7 days, later and undated` with dates today-3, today-1, today, today+1, today+7, today+8, null → overdue `[t-3, t-1]`, today `[t]`, comingUp `[t+1, t+7]`, later `[t+8]`, anyTime `[null]`.
  - `bucketToday breaks due-date ties by created_at`.
  - `doneToday keeps items ticked today in local time, newest first, and respects the view` — an item ticked today on MP appears for me, not for everyone; one ticked yesterday appears in neither.
- [ ] **Step 2:** Add to `tests/domain/dates.test.ts`: `overdueLabel('2026-12-08','2026-12-09') === 'Yesterday'`, `overdueLabel('2026-12-06','2026-12-09') === '3 days late'`; `nextSaturday('2026-12-09')` → `{ date: '2026-12-12', label: 'Saturday' }`, `nextSaturday('2026-12-12')` → `{ date: '2026-12-19', label: 'Next Saturday' }`, `nextSaturday('2026-12-13')` → `2026-12-19`; `localDateOf` of a timestamp built from `new Date(2026, 11, 9, 23, 30)` returns `'2026-12-09'`.
  Add to `tests/domain/selectors.test.ts`: `partnerName` returns the display name, `'your partner'` when it is null or the profile is missing; `partnerInitial` returns `'A'` / `'?'`; `partnerOf` returns null with only my profile.
- [ ] **Step 3:** Run `npx vitest run tests/domain`. Expected: FAIL (functions not defined).
- [ ] **Step 4:** Implement the functions with the signatures above. `inView` rules: a list is *visible* if stored and `deleted_at === null`; *absent* if not stored. Me: `(assignee === me && (absent || visible)) || (assignee === null && due_date !== null && visible)`. Everyone: `visible && (is_shared || is_household) && (assignee !== null || due_date !== null)` **or** `visible && !is_shared && !is_household && owner_id === me && assignee !== null && assignee !== me` **or** `absent && assignee === me`.
- [ ] **Step 5:** Run `npx vitest run tests/domain`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(domain): Today membership, buckets and date labels`.

### Task 2: Visual foundation

**Files:**
- Modify: `src/theme/theme.css` (replace the `:root` token blocks; add base and phone-behaviour rules), `src/main.tsx` (font imports), `index.html`, `vite.config.ts`, `package.json` (`@fontsource/figtree`)
- Create: `src/components/Icon.tsx`
- Test: `tests/components/icon.test.tsx`, `tests/lib/shell.test.ts`

**Interfaces:**
- Produces: CSS custom properties keeping today's names where they exist (`--bg`, `--card`, `--ink`, `--soft`, `--accent`, `--accent-ink`, `--chip`, `--chipink`, `--line`, `--leaf`, `--leaf2`, `--danger`, `--sheet`) plus `--edge`, `--divider`, `--track`, `--partner`, `--partner-ink`, all from Global Constraints (`--bg` becomes the flat ground; `--sheet` = card). `Icon({ name, size = 24, label }: { name: IconName; size?: number; label?: string })` where `IconName = 'today' | 'lists' | 'plus' | 'back' | 'chevron' | 'more' | 'lock' | 'people' | 'repeat' | 'calendar' | 'pencil' | 'bin' | 'close' | 'send'`; stroke `currentColor`, 24×24 viewBox; `aria-hidden="true"` without `label`, `role="img"` + `aria-label` with it.

- [ ] **Step 1: Write the failing tests.** `tests/components/icon.test.tsx`: `renders decorative by default` (svg has `aria-hidden="true"`); `labels the icon when given a label` (`getByRole('img', { name: 'Private' })`); `renders every icon name` (loop over the names, each renders an `svg` with at least one child). `tests/lib/shell.test.ts` (reads files with `node:fs`): `index.html has light and dark theme-color tags` (two `<meta name="theme-color"` with `media="(prefers-color-scheme: light)"` content `#FBF5EF` and dark `#1C1114`); `the service worker precaches woff2` (`vite.config.ts` globPatterns string contains `woff2`).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** `npm install @fontsource/figtree`; import `@fontsource/figtree/400.css`, `600.css`, `700.css`, `800.css` in `src/main.tsx`. Add `woff2` to `workbox.globPatterns`. Set manifest `theme_color` and `background_color` to `#FBF5EF`. In `index.html` replace the single theme-color with the two media tags. Write `Icon.tsx`. Replace the token blocks in `theme.css` and add: `body` font-family `'Figtree', system-ui, sans-serif`, flat `background: var(--bg)`; `-webkit-tap-highlight-color: transparent`; `button { user-select: none; -webkit-touch-callout: none; touch-action: manipulation }`; `input, textarea, select { font-size: max(16px, 1em) }`; `html, body { overscroll-behavior: none }`; `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important } }`. Keep old component classes for now (Task 11 removes the dead ones).
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit`. Expected: all PASS (the sign-in screens restyle through the shared tokens).
- [ ] **Step 5: Commit** `feat(ui): new colour tokens, bundled Figtree, icon set, phone basics`.

### Task 3: Sheets, choice buttons, confirm and toasts

**Files:**
- Create: `src/app/sheets.ts`, `src/components/Sheet.tsx`, `src/components/Choice.tsx`, `src/components/ConfirmSheet.tsx`, `src/components/Toasts.tsx`
- Modify: `src/components/OfflineBadge.tsx`, `src/theme/theme.css` (sheet, chip, segmented, toast, offline strip styles); delete `src/components/Notices.tsx` once `Toasts` renders notices
- Test: `tests/components/sheet.test.tsx`, `tests/components/choice.test.tsx`, `tests/components/toasts.test.tsx`, `tests/components/offline.test.tsx` (update)

**Interfaces:**
- Produces:
  - `type SheetState = { sheet: 'add' } | { sheet: 'item'; id: string } | { sheet: 'newList' } | { sheet: 'you' }`
  - `useSheets(): { current: SheetState | null; open(s: SheetState): void; close(): void }` — reads `useLocation().state?.sheet`; `open` = `navigate(location.pathname, { state: { sheet: s } })` (a push, same path); `close` = `navigate(-1)` when the current entry was pushed by `open` (flag `opened: true` in state), otherwise `navigate(location.pathname, { replace: true, state: null })`.
  - `clearSheetOnLoad()` hook-free helper or `useClearSheetOnLoad()` — on first mount replaces any `state.sheet` so a reload never reopens a sheet.
  - `Sheet({ label, onClose, children }: { label: string; onClose(): void; children: ReactNode })` — backdrop (click → `onClose`), `role="dialog"` `aria-modal` `aria-label={label}`, grabber (dragging it down more than 80 px calls `onClose`, via pointer events), Escape → `onClose`; slide-up animation class.
  - `ChipGroup<T extends string>({ label, options, value, onChange, clearable }: { label: string; options: { value: T; label: ReactNode }[]; value: T | null; onChange(v: T | null): void; clearable?: boolean })` — `role="group"`, buttons with `aria-pressed`; with `clearable`, tapping the selected one calls `onChange(null)`.
  - `Segmented<T extends string>({ label, options, value, onChange })` — `role="radiogroup"`, options `role="radio"` with `aria-checked`.
  - `ConfirmSheet({ title, body, confirmLabel, onConfirm, onCancel })` — local overlay (not history-tracked: Claude's call, back closes the sheet beneath), danger confirm button and `Cancel`.
  - `showToast(t: { message: string; action?: { label: string; run(): void }; ms?: number }): number` (default 5000 ms), `dismissToast(id: number)`, `<Toasts />` — renders active toasts newest last **and** the Dexie notices (existing merge-count and dismiss behaviour), in one stack above the bottom bar.

- [ ] **Step 1: Write the failing tests.**
  - `sheet.test.tsx` (inside `MemoryRouter` with a tiny harness that calls `useSheets`): `open pushes a state and renders the sheet`; `back closes the sheet and stays on the same path` (`act(() => navigate(-1))` via a harness button, pathname unchanged, dialog gone); `close() after open returns to the entry before it` (one back, not two); `backdrop click and Escape call onClose once`; `dragging the grabber down 100 px closes; 40 px does not`; `clicking inside the dialog does not close it`; `a sheet state present on first load is cleared` (start `MemoryRouter` with `initialEntries=[{ pathname: '/', state: { sheet: { sheet: 'you' } } }]`, expect no dialog).
  - `choice.test.tsx`: `ChipGroup marks the selected option with aria-pressed`; `tapping an option calls onChange with its value`; `clearable: tapping the selected option calls onChange(null)`; `Segmented exposes radios with aria-checked`.
  - `toasts.test.tsx` (fake timers): `showToast renders the message`; `the action runs and dismisses the toast`; `a toast disappears after its time`; `two toasts stack and each action affects only its own`; `renders a Dexie notice with its count and removes it on dismiss` (move the two existing Notices tests here).
  - `offline.test.tsx`: change the expectation for an empty outbox offline to `Offline` (no "0 waiting"); keep the others.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Styles: sheet backdrop `rgba(36,18,14,.42)`, sheet card `var(--card)`, 24 px top radius, `padding-bottom: calc(24px + env(safe-area-inset-bottom))`, grabber 40×5; chips 40 px tall pills (`var(--card)` + `var(--edge)` border; selected `var(--accent)`/`var(--accent-ink)`); segmented on `var(--track)` with a white (card) selected thumb; toasts as rounded cards with an optional accent text button.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): sheets with back support, choice buttons, confirm sheet, toasts`.

### Task 4: Task row with tick and Undo

**Files:**
- Modify: `src/components/TaskRow.tsx`, `src/theme/theme.css` (row styles)
- Test: `tests/components/taskrow.test.tsx`

**Interfaces:**
- Consumes: `overdueLabel`, `partnerName`, `partnerInitial` (Task 1); `Icon` (Task 2); `showToast` (Task 3).
- Produces: `TaskRow({ item, me, profiles, lists, today, variant, showDate, onOpen }: { item: Item; me: string; profiles: Profile[]; lists: List[]; today: string; variant: 'me' | 'everyone' | 'list'; showDate?: boolean; onOpen(item: Item): void })`.

- [ ] **Step 1: Write the failing tests** (fake timers, `completeItem`/`uncompleteItem` mocked):
  - `second line shows the list name`; `an item whose list is not stored shows "From Alex" and no list name`; `"From your partner" when the partner has no display name`.
  - `everyone variant adds "· You" / "· Alex" / "· Anyone", the day for dated items ("· Tomorrow"), and an initial circle (dashed for Anyone)`; `list variant shows the assignee initial only when assigned`.
  - `me variant with showDate shows a date pill ("Tomorrow"); without it, none`.
  - `overdue items say Yesterday / 3 days late instead of a date`.
  - `repeating items show a repeat icon labelled "Repeats weekly"`.
  - `ticking fills the circle, completes after ~250 ms and shows an Undo toast`; `Undo unticks that item`; `ticking two items quickly gives two toasts, each undoing its own item`.
  - `a ticked row unticks immediately when its circle is tapped`.
  - `tapping the text calls onOpen`; `the tick button is 44 px and labelled "Complete <text>"`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement: local `ticking` state → class `row ticking`, `setTimeout(250)` → `completeItem(id)` then `showToast({ message: 'Done: <text>', action: { label: 'Undo', run: () => uncompleteItem(id) } })`. If `completeItem` throws, clear `ticking` so the row comes back.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS (update `tests/screens/home.test.tsx` and `list.test.tsx` expectations only where they assert the old row markup; those files are replaced in Tasks 6 and 9).
- [ ] **Step 5: Commit** `feat(ui): task rows with who, overdue wording, tick animation and Undo`.

### Task 5: You sheet and sign-out without the browser dialog

**Files:**
- Create: `src/components/YouSheet.tsx`
- Modify: `src/auth/useSession.ts` (`signOut` gains an option)
- Test: `tests/components/yousheet.test.tsx`, `tests/auth/signin.test.tsx` (one new test)

**Interfaces:**
- Consumes: `Sheet`, `ConfirmSheet` (Task 3); `updateProfile` (listOps); `db.outbox.count()`.
- Produces: `signOut(opts?: { force?: boolean }): Promise<boolean>` — with `force: true` it skips `window.confirm`; default behaviour unchanged. `YouSheet({ onClose }: { onClose(): void })`.

- [ ] **Step 1: Write the failing tests.** `signin.test.tsx`: `signOut({ force: true }) does not ask even with unsynced changes`. `yousheet.test.tsx`: `shows my display name in an editable field`; `saving a new name calls updateProfile online`; `offline the name field is disabled with "Needs a connection"`; `Sign out with nothing waiting calls signOut({ force: true })`; `Sign out with 2 changes waiting asks in a confirm sheet first ("2 changes haven't synced yet and will be lost.") and signs out on confirm`; `Cancel in the confirm sheet does nothing`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): You sheet with name and sign-out`.

### Task 6: Today screen, bottom bar and app shell

**Files:**
- Create: `src/screens/Today.tsx`, `src/components/BottomBar.tsx`, `src/app/useToday.ts`, `src/app/SheetHost.tsx`
- Modify: `src/app/App.tsx` (routes and shell), `src/components/Greeting.tsx`, `src/theme/Leaves.tsx` (header placement only), `src/theme/theme.css`
- Delete: `src/screens/Home.tsx`, `src/components/Fab.tsx`, `tests/screens/home.test.tsx`
- Test: `tests/screens/today.test.tsx`, `tests/app/shell.test.tsx`, `tests/auth/signin.test.tsx` (update "shows Home" expectations to the Today screen)

**Interfaces:**
- Consumes: Tasks 1–5; existing `ItemSheet` (reworked in Task 10).
- Produces:
  - `useToday(): string` — `todayLocal()`, refreshed on `visibilitychange` (visible), `focus`, and by a timer set to the next local midnight.
  - `BottomBar()` — `NavLink` Today (`/`), raised `+` button (`aria-label="Add"`, opens `{ sheet: 'add' }`), `NavLink` Lists (`/lists`); current link `aria-current="page"`; height 84 px including the bottom safe area.
  - `SheetHost()` — renders the sheet for `useSheets().current`: `item` → `ItemSheet`, `you` → `YouSheet`; `add` and `newList` are added by Tasks 8 and 7.
  - Routes: `/` Today, `/list/:id` list, `*` → `/`. Today stores the view under localStorage key `ellist.todayView` (`'me' | 'everyone'`, default `'me'`).

- [ ] **Step 1: Write the failing tests.** `today.test.tsx` (seed Dexie like the old home test; me `Sam`, partner `Alex`):
  - `greets me by name with the date`; `shows Me and Everyone, starting on Me, and remembers the choice` (switch to Everyone, re-render, still Everyone).
  - `Me shows Overdue, Today, Coming up and Any time with counts, in that order`; `sections with no items are left out`.
  - `Everyone shows the explanation line and leaves out my private-list items`.
  - `an item from the partner's private list says "From Alex"` (both views).
  - `"n later" reveals later items and becomes "Show less"`.
  - `Done today (1) is collapsed; opening it shows the ticked item, which can be unticked`.
  - `with nothing for me it shows a calm empty state`.
  - `tapping an item opens the item sheet`; `my initial opens the You sheet`.
  - `when the day changes and the page becomes visible, today's item moves to Overdue` (fake timers: set system time, render, advance to next day, fire `visibilitychange`).
  - `the bottom bar shows Today as current; + opens the add sheet state; Lists links to /lists`.
  `tests/app/shell.test.tsx`: `unknown routes land on Today`; `a sheet in history state is not reopened on load`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement Today per spec §5.2 (header with leaves behind your initial; `Segmented` for Me/Everyone; sections from `bucketToday(todayItems(...))`; Coming up and later rows use `showDate`; Overdue heading in `var(--danger)`; `n later` toggle inside the Coming up card; `Done today (n)` collapsed row; empty state copy e.g. `Nothing for you today` plus the next upcoming item when there is one). Wire `App` `Signed` to render `HashRouter` → `OfflineBadge`, routes, `SheetHost`, `Toasts`; the bottom bar renders on `/` and `/lists` only. Move the Leaves to the Today header.
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): Today screen with Me/Everyone, bottom bar and app shell`.

### Task 7: Lists screen and new-list sheet

**Files:**
- Create: `src/screens/Lists.tsx`, `src/components/NewListSheet.tsx`
- Modify: `src/app/App.tsx` (route `/lists`), `src/app/SheetHost.tsx` (`newList`), `src/theme/theme.css`
- Delete: `src/components/ListTile.tsx`
- Test: `tests/screens/lists.test.tsx`

**Interfaces:**
- Consumes: `createList(name, isShared)`; `partnerOf/partnerName`; `Sheet`, `Segmented` or radio cards; `openCount`.
- Produces: `Lists()`; `NewListSheet({ onClose })` — on success `navigate('/list/<id>', { replace: true })` (replacing the sheet entry).

- [ ] **Step 1: Write the failing tests:**
  - `For the house shows Shopping and To do tiles with counts ("3 to get", "4 open · 1 overdue")`.
  - `Yours lists my lists with "Private · n open" / "Shared · n open"`; `Alex's lists the partner's shared lists with "Shared by Alex · n open"`; `the footer line names the partner`.
  - `with no partner profile the partner section is hidden`; `with no lists of mine, Yours invites a new list`.
  - `tapping a list opens it` (path `/list/<id>`).
  - `New list opens the sheet with Name focused and Shared selected`; `Create list calls createList(name, true) and opens the new list`; `choosing Private calls createList(name, false)`; `Create is disabled with empty name`; `offline: disabled with "Needs a connection"`; `a failure shows "Couldn't create the list. Try again."`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement per spec §5.3 and §5.7.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): Lists screen and new-list sheet with shared/private choice`.

### Task 8: Add sheet

**Files:**
- Create: `src/components/AddSheet.tsx`
- Modify: `src/app/SheetHost.tsx` (`add`), `src/theme/theme.css`
- Test: `tests/components/addsheet.test.tsx`

**Interfaces:**
- Consumes: `addItem({ listId, text, assigneeId, dueDate, repeat, repeatAssign })`; `nextSaturday`, `todayLocal`; `ChipGroup`, `Segmented`, `Sheet`, `showToast`; `partnerOf`.
- Produces: `AddSheet({ onClose }: { onClose(): void })` — default list To do (`00000000-0000-4000-8000-000000000002`).

- [ ] **Step 1: Write the failing tests:**
  - `opens with the text field focused, To do selected, Anyone selected and no date`.
  - `lists household lists first, then mine (padlock on private), then the partner's shared lists`.
  - `When offers Today, Tomorrow, Saturday and Pick; on a Saturday it reads Next Saturday`; `tapping the selected day clears it`; `Pick sets the date from the date input`.
  - `Who offers Anyone, Me and Alex; no partner option without a partner profile`.
  - `Repeat expands to Never…Yearly; choosing Weekly with no date sets today`; `Next time appears only with a repeat and a person, defaulting to the same person`.
  - `Add is disabled until there is text`.
  - `Add calls addItem with exactly the chosen list, text, assignee, date, repeat and repeat-assign`.
  - `after adding: text clears, the list stays, the other choices reset, the field keeps focus, and "Added to To do" shows`.
  - `the button reads "Add to <list>"`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement per spec §5.5 (list row scrolls horizontally; Pick uses a visually hidden `<input type="date">` opened with `showPicker()` where available, else focused).
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): add sheet with list, when, who and repeat`.

### Task 9: List screen with menu, inline rename and fixed add bar

**Files:**
- Modify: `src/screens/ListScreen.tsx`, `src/components/QuickAdd.tsx` → rename to `src/components/AddBar.tsx`, `src/app/App.tsx` (redirect `/list/:id/settings` → `/list/:id`), `src/theme/theme.css`
- Create: `src/app/useKeyboardInset.ts`
- Delete: `src/screens/ListSettings.tsx`, `src/components/ShowCompleted.tsx`, `tests/screens/list.test.tsx` sections for ListSettings/QuickAdd (rewrite the file)
- Test: `tests/screens/list.test.tsx` (rewritten)

**Interfaces:**
- Consumes: `renameList`, `setListShared`, `deleteList`; `TaskRow` (`variant: 'list'`); `ConfirmSheet`; `Icon`.
- Produces: `AddBar({ listId, listName })`; `useKeyboardInset(): void` — sets `--kb` on `document.documentElement` from `visualViewport` (`innerHeight - visualViewport.height - visualViewport.offsetTop`, min 0); the add bar uses `bottom: var(--kb, 0px)`.

- [ ] **Step 1: Write the failing tests:**
  - `shows the name and "Shared with Alex · 2 open" / "Private · n open" / "For the house · n open" / "Alex's list · n open"`.
  - `back goes to the previous screen; it reads "Lists" by default and "Today" when the list was opened with location state `{ from: 'today' }``.
  - `owner's ⋯ menu offers Rename, Make private, Delete list…`; `on a private list it offers Make shared`; `household: Rename only`; `the partner's shared list has no ⋯ button`.
  - `Rename turns the title into a field; Enter saves via renameList; Cancel restores`.
  - `Make private calls setListShared(id, false)`.
  - `Delete list… asks in a confirm sheet; confirming calls deleteList and goes to /lists; cancelling does nothing`.
  - `offline, the menu actions are disabled with "Needs a connection"`.
  - `"2 done" appears only when something is ticked and reveals the ticked items newest first`.
  - `the add bar says "Add to <list>", adds on Enter, clears and keeps focus; whitespace is ignored`; `the send button adds too`.
  - `/list/:id/settings redirects to the list`.
  - `useKeyboardInset sets --kb from visualViewport` (stub `window.visualViewport` with `height`, `offsetTop`, `addEventListener`).
  - `back from a list with an item sheet open closes the sheet and stays on the list`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement per spec §5.4; the menu is a popover anchored under the ⋯ button that closes on outside tap or Escape.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): list screen with ⋯ menu, inline rename and fixed add bar`.

### Task 10: Item sheet

**Files:**
- Modify: `src/components/ItemSheet.tsx`, `src/theme/theme.css`
- Test: `tests/components/itemsheet.test.tsx` (moves and rewrites the old ItemSheet tests)

**Interfaces:**
- Consumes: `patchItem`, `deleteItem`, `completeItem/uncompleteItem`; `canEditFully`, `listNameFor`, `partnerName`; `Sheet`, `ChipGroup`, `Segmented`, `ConfirmSheet`, `nextSaturday`.
- Produces: `ItemSheet({ itemId, onClose })` (same signature as today).

- [ ] **Step 1: Write the failing tests:**
  - `shows the text large and "In House jobs · added by you"`; `for an item whose list is not stored: "From Alex"`.
  - `the list name is a link that opens the list, passing { from: 'today' } when opened from Today` (replacing the sheet entry, so back from the list returns to Today).
  - `the large tick at the top completes the item and closes the sheet; on a ticked item it unticks`.
  - `text saves on blur and on Enter, not while typing; empty text restores the old text`.
  - `Who buttons save assignee_id (Anyone → null, Me → me, Alex → partner)`.
  - `with a date, When shows a date pill and a clear ×; clearing also clears the repeat`; `without a date, When offers Today, Tomorrow, Saturday, Pick`.
  - `Repeat offers Never, Daily, Weekly and More… revealing Fortnightly, Monthly, Yearly; choosing one with no date sets today`.
  - `Next time shows only with a repeat and a person and saves repeat_assign`.
  - `note saves on blur`.
  - `Delete asks in a confirm sheet, then deletes and closes`; `cancel keeps it`.
  - `partner-private item: only the tick and note are editable; other rows are plain text; no Delete`.
  - `Done closes`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement per spec §5.6.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): item sheet with tap choices`.

### Task 11: Clean-up and verification

**Files:**
- Modify: `src/theme/theme.css` (remove classes no component uses: `.home`, `.tabs`, `.tab`, `.sec`, `.lists`, `.tile`, `.fab`, `.fab-menu`, `.signout`, `.listscreen`-era rules, `.settings-row`, `.quickadd`, old `.sheet*` rules superseded in Task 3), `README.md` (feature list and screens), any leftover imports
- Test: whole suite

- [ ] **Step 1:** Search for each class in `src/` (`git grep -n "className=.*<name>"`) and remove the unused ones; remove now-unused exports flagged by `npx tsc --noEmit`.
- [ ] **Step 2:** Run `npx vitest run` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 3:** Run `npm run build`. Expected: success; `ls dist/assets/*.woff2` lists Figtree files and `grep -c woff2 dist/sw.js` is at least 1.
- [ ] **Step 4:** Manual check in the browser pane at 375×812, light and dark, with seeded data (fake session + Dexie seed as used during the audit): Today (Me, Everyone, empty), Lists, a list (menu open, rename, done row), add sheet, item sheet, new-list sheet, You sheet, confirm sheet, offline strip, toasts. Check: no horizontal scroll, long item and list names wrap, every control ≥ 44 px, nothing under the bottom bar, add bar above the on-screen keyboard (emulate by stubbing `visualViewport` height), focus outlines visible.
- [ ] **Step 5:** Update `README.md` (what the app does now: Today Me/Everyone, Lists, sheets) and commit `chore(ui): remove the old screens' styles; README for the redesign`.
