# Blossom (Shared Lists App): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a phone-first, installable, local-first web app that lets two people share lists and tasks. It uses private lists, assignment, due dates, repeating chores, and a cherry blossom theme, with Supabase as the backend.

**Architecture:**
- **All writes go through Postgres functions (RPCs).** These functions:
  - are idempotent, using client-generated mutation ids,
  - check permissions themselves,
  - resolve edit clashes field by field.
- **Reads go through one function, `pull_changes`, which is protected by row-level security (RLS).** It returns:
  - the rows that changed since the last pull,
  - the full set of ids the user can see, so the client can drop rows that are no longer visible to them.
- **The client is local-first:**
  - Dexie (IndexedDB) holds the data the UI renders.
  - An outbox queue holds the user's changes until they reach the server.
  - The sync engine pushes the outbox first, then pulls.
  - Supabase Realtime only "pokes" the client to sync sooner.
- **Database tests run in PGlite** (Postgres compiled to WebAssembly), with a small `auth` shim. Running every test only needs `npm test`, with no Docker or Supabase account, so it also works from claude.ai/code in the browser.

**Tech Stack:**
- Vite, React 18 and TypeScript
- react-router (HashRouter)
- Dexie and dexie-react-hooks
- @supabase/supabase-js v2
- uuid (v4/v5)
- vite-plugin-pwa
- Vitest, @testing-library/react, fake-indexeddb
- @electric-sql/pglite with the `uuid_ossp` contrib extension
- Hosting: GitHub Pages, deployed by a GitHub Actions workflow

**Spec:** `docs/superpowers/specs/2026-12-07-shared-lists-app-design.md` (read it before starting any task)

## Global Constraints

- Exactly two accounts. Public sign-up is disabled in Supabase. The two people are invited from the Supabase dashboard, and the client always calls `signInWithOtp` with `shouldCreateUser: false`. No email address appears in the code.
- No person's name is ever hard-coded in the UI.
  - The current user is always shown as **"You"**.
  - The other person is shown by their profile `display_name`.
  - An unassigned task is shown as **"Anyone"**.
  - The tabs are labelled **"Mine"** and **"Shared"**.
- UK English and UK date formats: "Mon 7 Dec", and "Monday 7 December" in the greeting.
- Light theme is "Blush & petals", with accent `#e46b8a`. Dark theme is "Night sakura", with accent `#ff8fb1`. The app follows `prefers-color-scheme`.
- Repeat options are exactly: `daily`, `weekly`, `fortnightly`, `monthly`, `yearly`. A repeat needs a due date.
- "Who gets it next time" options: `same` (the default) and `anyone`.
- New lists are shared by default.
- The household lists are named **"Shopping"** and **"To do"**. They have no owner, are always shared, and can't be deleted or made private. Either person can rename them.
- Ticked items are hidden. Every list and tab shows a **"Show completed (n)"** control.
- These work offline: tick, untick, add, edit and delete items. These need a connection: creating, renaming, deleting or changing the privacy of a list, and editing the profile.
- Field limits *(plan's call)*:
  - item `text`: 1 to 500 characters after trimming
  - `note`: up to 1000 characters
  - list `name`: 1 to 80 characters
  - `display_name`: 1 to 40 characters
- Free tiers only. There are no server processes other than Supabase.
- **Plan's call (differs from the spec, tell the owner):**
  - **Sign-in.** On iPhone, a magic link opens in Safari, not in the installed home-screen app, which has its own separate storage. So the sign-in email includes both the link **and** a 6-digit code, and the sign-in screen accepts the code.
  - **Opaque list id.** An item assigned from the other person's private list does carry its `list_id`. That id is a random UUID: the list's name and the list's other items are never readable.

## Review Focus

1. **The same tick arrives more than once.** This happens when an offline tick is replayed, or both phones tick the same repeating chore. Exactly one next occurrence must exist. *(Tested in Tasks 3 and 6.)*
2. **An item added offline that hasn't synced yet.** A pull happening before the push must not delete it or roll it back on the phone. *(Tested in Task 6.)*
3. **Access is taken away from the other person.** For example, the owner makes a list private, or unassigns an item from a private list. The item must disappear from the other person's phone at the next sync. *(Tested in Tasks 4 and 6.)*
4. **A repeating chore ticked late, or a monthly chore on the 31st.** The next due date must land on today or later, and Jan 31 monthly must become Feb 28. *(Tested in Tasks 3 and 5, using the same fixture file for both.)*
5. **A change the server refuses** (for example, the list went private while offline). The change must be dropped with a notice, never retried forever, and must not block the rest of the queue. *(Tested in Task 6.)*

---

## File Structure

```
supabase/
  migrations/
    0001_schema.sql         tables, constraints, profile trigger
    0002_access.sql         helper functions, RLS policies, grants
    0003_item_rpcs.sql      add/patch/complete/uncomplete/delete item
    0004_list_rpcs.sql      list + profile RPCs, pull_changes
    0005_seed_realtime.sql  household lists, realtime publication (guarded)
tests/
  db/harness.ts             PGlite + auth shim + migrations + asUser()
  db/auth_shim.sql          test-only auth schema, roles
  db/privacy.test.ts
  db/items.test.ts
  db/lists.test.ts
  fixtures/recurrence-cases.json
src/
  lib/supabase.ts           Supabase client from env
  domain/types.ts           Profile, List, Item, Repeat, RepeatAssign
  domain/dates.ts           todayLocal, formatDue, isOverdue, greeting
  domain/recurrence.ts      nextDueDate, nextOccurrenceId
  domain/selectors.ts       myTasks, sharedTasks, myLists, sharedLists, permissions
  data/db.ts                Dexie schema
  data/server.ts            SyncServer interface + Supabase implementation
  data/mutations.ts         offline-capable item mutations (local apply + outbox)
  data/listOps.ts           online-only list/profile operations
  data/sync.ts              SyncEngine
  data/hooks.ts             React hooks over Dexie + engine status
  auth/SignIn.tsx, auth/ProfileSetup.tsx, auth/useSession.ts
  theme/theme.css, theme/Blossoms.tsx
  components/Greeting.tsx, TaskRow.tsx, ListTile.tsx, QuickAdd.tsx,
             ItemSheet.tsx, ShowCompleted.tsx, OfflineBadge.tsx, Fab.tsx, Notices.tsx
  screens/Home.tsx, screens/ListScreen.tsx, screens/ListSettings.tsx
  app/App.tsx, main.tsx
public/icon.svg
.github/workflows/deploy.yml
README.md
```

---

### Task 1: Project scaffold and repository

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/app/App.tsx`, `.gitignore`, `.env.example`, `README.md`, `tests/smoke.test.tsx`
- Keep: `docs/superpowers/specs/…`, `docs/superpowers/plans/…`

**Interfaces:**
- Produces:
  - npm scripts `dev`, `build`, `test` (`vitest run`), `test:watch`, `typecheck` (`tsc --noEmit`)
  - env variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`

- [ ] **Step 1:** Initialise git (`git init -b main`).
  - Scaffold Vite React-TS in place.
  - Add dev dependencies: `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`, `fake-indexeddb`, `@electric-sql/pglite`.
  - Add dependencies: `react-router-dom`, `dexie`, `dexie-react-hooks`, `@supabase/supabase-js`, `uuid`.
  - Vitest config:
    - `environment: 'jsdom'` by default
    - `tests/db/**` uses `// @vitest-environment node`
    - `setupFiles` imports `fake-indexeddb/auto` and `@testing-library/jest-dom/vitest`
  - `.gitignore` covers `node_modules`, `dist`, `.env*` except `.env.example`, and `.superpowers/`.
- [ ] **Step 2: Write the failing smoke test.** In `tests/smoke.test.tsx`, render `<App />` and assert `screen.getByText(/Blossom/)` is present.
- [ ] **Step 3:** Run `npm test`. Expected: FAIL, because App doesn't render "Blossom" yet.
- [ ] **Step 4:** Make `App` render a placeholder `<h1>Blossom</h1>`. Write a `README.md` with a one-paragraph description, the `npm` commands, and a "Setup" section that Task 11 fills in.
- [ ] **Step 5:** Run `npm test && npm run typecheck`. Expected: PASS, with no type errors.
- [ ] **Step 6: Commit.** Run `git add -A && git commit -m "chore: scaffold Blossom app"`. Then **ask the owner** before creating the private GitHub repo and pushing: `gh repo create blossom --private --source . --push`. The repo name is the owner's choice.

---

### Task 2: Database schema, access rules and PGlite test harness

**Files:**
- Create: `supabase/migrations/0001_schema.sql`, `supabase/migrations/0002_access.sql`, `tests/db/auth_shim.sql`, `tests/db/harness.ts`, `tests/db/privacy.test.ts`

**Interfaces:**
- Produces, in SQL:
  - `profiles(id uuid pk → auth.users, display_name text null check 1..40 chars, created_at)`
  - `lists(id uuid pk, name text check 1..80, owner_id uuid null → profiles, is_household bool not null default false, is_shared bool not null default true, created_at, updated_at timestamptz not null default clock_timestamp(), deleted_at timestamptz null)`. Constraints: `check (is_household = (owner_id is null))` and `check (not is_household or is_shared)`.
  - `items(id uuid pk, list_id uuid not null → lists, text check 1..500, assignee_id uuid null → profiles, due_date date null, repeat text null check in (…five…), repeat_assign text not null default 'same' check in ('same','anyone'), note text null check ≤1000, completed_at timestamptz null, completed_by uuid null, created_by uuid not null, created_at, updated_at timestamptz not null default clock_timestamp(), deleted_at timestamptz null, field_clock jsonb not null default '{}')`. Constraint: `check (repeat is null or due_date is not null)`.
  - `applied_mutations(id uuid pk, user_id uuid not null, applied_at timestamptz default now())`
  - a trigger on `auth.users` insert that creates an empty `profiles` row
  - a `before update` trigger on `lists` and `items` that sets `updated_at = clock_timestamp()`
  - helper functions, all `stable security definer set search_path = public`:
    - `is_member() → bool`
    - `can_see_list(p_list_id uuid) → bool`: the user is a member AND the list is household OR shared OR owned by `auth.uid()`
    - `can_edit_item(p_list_id uuid) → bool`: the same as `can_see_list`
- Produces, in TypeScript (`tests/db/harness.ts`):
  - `createTestDb(): Promise<PGlite>`
  - `addUser(db, id: string, displayName: string): Promise<void>`
  - `asUser<T>(db, userId: string | null, fn: () => Promise<T>): Promise<T>`
  - `USER_A`, `USER_B`, `STRANGER` uuid constants

- [ ] **Step 1: Write the harness.** `auth_shim.sql` creates:
  - schema `auth`
  - table `auth.users(id uuid pk, email text)`
  - `auth.uid()` returning `nullif(current_setting('request.jwt.claim.sub', true), '')::uuid`
  - roles `anon` and `authenticated` (each `if not exists`)

  `createTestDb` does the following, in order:
  1. Starts PGlite with `extensions: { uuid_ossp }`.
  2. Runs `create extension "uuid-ossp"`.
  3. Runs the shim.
  4. Runs every `supabase/migrations/*.sql` in name order.

  `asUser` runs `set role authenticated` and `select set_config('request.jwt.claim.sub', $1, false)`, runs `fn`, then runs `reset role` in a `finally`. Passing `null` means anonymous: role `anon` with an empty claim.

  **First check that RLS is enforced under `set role` in PGlite.** If the first privacy test can't fail for the right reason, stop and report: the fallback is `supabase start` with pgTAP.
- [ ] **Step 2: Write the failing privacy tests** in `tests/db/privacy.test.ts`. Setup: B owns a private list `L` with items `i1` (assigned to A) and `i2` (unassigned). B also owns a shared list `S` with item `s1`. Insert the setup rows as the superuser, outside `asUser`.
```ts
it('partner cannot see a private list or its unassigned items', async () => {
  const rows = await asUser(db, USER_A, () => db.query('select id from lists where id = $1', [L]))
  expect(rows.rows).toHaveLength(0)
  const items = await asUser(db, USER_A, () => db.query('select id from items where list_id = $1', [L]))
  expect(items.rows.map(r => r.id)).toEqual([i1])        // only the assigned one
})
it('owner sees their private list and all its items', /* B sees L, i1, i2 */)
it('both see shared and household lists and their items', /* A and B see S, s1 */)
it('a signed-in non-member sees nothing', /* STRANGER has an auth.users row but no profile → 0 rows everywhere */)
it('authenticated users cannot write tables directly', async () => {
  await expect(asUser(db, USER_A, () => db.query("update items set text='x' where id=$1", [s1]))).rejects.toThrow(/permission denied/)
  // likewise insert into lists, delete from items
})
```
  Note the trigger case: a non-member *does* get a profile created on insert in the real system. In tests, `STRANGER` is inserted into `auth.users` and then its profile is deleted, so `is_member()` is false.
- [ ] **Step 3:** Run `npx vitest run tests/db/privacy.test.ts`. Expected: FAIL, because the migrations don't exist yet.
- [ ] **Step 4: Write `0001_schema.sql` and `0002_access.sql`.**
  - Enable RLS on all four tables.
  - SELECT policies for `authenticated`:
    - `profiles`: `is_member()`
    - `lists`: `can_see_list(id)`
    - `items`: `can_see_list(list_id) or assignee_id = auth.uid()`, ANDed with `is_member()`
    - `applied_mutations`: no policy
  - Grants: `revoke all on all tables in schema public from anon, authenticated`, then `grant select on profiles, lists, items to authenticated`.
- [ ] **Step 5:** Run `npx vitest run tests/db/privacy.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `feat(db): schema, row-level security and PGlite test harness`

---

### Task 3: Item mutation functions (idempotent, field-level clash rules, repeats exactly once)

**Files:**
- Create: `supabase/migrations/0003_item_rpcs.sql`, `tests/fixtures/recurrence-cases.json`, `tests/db/items.test.ts`

**Interfaces:**
- Consumes: the Task 2 tables and helpers.
- Produces. Every function below is `security definer`, granted to `authenticated` only, returns `void`, and starts by skipping the call if `p_mutation_id` is already in `applied_mutations`.
  - `add_item(p_mutation_id uuid, p_item_id uuid, p_list_id uuid, p_text text, p_assignee_id uuid, p_due_date date, p_repeat text, p_repeat_assign text, p_note text, p_client_ts timestamptz)`
  - `patch_item(p_mutation_id uuid, p_item_id uuid, p_patch jsonb, p_client_ts timestamptz)`. Allowed keys: `text`, `assignee_id`, `due_date`, `repeat`, `repeat_assign`, `note`.
  - `complete_item(p_mutation_id uuid, p_item_id uuid, p_today date, p_client_ts timestamptz)`
  - `uncomplete_item(p_mutation_id uuid, p_item_id uuid, p_client_ts timestamptz)`
  - `delete_item(p_mutation_id uuid, p_item_id uuid)`
  - SQL helper `next_due_date(p_due date, p_repeat text, p_today date) → date`
- Errors use `raise exception` with these messages. The client relies on these exact strings.
  - `'forbidden'`: the caller can't do this.
  - `'not_found'`: the caller can't see the item or list.
  - `'invalid'`: a constraint, unknown patch key, or bad repeat value.
- The next occurrence's id is `uuid_generate_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8', p_item_id::text || ':next')`.

**Rules (from the spec):**
- **Full editors** are callers for whom `can_edit_item(list_id)` is true. They may do anything.
- **Assignee-only callers** (an item on the other person's private list that's assigned to them) may only:
  - call `complete_item` and `uncomplete_item`,
  - call `patch_item` with the key `note` alone.

  Anything else from them raises `'forbidden'`.
- **Field clashes.** For each patched field, the change applies only if `p_client_ts > coalesce((field_clock->>field)::timestamptz, '-infinity')`. When it applies, store `p_client_ts` in `field_clock`.
- **Deleted items.** On a deleted item, every call except `delete_item` is a silent no-op, because delete wins.
- **Ticking off.** `complete_item` on an item that's already completed is a no-op. Otherwise:
  1. Set `completed_at = p_client_ts` and `completed_by = auth.uid()`.
  2. If `repeat` is set, insert the next occurrence `on conflict (id) do nothing`. It copies `list_id`, `text`, `repeat`, `repeat_assign` and `note`. Its `due_date` is `next_due_date(due_date, repeat, p_today)`. Its `assignee_id` is the same person when `repeat_assign = 'same'`, otherwise null. Its `created_by` is the original item's `created_by`.
- **Next due date.** Add the interval (`1 day`, `7 days`, `14 days`, `1 month`, `1 year`). Then keep adding it while the result is `< p_today`. Always add months to the **original** due date (`due + n * interval '1 month'`), so Jan 31 gives Feb 28 and then Mar 31.
- **Unticking.** `uncomplete_item` clears `completed_at` and `completed_by`. If a next occurrence was already created, it is left alone *(plan's call)*.

- [ ] **Step 1: Write the recurrence fixture** `tests/fixtures/recurrence-cases.json`, an array of `{due, repeat, today, expected}`:
```json
[
  {"due":"2026-12-01","repeat":"weekly","today":"2026-12-01","expected":"2026-12-08"},
  {"due":"2026-12-01","repeat":"weekly","today":"2026-12-20","expected":"2026-12-22"},
  {"due":"2026-12-01","repeat":"daily","today":"2026-11-30","expected":"2026-12-02"},
  {"due":"2026-12-01","repeat":"fortnightly","today":"2026-12-01","expected":"2026-12-15"},
  {"due":"2026-01-31","repeat":"monthly","today":"2026-01-31","expected":"2026-02-28"},
  {"due":"2026-01-31","repeat":"monthly","today":"2026-03-01","expected":"2026-03-31"},
  {"due":"2028-02-29","repeat":"yearly","today":"2028-02-29","expected":"2029-02-28"},
  {"due":"2026-12-07","repeat":"monthly","today":"2027-03-10","expected":"2027-04-07"}
]
```
- [ ] **Step 2: Write the failing tests** in `tests/db/items.test.ts`:
```ts
it.each(cases)('next_due_date $due $repeat today=$today → $expected', async c => {
  const r = await db.query('select next_due_date($1,$2,$3)::text d', [c.due, c.repeat, c.today])
  expect(r.rows[0].d).toBe(c.expected)
})
it('add_item replayed with the same mutation id inserts once', /* call twice → count = 1 */)
it('add_item into partner private list is forbidden', /* A → B's L → rejects /forbidden/ */)
it('older patch does not overwrite a newer field', async () => {
  // patch text 'new' at T2, then text 'old' at T1 (<T2) → text stays 'new'; a note patch at T1 still applies
})
it('assignee-only can edit note but not text, and cannot delete', /* A on i1: note ok; text → /forbidden/; delete_item → /forbidden/ */)
it('completing a repeating item twice creates exactly one next occurrence', async () => {
  // weekly item due 2026-12-01; A completes (mutation m1), B completes (mutation m2), A replays m1
  // → exactly one row with id = v5(item:next), due 2026-12-08, completed_at null
})
it('repeat_assign anyone makes the next occurrence unassigned', /* next.assignee_id === null */)
it('repeat_assign same keeps the assignee', /* next.assignee_id === original */)
it('delete wins over a later complete', /* delete, then complete → still deleted, no next occurrence */)
it('patch with unknown key is invalid', /* {"colour":"red"} → /invalid/ */)
```
- [ ] **Step 3:** Run `npx vitest run tests/db/items.test.ts`. Expected: FAIL, because the functions don't exist yet.
- [ ] **Step 4:** Write `0003_item_rpcs.sql` following the rules above.
  - Revoke `execute` from `public` and `anon`, and grant it to `authenticated`.
  - Every function first checks `is_member()`, and raises `'forbidden'` if the caller isn't a member.
- [ ] **Step 5:** Run `npx vitest run tests/db`. Expected: PASS.
- [ ] **Step 6: Commit.** `feat(db): item mutation functions with idempotency and repeats`

---

### Task 4: List and profile functions, pull_changes, seed and realtime

**Files:**
- Create: `supabase/migrations/0004_list_rpcs.sql`, `supabase/migrations/0005_seed_realtime.sql`, `tests/db/lists.test.ts`

**Interfaces:**
- Produces:
  - `create_list(p_list_id uuid, p_name text, p_is_shared bool default true)`
  - `rename_list(p_list_id uuid, p_name text)`. Allowed for the owner, or anyone if the list is a household list.
  - `set_list_shared(p_list_id uuid, p_is_shared bool)`. Owner only, and never on household lists.
  - `delete_list(p_list_id uuid)`. Owner only, and never on household lists. Sets `deleted_at` on the list and on all of its items.
  - `update_profile(p_display_name text)`
  - `pull_changes(p_since timestamptz) → jsonb`. This one is `security invoker`, so RLS applies. It returns `{ server_time, profiles: [...], lists: [...], items: [...], visible_list_ids: uuid[], visible_item_ids: uuid[] }`.
    - `lists` and `items` include rows with `updated_at > p_since - interval '10 seconds'`, deleted rows included. If `p_since` is null, they include all rows.
    - `profiles` is always all rows. There are only two.
    - The `visible_*` arrays hold the ids of every visible row that isn't deleted.
  - Household list ids: Shopping is `00000000-0000-4000-8000-000000000001`, and To do is `00000000-0000-4000-8000-000000000002`.
  - Errors use the same strings as Task 3.

- [ ] **Step 1: Write the failing tests** in `tests/db/lists.test.ts`:
```ts
it('create_list defaults to shared and owned by caller')
it('non-owner cannot rename, delete or change privacy of a list', /* each → /forbidden/ */)
it('either person can rename a household list; nobody can delete it or make it private')
it('delete_list marks the list and its items deleted')
it('pull_changes drops visibility when a list goes private', async () => {
  // B's shared list S has s1 (unassigned) and s2 (assigned to A); B: set_list_shared(S,false)
  const p = await asUser(db, USER_A, () => db.query('select pull_changes(null) p'))
  expect(p.rows[0].p.visible_list_ids).not.toContain(S)
  expect(p.rows[0].p.visible_item_ids).toContain(s2)
  expect(p.rows[0].p.visible_item_ids).not.toContain(s1)
})
it('pull_changes with a cursor returns only recent rows plus tombstones')
it('seeded household lists exist and are visible to both')
```
- [ ] **Step 2:** Run `npx vitest run tests/db/lists.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Write `0004_list_rpcs.sql` and `0005_seed_realtime.sql`.
  - The seed inserts the two household lists `on conflict do nothing`.
  - The realtime step is wrapped in `do $$ begin if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then alter publication supabase_realtime add table lists, items; end if; end $$;`, so the migration also runs in PGlite.
- [ ] **Step 4:** Run `npx vitest run tests/db`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(db): list functions, pull_changes, household lists`

---

### Task 5: Domain logic (types, dates, recurrence, selectors)

**Files:**
- Create: `src/domain/types.ts`, `src/domain/dates.ts`, `src/domain/recurrence.ts`, `src/domain/selectors.ts`, and the matching `tests/domain/*.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`:
    - `type Repeat = 'daily'|'weekly'|'fortnightly'|'monthly'|'yearly'`
    - `type RepeatAssign = 'same'|'anyone'`
    - `interface Profile { id: string; display_name: string|null }`
    - `interface List { id; name; owner_id: string|null; is_household: boolean; is_shared: boolean; updated_at: string; deleted_at: string|null }`
    - `interface Item { id; list_id; text; assignee_id: string|null; due_date: string|null /* YYYY-MM-DD */; repeat: Repeat|null; repeat_assign: RepeatAssign; note: string|null; completed_at: string|null; completed_by: string|null; created_by: string; created_at: string; updated_at: string; deleted_at: string|null }`
  - `dates.ts`:
    - `todayLocal(now?: Date): string`
    - `isOverdue(due: string|null, today: string): boolean`
    - `formatDue(due: string, today: string): string`
    - `greeting(now: Date): { hello: string; date: string }`
  - `recurrence.ts`:
    - `nextDueDate(due: string, repeat: Repeat, today: string): string`. Must match the SQL version.
    - `nextOccurrenceId(itemId: string): string`, which is `uuidv5(itemId + ':next', '6ba7b811-9dad-11d1-80b4-00c04fd430c8')`
  - `selectors.ts`. Every function filters out deleted items. Task lists are sorted by `compareTasks`.
    - `myTasks(items, me, {completed}): Item[]`: items assigned to me.
    - `sharedTasks(items, lists, me, {completed}): Item[]`: items on a visible shared or household list that have an assignee or a due date.
    - `myLists(lists, me): List[]`: lists with `owner_id === me`.
    - `sharedLists(lists): List[]`: lists that are shared or household.
    - `openCount(items, listId): number`
    - `completedCount(items): number`
    - `compareTasks(today)`: overdue first, then by ascending due date, with undated items last, then by `created_at`.
    - `whoLabel(item, me, profiles): string` returns "You", the other person's display name, or "Anyone".
    - `canEditFully(item, lists): boolean` is true when the item's list is present locally.
    - `listNameFor(item, lists): string|null` is null when the list isn't present locally.

- [ ] **Step 1: Write the failing tests:**
```ts
// recurrence.test.ts — same fixture as SQL
it.each(cases)('nextDueDate $due $repeat today=$today', c => expect(nextDueDate(c.due, c.repeat, c.today)).toBe(c.expected))
it('nextOccurrenceId is deterministic', () => expect(nextOccurrenceId(ID)).toBe(nextOccurrenceId(ID)))
// dates.test.ts (today = '2026-12-07', a Monday)
expect(formatDue('2026-12-07', T)).toBe('Today'); expect(formatDue('2026-12-08', T)).toBe('Tomorrow')
expect(formatDue('2026-12-11', T)).toBe('Fri');   expect(formatDue('2026-12-25', T)).toBe('Fri 25 Dec')
expect(formatDue('2026-12-05', T)).toBe('Sat 5 Dec'); expect(isOverdue('2026-12-05', T)).toBe(true)
expect(greeting(new Date(2026,11,7,9))).toEqual({ hello: 'Good morning', date: 'Monday 7 December' })
// <12 morning, <18 afternoon, else evening
// selectors.test.ts
it('myTasks includes items from partner private lists assigned to me')
it('sharedTasks excludes items whose list is not present or is private')
it('sharedTasks includes unassigned dated items, excludes undated unassigned')
it('compareTasks: overdue, then soonest, then undated')
it('whoLabel returns You / display name / Anyone')
it('completed option returns only completed items, newest first')
```
  `formatDue` rules:
  - "Today" and "Tomorrow" for those two days.
  - A short weekday ("Fri") for the next 2 to 6 days.
  - Otherwise "Fri 25 Dec", which is also used for overdue dates.
- [ ] **Step 2:** Run `npx vitest run tests/domain`. Expected: FAIL.
- [ ] **Step 3:** Implement the four files.
  - Do the date maths on `YYYY-MM-DD` strings, using UTC `Date` objects internally so there are no timezone or DST shifts. `todayLocal` is the only function that reads the local clock.
  - Monthly and yearly repeats clamp to the end of the month, counting from the original due date, the same as in SQL.
- [ ] **Step 4:** Run `npx vitest run tests/domain`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(domain): dates, recurrence and dashboard selectors`

---

### Task 6: Local store, offline mutations and the sync engine

**Files:**
- Create: `src/data/db.ts`, `src/data/server.ts`, `src/data/mutations.ts`, `src/data/sync.ts`, `src/lib/supabase.ts`, `tests/data/sync.test.ts`, `tests/data/fakeServer.ts`

**Interfaces:**
- Consumes: the Task 3 and Task 4 RPC names and argument names, which must match exactly; `nextDueDate` and `nextOccurrenceId` from Task 5; `todayLocal`.
- Produces:
  - `db.ts`: `class BlossomDB extends Dexie` with these tables:
    - `profiles: 'id'`
    - `lists: 'id'`
    - `items: 'id, list_id, assignee_id'`
    - `outbox: '++seq, *itemIds'`, with rows `{ seq?, mutationId, rpc: ItemRpc, args: Record<string, unknown>, itemIds: string[], attempts: number }`. `itemIds` holds the item the mutation is for; for a `complete_item` on a repeating item it also holds `nextOccurrenceId(item)`, so the next occurrence created on the phone is protected too.
    - `meta: 'key'`, holding `lastPulledAt` and `userId`
    - `notices: '++id'`, with rows `{ id?, message: string, at: string }`
    - Plus `export const db = new BlossomDB('blossom')`.
  - `server.ts`:
    - `type ItemRpc = 'add_item'|'patch_item'|'complete_item'|'uncomplete_item'|'delete_item'`
    - `interface SyncServer { rpc(name: string, args: Record<string, unknown>): Promise<void>; pull(since: string|null): Promise<PullResult>; onPoke(cb: () => void): () => void }`
    - `class SupabaseServer implements SyncServer`. Its `onPoke` subscribes to `postgres_changes` on `lists` and `items`.
    - `class RpcError extends Error { kind: 'forbidden'|'not_found'|'invalid'|'network' }`, which maps the Postgres message, or a fetch failure, to `kind`.
  - `mutations.ts`. Each function applies the change to Dexie immediately and appends to the outbox, both in one Dexie transaction. Each passes `p_client_ts = new Date().toISOString()` and a v4 `mutationId`.
    - `addItem(input: { listId: string; text: string; assigneeId?: string|null; dueDate?: string|null; repeat?: Repeat|null; repeatAssign?: RepeatAssign; note?: string|null }): Promise<string>`. Returns the new item id. Rejects `text.trim() === ''`.
    - `patchItem(id: string, patch: Partial<Pick<Item,'text'|'assignee_id'|'due_date'|'repeat'|'repeat_assign'|'note'>>): Promise<void>`
    - `completeItem(id: string): Promise<void>`. If the item repeats, this also inserts the next occurrence locally, with `nextOccurrenceId` and `nextDueDate(due, repeat, todayLocal())`. That way it shows up straight away even when offline.
    - `uncompleteItem(id: string): Promise<void>`
    - `deleteItem(id: string): Promise<void>`. Sets `deleted_at` locally.
  - `sync.ts`:
    - `class SyncEngine { constructor(db: BlossomDB, server: SyncServer, isOnline?: () => boolean); syncNow(): Promise<void>; start(): () => void; status: { online: boolean; pending: number; syncing: boolean }; subscribe(cb: (s) => void): () => void }`
- **Sync algorithm.** `syncNow` makes one pass at a time; calls made while a pass is running are merged into it.
  1. **Push.** Go through the outbox in `seq` order:
     - On success, delete the outbox row.
     - On `RpcError` of kind `forbidden`, `not_found` or `invalid`, delete the row, add a notice, and continue with the next row. If the item is now gone, the next pull fixes the local copy.
     - On `network`, increment `attempts` and stop the push.
  2. **Pull** with `lastPulledAt`, then make the following changes in one transaction:
     - Upsert profiles.
     - Upsert lists and items, but **skip any item that still has outbox rows** (its id appears in some outbox row's `itemIds`), so a pending local change is never rolled back.
     - Delete local lists and items whose ids aren't in `visible_*`, **unless** the item still has outbox rows.
     - Set `lastPulledAt = server_time`.
- **`start()`** runs `syncNow` at each of these moments:
  - right away,
  - on the `online` event,
  - when the page becomes visible again (`visibilitychange`),
  - on every poke, debounced by 500 ms,
  - every 60 seconds.

  It returns a function that stops all of these.

- [ ] **Step 1: Write `tests/data/fakeServer.ts`.** It's an in-memory `SyncServer` with these controls:
  - `rows`: the server-side state,
  - `failNext(kind)`,
  - `offline = true|false`,
  - `calls: {name, args}[]`.

  Its `pull` returns whatever the test has put in `rows`.
- [ ] **Step 2: Write the failing tests** in `tests/data/sync.test.ts`, with a fresh `BlossomDB` per test using a unique name:
```ts
it('addItem works offline and is queued', /* offline; addItem → item in db.items; outbox length 1; server.calls empty */)
it('push sends outbox in order with mutation ids, then empties it')
it('network failure keeps the outbox and stops pushing', /* failNext('network') → outbox unchanged, attempts=1 */)
it('a forbidden mutation is dropped with a notice and the rest still push', /* 3 queued, 2nd forbidden → calls=3, outbox empty, notices=1 */)
it('pull does not delete or overwrite an item with pending outbox rows', async () => {
  // offline addItem X; server pull returns visible_item_ids without X → X still in db.items
})
it('pull removes items no longer visible', /* local item Y not in visible_item_ids and no outbox → deleted */)
it('completeItem on a repeating item creates the next occurrence locally with the deterministic id')
it('a pull before the push keeps the next occurrence created on the phone', /* offline completeItem on a weekly item; pull without the next id → next occurrence still in db.items */)
it('completing the same item twice locally queues it once and creates one next occurrence')
it('syncNow while syncing coalesces into a single extra pass')
```
- [ ] **Step 3:** Run `npx vitest run tests/data`. Expected: FAIL.
- [ ] **Step 4:** Implement `db.ts`, `server.ts`, `mutations.ts` and `sync.ts`.
  - `mutations.ts` imports `db` by default, but each function accepts an optional `{ db }` override so tests can pass their own.
  - `completeItem` on an item that's already completed locally does nothing.
  - `lib/supabase.ts` exports `supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })`.
- [ ] **Step 5:** Run `npx vitest run`. Expected: everything passes.
- [ ] **Step 6: Commit.** `feat(data): local-first store, outbox and sync engine`

---

### Task 7: Sign-in, profile setup and the app shell

**Files:**
- Create: `src/auth/useSession.ts`, `src/auth/SignIn.tsx`, `src/auth/ProfileSetup.tsx`, `src/data/listOps.ts`, `src/data/hooks.ts`, `tests/auth/signin.test.tsx`
- Modify: `src/app/App.tsx`, `src/main.tsx`

**Interfaces:**
- Consumes: `supabase`, `SyncEngine`, `SupabaseServer`, `db`.
- Produces:
  - `useSession(): { session: Session|null; loading: boolean }`
  - `listOps.ts`. Each function throws `new Error('offline')` when `!navigator.onLine`, calls the RPC, then calls `engine.syncNow()`.
    - `createList(name: string, isShared?: boolean): Promise<string>`
    - `renameList(id: string, name: string)`
    - `setListShared(id: string, isShared: boolean)`
    - `deleteList(id: string)`
    - `updateProfile(displayName: string)`
  - `hooks.ts`:
    - `useMe(): string|null`
    - `useProfiles()`
    - `useLists()`
    - `useItems()`
    - `useSyncStatus()`
    - `useNotices()`

    These are built on `useLiveQuery`. There's also a single `engine` instance, exported as `getEngine()`, which `App` starts once the user is signed in.
  - Routes, using `HashRouter`: `/` for Home, `/list/:id` for ListScreen, `/list/:id/settings` for ListSettings.
- **Sign-in flow:**
  1. The user enters their email, and the app calls `supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } })`.
  2. The screen changes to "Check your email. Tap the link, or type the 6-digit code here". Submitting the code calls `verifyOtp({ email, token, type: 'email' })`.
  3. Show errors in plain words. An unknown email shows "That email isn't set up for this app."
- If the signed-in profile's `display_name` is null, `App` shows `ProfileSetup` with the prompt "What should we call you?", then calls `updateProfile`.
- Signing out clears the Dexie database.

- [ ] **Step 1: Write the failing tests**, mocking `supabase.auth`:
```ts
it('sends a code without creating users', /* signInWithOtp called with shouldCreateUser:false */)
it('verifies the 6-digit code', /* verifyOtp called with {email, token:'123456', type:'email'} */)
it('shows profile setup when display_name is null')
```
- [ ] **Step 2:** Run `npx vitest run tests/auth`. Expected: FAIL.
- [ ] **Step 3:** Implement the files listed above. `App` does the following, in order:
  1. If there's no session, show `SignIn`.
  2. Once signed in, store `meta.userId`, start the engine, and wait for the first pull.
  3. If the profile has no name, show `ProfileSetup`.
  4. Otherwise show the routes.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(auth): email code sign-in, profile setup, app shell`

---

### Task 8: Theme and Home screen (Mine and Shared tabs)

**Files:**
- Create: `src/theme/theme.css`, `src/theme/Blossoms.tsx`, `src/components/Greeting.tsx`, `TaskRow.tsx`, `ListTile.tsx`, `ShowCompleted.tsx`, `Fab.tsx`, `src/screens/Home.tsx`, `tests/screens/home.test.tsx`

**Interfaces:**
- Consumes: the hooks from Task 7, the selectors from Task 5, and `completeItem`/`uncompleteItem` from Task 6.
- Produces:
  - `<TaskRow item showList? onOpen />`. It shows a round tick circle, the text, a due tag from `formatDue` (overdue tags use a stronger accent), a `↻` marker if the item repeats, a `whoLabel` chip on the Shared tab, and the list name when `listNameFor` isn't null. Tapping the circle calls `completeItem`. On a completed row it calls `uncompleteItem`.
  - `<ListTile list count />`, which shows a 🔒 and "private" when `!is_shared`.
  - `<ShowCompleted count expanded onToggle />`, with the label "Show completed (n)" or "Hide completed".
  - `<Fab onClick />`
- **Theme** (CSS custom properties on `:root`, with dark mode under `@media (prefers-color-scheme: dark)`). Use the values from the mockups in `.superpowers/brainstorm/*/content/theme-directions-v3.html`:
  - **Light:** background gradient `#fff5f7` → `#fdeef2`, ink `#3a2a30`, soft text `#a07f89`, accent `#e46b8a`, chip background `#fde0e8`, chip text `#b8405f`, lines `#f6dde4`.
  - **Dark:** a radial background from `#4a2a5e` through `#24183a` to `#160f26`, ink `#f7e9ef`, soft text `#b9a0c4`, accent `#ff8fb1`, translucent white cards.
  - `Blossoms.tsx` draws the five-petal SVG flowers in the top corner and a few stray petals, with `aria-hidden`.
- **Home layout:**
  1. `Greeting`.
  2. Tabs labelled "Mine" and "Shared". The selected tab is stored in `localStorage`.
  3. **Mine:** a "My tasks" section using `myTasks`, then a "My lists" section of `ListTile`s using `myLists`.
  4. **Shared:** an "All tasks" section using `sharedTasks`, with who chips, then a "Shared lists" section using `sharedLists`.
  5. `ShowCompleted` under each tab's task section.
  6. The FAB opens a small menu with "Add to To do" and "New list". New list needs a connection; when offline it shows "You're offline. New lists need a connection."

- [ ] **Step 1: Write the failing tests**, seeding Dexie with profiles A ("Sam") and B ("Alex"), with A as `me`:
```ts
it('shows Mine and Shared tabs and no hard-coded names', /* getByRole('tab',{name:'Mine'}), {name:'Shared'} */)
it('Mine lists my tasks including one from a hidden private list, without a list name')
it('Shared shows who chips: You / Alex / Anyone')
it('ticking a task hides it and increments Show completed (n)')
it('Show completed reveals ticked tasks and allows unticking')
```
- [ ] **Step 2:** Run `npx vitest run tests/screens/home.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement the theme, the components and Home.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS. Then run `npm run dev` and check Home at 375×812 in the browser pane, in both light and dark modes.
- [ ] **Step 5: Commit.** `feat(ui): cherry blossom theme and Home dashboard`

---

### Task 9: List screen, quick add, item sheet and list settings

**Files:**
- Create: `src/screens/ListScreen.tsx`, `src/screens/ListSettings.tsx`, `src/components/QuickAdd.tsx`, `src/components/ItemSheet.tsx`, `tests/screens/list.test.tsx`

**Interfaces:**
- Consumes: the mutations from Task 6, `listOps` from Task 7, the selectors from Task 5, `TaskRow` and `ShowCompleted` from Task 8.
- Produces:
  - `<QuickAdd listId />`. Pressing Enter with non-empty text calls `addItem({listId, text})`, clears the input and **keeps focus**, so the keyboard stays open. Empty or whitespace-only text does nothing.
  - `<ItemSheet itemId onClose />`. A bottom sheet with these fields:
    - text,
    - assignee: "You", the other person's display name, or "Nobody",
    - due date, using a native date input, with a "Clear" option,
    - repeat: None or one of the five values. It's disabled until a due date is set.
    - "Who gets it next time": "Same person" or "Back to anyone". Shown only when there's a repeat and an assignee.
    - note,
    - "Delete".

    Each change calls `patchItem` with just that field. When `canEditFully` is false, only the note can be edited and Delete is hidden.
  - `ListScreen`:
    - a header with the list name and, for the owner (or anyone on a household list), a settings cog,
    - open items in `created_at` order,
    - `ShowCompleted` at the bottom,
    - `QuickAdd` fixed above the keyboard.
  - `ListSettings`. Rename is available to the owner or on a household list. The shared/private switch and "Delete list" are owner-only and never shown for household lists. Delete asks "Delete '<name>' and everything on it?" before going ahead. When offline, every control is disabled and the screen shows "You're offline. List changes need a connection."

- [ ] **Step 1: Write the failing tests:**
```ts
it('quick add adds on Enter, clears, and keeps focus', async () => {
  await user.type(input, 'Milk{Enter}'); expect(input).toHaveValue(''); expect(input).toHaveFocus()
  expect(await db.items.where({ text: 'Milk' }).count()).toBe(1)
})
it('quick add ignores whitespace')
it('item sheet on a partner-private item only allows the note', /* text input disabled; no Delete button */)
it('repeat is disabled without a due date; who-next appears only with repeat + assignee')
it('household list settings show rename but not privacy or delete')
it('list settings are disabled offline with the offline message')
```
- [ ] **Step 2:** Run `npx vitest run tests/screens/list.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement the four files listed above.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS. Also check it by hand at 375×812: add three items quickly; set a weekly repeat; tick it and watch the next one appear.
- [ ] **Step 5: Commit.** `feat(ui): list screen, quick add, item sheet, list settings`

---

### Task 10: Offline indicator, notices, installable app and deployment

**Files:**
- Create: `src/components/OfflineBadge.tsx`, `src/components/Notices.tsx`, `public/icon.svg`, `.github/workflows/deploy.yml`, `tests/components/offline.test.tsx`
- Modify: `vite.config.ts`, `src/app/App.tsx`, `package.json`

**Interfaces:**
- Consumes: `useSyncStatus()` and `useNotices()`.
- Produces:
  - `<OfflineBadge />` shows "Offline · n waiting" when offline, "Syncing…" while a sync is running, and nothing when everything is up to date.
  - `<Notices />` shows each notice as a dismissible toast: "A change couldn't be saved: <reason>". The reasons are "you no longer have access" for forbidden or not found, and "it wasn't valid" for invalid. Dismissing a notice deletes it from Dexie.
- **PWA (vite-plugin-pwa):**
  - Manifest values: `name: 'Blossom'`, `short_name: 'Blossom'`, `display: 'standalone'`, `theme_color: '#e46b8a'`, `background_color: '#fff5f7'`.
  - Icons are generated from `public/icon.svg` (a single five-petal blossom) with `@vite-pwa/assets-generator`.
  - `registerType: 'autoUpdate'`, and Workbox precaches the app shell, so the app opens with no signal.
- **Deployment:**
  - Set Vite's `base` from `process.env.BASE_PATH ?? '/'`.
  - The workflow runs on pushes to `main`: `npm ci`, `npm test`, then `npm run build` with `BASE_PATH=/<repo>/`, and the `VITE_SUPABASE_*` values taken from repository secrets.
  - It deploys with `actions/upload-pages-artifact` and `actions/deploy-pages`.

- [ ] **Step 1: Write the failing tests:**
```ts
it('shows "Offline · 2 waiting" when offline with two outbox rows')
it('shows nothing when online and the outbox is empty')
it('renders a notice and removes it on dismiss')
```
- [ ] **Step 2:** Run `npx vitest run tests/components`. Expected: FAIL.
- [ ] **Step 3:** Implement the badge and notices, the PWA config, the icon and the workflow.
- [ ] **Step 4:** Run `npx vitest run && npm run build`. Expected: the tests pass, and `dist/manifest.webmanifest` and `dist/sw.js` exist.
- [ ] **Step 5: Commit.** `feat: offline indicator, notices, installable app, Pages deploy`

---

### Task 11: Going live (the owner does the account steps, Claude guides)

Claude can't create accounts or enter credentials. The owner does the account steps; Claude writes the README instructions and runs the commands that don't need secrets.

**Files:**
- Modify: `README.md`, filling in its "Setup" section

- [ ] **Step 1:** Write the Setup section of `README.md`:
  1. Create a free Supabase project.
  2. Apply the migrations, either with `npx supabase link --project-ref <ref>` followed by `npx supabase db push`, or by pasting each file into the SQL editor in order.
  3. Under Authentication → Sign In / Providers, turn off "Allow new users to sign up".
  4. Under Authentication → Users, invite both email addresses.
  5. In Authentication → Email Templates → Magic Link, add `Your code: {{ .Token }}` to the template.
  6. Under Authentication → URL Configuration, set the site URL to the GitHub Pages URL.
  7. In GitHub, go to Settings → Secrets → Actions and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
  8. In GitHub, set Settings → Pages → Source to "GitHub Actions".
  9. Free projects pause after about 7 days with no use. Unpause the project from the dashboard if that happens.
- [ ] **Step 2:** The owner follows the steps above. Then push to `main` and confirm the workflow goes green with `gh run watch`.
- [ ] **Step 3: Smoke test on two phones.** The owner and the partner each sign in with a code and set their names. Then check:
  1. **Live updates:** one phone adds "Milk" to Shopping, and it appears on the other within a few seconds.
  2. **Private lists:** one phone makes a private list with two items and assigns one to the other person. Only that item shows up in the other person's Mine tab, with no list name.
  3. **Offline:** turn on airplane mode and tick two items. The phone shows "Offline · 2 waiting". Turn airplane mode off, and both changes sync.
  4. **Repeating chores:** a weekly chore set to "Back to anyone" comes back unassigned after it's ticked.
  5. **Install:** add the app to the home screen on both phones. It opens full screen, in the right light or dark theme.
- [ ] **Step 4: Commit.** `docs: setup guide`
