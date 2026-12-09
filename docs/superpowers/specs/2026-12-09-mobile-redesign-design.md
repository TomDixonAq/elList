# elList mobile redesign: design

Date: 2026-12-09
Status: draft, waiting for approval
Builds on: `2026-12-07-shared-lists-app-design.md` (the original spec). Everything there still holds unless this document changes it.
Approved mockups: https://claude.ai/artifact/5nwc7THhkG9y65R8G4oXkP (seven phone screens; reference only, not production code).

## 1. Intent: why this exists

elList works: both people can sign in, make lists, add items, and see due items. But on a phone it feels like a web page, not an app. The owner's feedback after first use:

- The dashboard (two tabs, each with tasks and list tiles) is sparse and unclear.
- The add menu is ugly; the item editor is a stack of browser dropdowns.
- List settings live on a separate page; rename should be reachable from the list itself.
- Making a new list private is hidden.
- The light background looks dingy. There is a stray "shadow" band under the add box.

The owner said what the app is for, in order:

1. **Check today's jobs.** That is the key job.
2. **See what else is coming up**, easily.
3. **Add items** easily.

And, for whose jobs appear (owner's decision): **Today shows my jobs plus jobs nobody has claimed**, with an easy way to see **everything for today for everyone, apart from what is private**.

## 2. Goals, non-goals, anti-goals

Goals:
- Opening the app shows today's jobs at once, with nothing in the way.
- What's coming up and adding are one tap away from anywhere.
- It looks and behaves like a phone app: bottom navigation, sheets, tap-buttons instead of form controls, press feedback, correct notch and home-bar spacing.
- The look matches the approved mockups, in light and dark.

Non-goals:
- No change to the data model, the database, the sync engine or the privacy rules. This is a front-end rebuild.
- No swipe gestures, drag-to-reorder, notifications or new item fields.
- No native app or app store.

Anti-goals (a failure even if it technically works):
- Anything private leaking into the "Everyone" view or anywhere the partner could see it. The database already enforces privacy; the interface must not suggest otherwise either (for example a list name shown for an item from the partner's private list).
- Adding gets slower. Typing a list item and pressing enter must stay as fast as today.
- Offline gets worse. Everything that works offline today keeps working offline, including the new font.

## 3. Constraints

- Same stack: Vite, React 18, TypeScript strict, Dexie local store, Supabase, vite-plugin-pwa on GitHub Pages. All screens render only from the local store, as today.
- Existing data functions are enough and are reused unchanged: `addItem` (takes list, text, assignee, due date, repeat, repeat-assign, note), `patchItem`, `completeItem`, `uncompleteItem`, `deleteItem`, `createList(name, isShared)`, `renameList`, `setListShared`, `deleteList`, `updateProfile`, `signOut`.
- Online-only actions stay online-only (original spec 5.6): creating, renaming, deleting lists, switching shared/private, changing your profile.
- Permissions stay as in the original spec 5.2 and 5.4: only the owner renames, deletes or switches privacy of their list; either person renames household lists; household lists can't be deleted or made private; on an item from the partner's private list you can only tick, untick and edit the note.
- The partner's name is never hard-coded; it is their display name from their profile. You always appear as "You" (or "Me" on a who-button).

## 4. Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| **A. Rebuild the screens on the existing app.** New screens, bottom bar, sheets and tap-buttons in our own React components and CSS; data layer untouched. | Full control of the Rust and spice look, small download, nothing new to learn. We hand-make the native touches (sheet animation, press states, safe areas). | **Chosen.** Claude's call; the owner left the technical side to Claude. |
| B. Adopt a mobile UI toolkit (Ionic, Konsta). | Native transitions and gestures for free, but its own look fights the theme, a much larger bundle, and a second styling system. | Not chosen |
| C. Native app (wrapper or rewrite). | Most native feel, but overkill for two people and adds store releases to every update. | Not chosen |

## 5. What it does

### 5.1 Navigation

- A **bottom bar** on the two top-level screens: **Today** (left), a raised round **+** (centre), **Lists** (right). The current one is highlighted in the accent.
- Opening a list pushes a **list screen** with a back button ("‹ Lists" or "‹ Today", whichever you came from) and no bottom bar.
- Your **initial** in a circle, top right of Today, opens the **You sheet** (5.8).
- Routes (hash routing, as today): `#/` Today, `#/lists` Lists, `#/list/:id` a list. The old `#/list/:id/settings` route redirects to `#/list/:id`. Unknown routes go to Today.
- The phone's back gesture or button closes an open sheet before it leaves the screen. *(Claude's call.)*

### 5.2 Today

The screen the app opens on.

- Header: the date (small, soft) and **"Good morning, <your display name>"** (large), with the oak leaves in the top-right corner behind your initial. Greeting words follow the time of day as today.
- A two-part switch under the header: **Me | Everyone**. The choice is remembered on the phone (the old remembered Home tab is not carried over; it starts on Me).
- **Everyone** shows one line of explanation under the switch: "Jobs on shared lists, for both of you. Private lists stay out." (wording may be tightened, meaning kept).

**Which items appear** (unticked, not deleted, on lists you can see or, for the partner's private list, assigned to you):

- **Me:** every item assigned to you, from any list, **plus** every item with **no assignee and a due date**, on any list you can see. *(Owner's decision: "mine plus jobs nobody has claimed".)* Unassigned items without a date (shopping-style) never appear on Today.
- **Everyone:** every item **both of you can see** that has an assignee or a due date. That is: items on shared and household lists; items on your private lists that are assigned to the partner; items from the partner's private list that are assigned to you. Nothing else from any private list. *(Owner: "everything for today for everyone, that isn't private". Claude's call that an item already visible to both people counts as not private, which also closes a gap the audit found: jobs you hand to the partner from your private list were on no dashboard.)*

**Sections**, in this order, each only when it has items, each with a count:

1. **Overdue:** due before today. The heading is in the danger colour.
2. **Today:** due today.
3. **Coming up:** due in the next 7 days (tomorrow to today + 7). Below them, a row **"n later"** when there are later dated items; tapping it shows them in place (and the row becomes "Show less").
4. **Any time:** items with no due date (in Me: assigned to you; in Everyone: assigned to either of you).
5. **Done today (n):** collapsed; tapping it shows items ticked today on this view, which can be unticked. *(Claude's call: replaces "Show completed" on the home screen.)*

Sorting inside a section: by due date, then by when added. Overdue keeps the oldest first.

When Me has nothing in sections 1 to 4: a calm empty state, for example "Nothing for you today" with the next upcoming item if there is one. *(Claude's call; wording is the builder's.)*

**Rows** (shared by Today and list screens):
- A 44 px tap target holding a 24 px rust tick circle on the left.
- The text (16 px, semibold) and, under it, a soft second line: the list name (or **"From <partner>"** for an item from the partner's private list, never a list name), plus in Everyone "· You / · <partner> / · Anyone", plus a repeat icon when it repeats.
- On the right: in Me, a date pill where the section heading doesn't already say the day (Coming up and later); in Everyone, a 28 px initial circle for the assignee (accent for you, the partner colour for them, dashed outline for Anyone), with the day in the second line.
- Overdue items say **"Yesterday"** or **"n days late"** instead of a date. *(Audit finding: "Tue 8 Dec" for an overdue item read as a future date.)*
- Tapping the text opens the item sheet (5.6).

**Ticking** (everywhere): the circle fills with a tick, the row fades and collapses after a short beat (about 250 ms), and an **"Undo"** toast shows for about 5 seconds above the bottom bar. Undo unticks it. *(Claude's call: ticking hides the item, so a mis-tap needs a way back without hunting.)* Repeating items behave as the original spec says (next occurrence created exactly once).

### 5.3 Lists

- Title **"Lists"** and a **"+ New list"** pill button top right, opening the new-list sheet (5.7).
- **For the house:** the two household lists as large tiles side by side. Shopping is a filled accent tile; To do is white. Each shows an icon, its name and a short count ("3 to get", "4 open · 1 overdue").
- **Yours:** your lists as rows: an icon chip (padlock for private, two people for shared), the name, "Private · n open" or "Shared · n open", and a chevron.
- **<Partner>'s:** the partner's shared lists, "Shared by <partner> · n open".
- Under the last group, one soft line: "<Partner>'s private lists never show here. Anything <partner> assigns you from one appears on your Today."
- Sections with no lists are left out (Yours shows an empty-state row inviting a new list).

### 5.4 A list

- Top: back button, and a round **⋯** button on the right when there is at least one action you're allowed.
- Large list name, and under it a soft line: "Shared with <partner> · n open", "Private · n open", "For the house · n open", or "<Partner>'s list · n open".
- Items in one card, unticked first, in the order they were added (unchanged). Rows show the assignee's initial circle if assigned, and the due day and repeat in the second line.
- **"n done"** row under the card when anything is ticked; tapping shows ticked items (newest first), untickable. Hidden when n is 0. *(Audit: "Show completed (0)" was noise.)*
- The **⋯ menu** (a popover anchored to the button) offers, as allowed: **Rename**, **Make private** / **Make shared**, and, after a divider, **Delete list…** in the danger colour.
  - Rename turns the title into an inline text field with Save and Cancel; enter saves.
  - Delete opens a confirm sheet (5.9), not the browser's confirm box.
  - Offline: these actions show disabled with "Needs a connection".
- The separate list settings page is removed.
- **Add bar** fixed at the bottom of the screen, above the home bar and the keyboard: a rounded field "Add to <list name>" and a round send button. Enter or send adds the item and keeps the keyboard open for the next. Text only, as fast as today; details are set by tapping the item afterwards. No band or shadow under it. *(Audit: the old box sat under the last item with a coloured band beneath it.)*

### 5.5 Add sheet (the centre +)

A bottom sheet over a dimmed screen, opened from the + on Today and Lists.

- A large text field, focused on open: "What needs doing?"
- **List:** a scrolling row of buttons, household lists first, then yours (padlock on private ones), then the partner's shared lists. Defaults to **To do**. *(Original spec: the + defaults to To do.)*
- **When:** Today, Tomorrow, **Saturday** (the coming Saturday; on a Saturday it reads "Next Saturday"), and **Pick** (opens the phone's own date picker). Tapping the selected one again clears it. Default: none.
- **Who:** Anyone, Me, <partner>. Default: Anyone. *(Claude's call: shopping-style items are the most common adds.)*
- **Repeat** row ("Never ›"), which expands to Never, Daily, Weekly, Fortnightly, Monthly, Yearly. Choosing a repeat with no date sets the date to today (a repeat needs a date). When a repeat and a person are both set, a **Next time: <person> again | Anyone** switch appears (default: same person).
- A full-width **"Add to <list>"** button (disabled until there is text). After adding: the text clears, the chosen list stays, the other choices reset, the field keeps focus, and a short "Added to <list>" toast confirms. The sheet stays open until you dismiss it (tap the dimmed area, swipe down on the grabber, or back).
- Works offline (adding items is allowed offline).

### 5.6 Item sheet

Opened by tapping an item. Same visual language as the add sheet.

- Top: a large tick circle and the item text as a large editable field.
- A soft line: "In <list> · added by you / <partner>" (for an item from the partner's private list: "From <partner>").
- Rows, each a label on the left and buttons on the right: **Who** (Anyone / Me / <partner>), **When** (a date pill that opens the phone's date picker, plus a clear ×; when empty, the Today/Tomorrow/Saturday/Pick buttons), **Repeat** (Never, Daily, Weekly, More… revealing Fortnightly, Monthly, Yearly), **Next time** (shown only with a repeat and a person).
- **Note**: a text area.
- Bottom: **Delete** (danger text button) on the left, **Done** (accent) on the right.
- Changes save as they are made, as today. On an item from the partner's private list, only the tick and the note are editable; the other rows show as plain text and Delete is hidden.

### 5.7 New list sheet

- Title "New list", a **Name** field (focused), and **"Who can see it?"** as two large choice cards:
  - **Shared with <partner>** (default): "You can both see it and add to it."
  - **Private**: "Only you see it. If you give <partner> a job from it, <partner> sees just that job."
- A full-width **Create list** button. On success it opens the new list. Offline: disabled with "Needs a connection".

### 5.8 You sheet

Opened from your initial on Today. Your display name (editable, online only) and **Sign out**, which keeps today's behaviour (confirm first when there are changes waiting to sync). *(Claude's call: sign-out moves off the dashboard.)*

### 5.9 Confirm sheet

A small bottom sheet used for destructive confirmations (delete list, sign out with waiting changes): a title such as "Delete 'House jobs'?", one line saying what will happen, a danger button and Cancel.

### 5.10 Offline strip and notices

- The offline strip keeps its behaviour ("Offline · n waiting", only while offline) but sits below the top safe area as a slim, calm strip in the new colours. It doesn't show "0 waiting" as a number: with nothing waiting it reads just "Offline". *(Audit.)*
- Notices (a change the server refused) and the Undo / Added toasts share one toast style, above the bottom bar or add bar.

### 5.11 Edge cases (Claude's calls, settled after the builder check)

- **Done today:** items whose `completed_at` falls on today's **local** date and that would have appeared in the current view (Me or Everyone, by the same membership rules) had they been unticked, whoever ticked them. The visibility table applies unchanged, so a private item never appears in Everyone's Done today.
- **List names are per phone.** Each phone shows a list name only for lists that phone can see. On the owner's phone, an item on their private list assigned to the partner shows the list name (the owner can see it); on the partner's phone the same item shows "From <owner>" and no list name. That is already how the data arrives; the interface must not add a name the phone doesn't have.
- **Assigning on your private list:** Me, the partner, or Anyone are all allowed.
- **"Saturday"** is always the coming Saturday by the calendar (no week-start setting). On a Saturday the button reads "Next Saturday" and means today + 7.
- **Items from the partner's private list:** the row shows "From <partner>" everywhere (Me and Everyone); tapping opens the item sheet with only the tick and the note editable. The assignee circle in Everyone is a picture, not a button.
- **Back and sheets:** opening a sheet adds one history entry (a history state, not a new route), so back closes the sheet and leaves you on the screen underneath, including a list. Reloading with a sheet open shows the screen without the sheet.
- **Light and dark** follow the phone's setting, with no switch in the app. The status-bar colour is set by two theme-colour tags with light and dark media queries.
- **Mockups vs this document:** where they differ, this document wins; the mockups are the visual reference for anything this document doesn't specify.
- **Partner without a display name, or not signed up yet:** where a name is needed, use "your partner" ("Shared with your partner", "From your partner"; initial "?"). If there is no partner profile at all, hide the partner option on Who buttons, the partner's section on Lists, and the "Shared with <partner>" wording becomes "Shared".

## 6. Look and feel

### 6.1 Colour

Flat grounds, no gradient wash. *(Owner: the old light background was dingy.)*

| Token | Light | Dark |
|---|---|---|
| Ground | `#FBF5EF` | `#1C1114` |
| Card / sheet | `#FFFFFF` | `#2A1B1F` |
| Card edge | `#F1E3DA` | `#3A2A2E` |
| Row divider | `#F3E7E0` | `#34252A` |
| Ink | `#2E1712` | `#F3E1DB` |
| Soft text | `#8A5E52` | `#C4A39A` |
| Accent (you, primary buttons, ticks) | `#A8382A` on white text | `#E0705A` on `#2A1410` text |
| Accent tint (pills, chips) | `#F6E1DA` / text `#8E2A1E` | `#E0705A2A` / text `#FFB8A6` |
| Switch track | `#F2E4DA` | `#2F2024` |
| Partner colour | `#8A5414` on white text | `#E9A24A` on `#2A1410` text |
| Danger | `#A3241A` | `#FF9A8A` |
| Leaves | `#C9573A`, `#D98A3D` | `#E0705A`, `#E9A24A` (soft glow) |

Exact dark shades may be tuned for contrast; every text pair must meet 4.5:1 (3:1 for 24 px and up).

### 6.2 Type, icons, shapes

- Typeface **Figtree** (400, 600, 700, 800), **bundled with the app** so it works offline (no runtime request to Google), falling back to the system font.
- Sizes: screen titles 28–30 px extra-bold; section headings 14 px bold; row text 16 px semibold; second lines 13 px; nothing smaller than 12 px.
- Drawn line icons (one small set: tick-circle, list, plus, back, chevron, more, padlock, two people, repeat, calendar, pencil, bin, close, send). No emoji, no typed symbols as icons.
- Cards 18 px radius; sheets 24 px top radius with a grabber; buttons and chips fully rounded.

### 6.3 Phone behaviour

- Every tap target at least 44 × 44 px.
- Press feedback on buttons, rows and chips (a slight darken or scale); no blue tap flash on Android.
- Every input at least 16 px text, so iPhone never zooms in on focus. *(Audit: the item editor's 15 px inputs caused zoom.)*
- Content stays clear of the notch and the home bar in the installed app (safe-area insets top and bottom).
- The status bar colour follows light/dark (theme colour per scheme), not always rust.
- No accidental text selection or long-press callouts on buttons; no rubber-band scroll of the whole app shell.
- Sheets slide up and the backdrop fades in (about 220 ms); with "reduce motion" on, they appear without animation.

## 7. What goes away

- The Home screen's Mine/Shared tabs, its list tiles, its "Sign out" link and the floating + with its menu.
- The list settings page (its actions move to the ⋯ menu).
- "Show completed (0)" anywhere.
- The browser `confirm()` dialog.

## 8. Testing

- Unit tests for the new selectors: Today's Me and Everyone membership (including every row of the visibility table below), the section bucketing (overdue, today, next 7 days, later, any time, done today) and the overdue wording.
- Component tests for each screen and sheet: what shows, what each control does, the permission and offline variants.
- Existing tests are updated where they test removed screens; the sync, data and database tests are untouched and must still pass.
- A look in the browser at 375 × 812 in light and dark for each screen before calling it done.

Visibility table the selector tests must cover (Me / Everyone):

| Item | Me | Everyone |
|---|---|---|
| Assigned to you, shared or household list | yes | yes |
| Assigned to you, your private list | yes | no |
| Assigned to you, partner's private list | yes ("From <partner>") | yes ("From <partner>") |
| Assigned to partner, shared or household list | no | yes |
| Assigned to partner, your private list | no | yes |
| No assignee, has a date, shared or household list | yes | yes |
| No assignee, has a date, your private list | yes | no |
| No assignee, no date, any list | no | no |
| Anything else on the partner's private list | never stored on your phone | never stored on your phone |

## 9. Left to the builder

- Component structure, file names, and how shared pieces (sheet, chip group, row, toast) are factored.
- Exact animation timings and easing, within the ranges given.
- Copy for empty states and toasts, keeping the meaning above.
- How the font is bundled (for example a self-hosted package), as long as it is precached and offline-safe.

## 10. Claude's calls (for the owner to check)

1. Everyone includes jobs handed between you from private lists, since both people already see them.
2. The + sheet defaults to To do, Anyone, no date.
3. Today's "Coming up" shows the next 7 days, with later items behind "n later".
4. "Done today" replaces "Show completed" on Today; lists keep an "n done" row.
5. Ticking shows an Undo toast for about 5 seconds.
6. Overdue reads "Yesterday" / "n days late".
7. Sign-out and your display name move into a sheet behind your initial.
8. Figtree is bundled with the app.
