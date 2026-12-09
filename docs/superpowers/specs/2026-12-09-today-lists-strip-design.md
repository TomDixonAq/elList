# Today: a strip of lists at the top (short design)

Date: 2026-12-09. Follows the mobile redesign (2026-12-09-mobile-redesign-design.md).

## Why

The owner wants to see everything at a glance: today's jobs and the lists, without
switching tabs. Today already shows the jobs; this adds the lists to it.

## Approaches considered

1. One scrolling page (Today, then lists below, no bottom bar). Everything
   on one scroll, but on a busy day the lists sit below the fold.
2. **A strip of list tiles at the top of Today, swiped sideways (chosen).**
   The lists are visible the moment the app opens; the Lists tab stays for
   the full view.
3. Lists first, each with its next jobs, Today shrunk to a box. Closest to
   "everything at once" but loses Me | Everyone and Done today.

The owner picked 2 from the mockups (canvas row "Today and lists on one page",
artboard Option 2).

## Design

- On Today, between the Me | Everyone switch and the first section: a row
  headed "Lists" with a "See all" link (opens the Lists tab), then a strip of
  tiles that scrolls sideways.
- Tiles, in the Lists screen's order: Shopping (filled, "3 to get"), To do
  ("4 open"), then your lists, then the partner's shared lists. Each tile
  shows an icon, the name (two lines at most, then cut short) and its open
  count. Private lists show the lock icon; the partner's shared lists read "Alex's · 2 open".
- Tapping a tile opens that list; its back button reads "Today" and returns
  to Today.
- The strip shows on both Me and Everyone: lists don't belong to one person.
- The strip scrolls with the page (not pinned). It uses the same local data
  as the rest of Today, so it works offline and appears with the jobs, never
  before them.
- The bottom bar (Today, +, Lists) stays as it is.

## Claude's calls (correct any)

- A last tile, "New list", dashed outline with a +, opens the New list sheet.
- Tiles are 132 px wide, so about two and a half show on a phone: the cut-off
  tile is the hint that the strip scrolls. No scroll bar, no dots.
- The counts reuse the Lists screen's wording, moved into one shared helper
  so the two screens can't drift apart.
- The empty state ("Nothing for you today") sits below the strip, so the
  lists stay visible on a quiet day.

## Not changing

Data, sync, the database, the Lists screen itself, the list screen, sheets.
