# Shared Lists App: Design

Date: 2026-12-07
Status: draft, waiting for approval
Working name: **Blossom** (Claude's suggestion, easy to change)

## 1. Intent: why this exists

Two people who live together (the owner and their partner) each keep lists on their own phones. Neither can see the other's lists. In practice this means things get missed: one of them goes shopping, and the things the other one needed don't get bought.

The app is one shared place for both of them to keep:
- things to do,
- things to buy,
- jobs that come round again and again (chores),
- any other lists they want, such as holiday packing.

It shows each person what is theirs to do, and it shows both of them everything they share.

The partner makes lists all the time; it is her preferred way to organise. The app has to suit someone who makes lots of lists, quickly. If making a list or adding an item feels slow or fiddly, the app has failed.

## 2. Goals, non-goals, anti-goals

**Goals (phase 1)**
- Both people see the same shared lists. A change made on one phone shows up on the other within a few seconds, without refreshing.
- Each person can create any number of lists with any name, either shared or private.
- Items can be assigned to a person, given a due date, and set to repeat.
- Each person has a dashboard showing what is theirs ("Mine") and a view of everything shared ("Shared").
- It feels cheerful: a cherry blossom theme with light and dark modes.
- It works with no signal. You can tick, add and edit items in a shop with no reception, and the changes sync later.
- It costs nothing to run at this scale.
- The code lives on GitHub, so the owner can keep developing it from Claude Code in the web browser (claude.ai/code) as well as from the desktop app.

**Non-goals (phase 1)**
- Notifications or reminders. These are **phase 2** (see section 8).
- More than two users, families or groups, or inviting anyone else.
- An App Store or Play Store app.
- Attachments, photos, comments threads, or chat.

**Anti-goals: things that would make it a failure even if it works**
- Clutter: ticked-off items piling up in view.
- Too many taps to add something.
- A private list leaking. A private list's name, or any of its items that are not assigned to the other person, must never be visible to the other person. This includes being visible through the database or network, not just on screen.
- Names built into the app. The only person names shown are the ones each person sets in their own profile.

## 3. Constraints

- Exactly two accounts. Nobody else can sign up or sign in.
- Mainly used on phones. It must work well one-handed on a phone screen; desktop just needs to work.
- Free hosting and database tiers.
- The code is in a GitHub repository.
- UK English and UK date formats (for example "Mon 7 Dec").

## 4. Approaches considered

| | Approach | Trade-off | Outcome |
|---|---|---|---|
| 1 | **Phone-first website (installable to the home screen) + Supabase** for sign-in, database and live updates | Privacy rules for private lists can be enforced in the database itself (Postgres row-level security), and the "everything assigned to me across all lists" view is a simple query. Free tier is enough. Supports web push for phase 2. | **Chosen.** Claude recommended it; the owner left the technical side to Claude and did not object. |
| 2 | Same website, with Firebase instead of Supabase | Equally capable, and its notifications are slightly more mature, but the "assigned to me across lists, without revealing private lists" view is harder to model in Firebase and easier to get wrong. | Not chosen |
| — | Native App Store / Play Store app | Store reviews and fees, and more complexity, for two users. | Ruled out |
| — | Claude artifact with built-in storage | Quick to make, but the partner would need to be inside the owner's Claude organisation, and it doesn't fit the GitHub workflow. | Ruled out |

## 5. What the app does (phase 1)

### 5.1 Accounts and sign-in
- Each person signs in with a **magic link sent to their email**: no password. *(Claude's call.)*
- Only two email addresses are allowed. These are set in configuration, not hard-coded. Any other email is refused.
- The first time someone signs in, they pick a **display name**. That name is the only way the other person sees them in the app. You always see yourself as "You".
- Sessions last a long time, so people rarely have to sign in again. *(Claude's call.)*

### 5.2 Lists
- Either person can create a list with any name.
- Every list has an **owner** (whoever created it) and is either **shared** or **private**.
  - New lists are **shared by default**, because "we can't see each other's lists" is the problem being solved. Private is something you choose. *(Claude's call.)*
  - A **shared** list: both people see it and both can add, edit, tick and delete its items.
  - A **private** list: only its owner sees it. See 5.4 for the one exception.
- Only the owner can rename a list, delete it, or switch it between shared and private. *(Claude's call.)*
- Deleting a list asks for confirmation. *(Claude's call.)*
- On first setup, two **household lists** exist: **Shopping** and **To do**. *(Claude's call: one-off tasks need a home that doesn't belong in a themed list.)*
  - They belong to both people, with no single owner.
  - They are always shared: they can't be made private or deleted.
  - Either person can rename them.
  - The home-screen + always defaults to "To do", so it never has a missing target.

### 5.3 Items
Every item is part of exactly one list. An item has:
- **text** (required)
- **assignee**: one of the two people, or nobody (optional)
- **due date**: a date, with no time of day (optional)
- **repeat**: none / daily / weekly / fortnightly / monthly / yearly (optional, and needs a due date) *(Claude's call on the choices.)*
- **who gets it next time**: for repeating items that have an assignee. Either **same person** (for example bins: always the same person) or **back to anyone** (for example dishwasher: the next one is unassigned, and whoever gets to it does it). The default is same person. *(The owner decided this; the default is Claude's call.)*
- **note**: a short free-text note (optional)
- who added it, and when

**A "task" is an item with an assignee.** Shopping-style items usually have no assignee: whoever is at the shop picks them up. *(Claude's call.)*

**Adding an item must be fast.** You type the text and press enter, and the item is added. The keyboard stays open so you can add the next one straight away. Assignee, due date and repeat are optional extras you can add while typing or afterwards; they are never required steps. *(Claude's call, following "keep it simple".)*

**Ticking off an item**
- The item is hidden straight away.
- Every list and view has a **"Show completed (n)"** control that reveals ticked items, and you can untick from there.
- A **repeating** item, when ticked, creates its next occurrence with the due date moved forward by the repeat interval, counting from the previous due date, not from today. If that new date is still in the past, it keeps moving forward until it is today or later. The next occurrence keeps the same person or goes back to anyone, according to the item's setting. The ticked occurrence goes into completed. *(Claude's call, apart from the who-gets-it setting.)*
- Ticking an occurrence must create its next occurrence **exactly once**, even when the tick is made offline, replayed, or done on both phones at once.

### 5.4 Private lists and assignment
- If the owner of a private list assigns one of its items to the other person, **that item alone** appears in the other person's "Mine" view.
- The other person sees the item's text, due date, repeat and note. They **do not** see the list's name, any other item on the list, or that the list exists.
- They can tick the item off, untick it, and edit its note. They cannot change its text, due date, repeat or assignee, and they cannot delete it. *(Claude's call.)*
- If a shared list is switched to private, it disappears for the other person, except for items on it that are assigned to them.
- This must be enforced by the database's access rules, not just hidden in the interface.

### 5.5 Home screen: the two tabs
The home screen has two tabs. Neither tab has a person's name built in.

**Mine**
- **My tasks:** every unticked item assigned to me, from any list. That includes shared lists, my private lists, and the other person's private lists (shown without a list name). Sorted by due date: overdue first and highlighted, then soonest, then items with no date. Each shows its due date and a repeat marker.
- **My lists:** every list I own, both shared and private, each marked shared or 🔒 private, with a count of unticked items.

**Shared**
- **All tasks:** every unticked item on any **shared** list that has an assignee **or** a due date. Each is tagged with whose it is: "You", the other person's display name, or "Anyone" if it has no assignee. Sorted the same way as My tasks. *(Claude's call: without this, a repeating chore with no assignee, like "bins out, weekly", would never show on a dashboard even when overdue.)*
- **Shared lists:** every shared list, whoever owns it, with a count of unticked items.
- Private lists and their items never appear here.

Both tabs have **Show completed (n)** and a floating **+** button. On the home screen, + adds a new item to "To do" (you can pick another list) or creates a new list. Inside a list, + adds to that list. *(Claude's call.)*

Opening a list shows its items: unticked first, in the order they were added, with "Show completed (n)" at the bottom. *(Claude's call on the order.)*

### 5.6 Live updates
- If either person adds, edits or ticks something, the change appears on the other person's open app within a few seconds, without refreshing.
- **Offline (owner's decision: works offline in phase 1).** With no signal, which is common inside shops:
  - The app keeps working from data stored on the phone.
  - You can **tick and untick items**, **add items**, and **edit items**. These changes sync automatically when the signal returns.
  - A small, calm indicator shows that you're offline and how many changes are waiting.
  - **Needs a connection** *(Claude's call: keeps it simpler without losing anything that matters in a shop)*:
    - creating, renaming or deleting lists,
    - switching a list between shared and private,
    - changing your profile.
- **Clashes when syncing** *(Claude's call)*:
  - **Both people change the same item:** the latest change wins, field by field.
  - **Both people tick it:** it's simply ticked.
  - **One person ticks it and the other deletes it:** the delete wins.
  - **A change the privacy rules now reject** (for example, the list became private while you were offline): the change is dropped, with a gentle note. It is never forced through.
- This makes the app **local-first** from the start: a local store on the phone plus a queue of changes waiting to sync. It is not a cache added later.

### 5.7 Look and feel
- **Light mode: "Blush & petals".** Soft blush-pink background, white rounded cards, a rose-pink accent (around `#e46b8a`), cherry blossom flowers in the top corner, and a few stray petals. Round tick circles. Due dates are shown as small pink tags.
- **Dark mode: "Night sakura".** A deep plum-to-navy night-sky background, translucent cards, a glowing pink accent (around `#ff8fb1`), and glowing blossoms.
- The app follows the phone's light/dark setting. *(Claude's call: a manual override switch is optional.)*
- A friendly greeting with the date at the top, such as "Good morning / Monday 7 December".
- The approved mockups are in `.superpowers/brainstorm/*/content/tabs-layout.html` and `theme-directions-v3.html`. These are for reference only; they are not production code.
- It can be installed to the home screen on iPhone and Android, with its own icon and name (a blossom icon) and full-screen with no browser bars.

## 6. Technical decisions already made
- A **phone-first web app**, installable to the home screen (a PWA).
- **Supabase** for:
  - sign-in (email magic link),
  - the Postgres database, with row-level security enforcing the rules in 5.2 and 5.4,
  - live updates (Realtime).
- **Code in a GitHub repository.**
- **Local-first:** a local store on the phone with a sync queue, so it works offline (see 5.6).
- **Free tiers** for everything.

## 7. Left to the builder
- Front-end framework and styling approach.
- Hosting for the website: any free static host.
- The database schema, and how the "assigned to me from someone else's private list" view is exposed without revealing the list. This could be a view, a function, or a policy on items that leaves out the list name.
- How the two allowed emails are enforced, for example a server-side allowlist or a sign-up hook.
- Testing approach. Automated tests of the privacy rules, run as each user, are strongly recommended.
- The exact illustrations, colours and fonts, within the look described in 5.7.

Note: Supabase pauses free projects after about a week with no activity. Daily use by two people avoids this, but the README should mention it.

## 8. Phase 2 (not now, but don't design it out)
**Notifications:**
- "The other person added something", useful when you're out shopping.
- "Your task is due tomorrow / today".
- On iPhone, web notifications only work when the app has been added to the home screen (iOS 16.4 or later).

## 9. Open questions
None. Chores that strictly alternate between the two people (yours this week, the other person's next week) are **not** wanted. "Same person" or "back to anyone" covers it.
