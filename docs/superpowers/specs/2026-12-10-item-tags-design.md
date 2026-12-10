# Item tags, grouped on the list (short design)

**Why:** on Shopping, see which part of the shop each thing is in ("Bakery");
on a project list, keep jobs for one room together ("Living Room"). The list
should walk you through it a section at a time.

**Decided by the user:** tags group the list under headings (not just a label).

## What it does

- An item has at most one tag: free text, trimmed, 1–40 characters.
- A list with any tagged open item shows them under tag headings, A–Z
  (ignoring case), each group in the list's normal order (due date, undated
  last). Untagged items come last under "Other". A list with no tags looks as
  it does today. Done items stay one flat list.
- Tags belong to their list: the choices offered are the tags already used on
  that list. "bakery" and "Bakery" are the same group; a new tag typed with
  different case takes the existing spelling.
- Set or change a tag in the item sheet: a Tag row with the list's tags as
  chips (tap the chosen one again to clear it) and "+ New" to type one. Same
  editing rights as Who and When.
- Adding from the add bar: if this list already has an item with the same
  text (ignoring case) that has a tag, the new one gets that tag. Buying milk
  again lands under Dairy without asking.
- A repeating item's next occurrence keeps its tag.

## Approaches (my call, from the user's "go with grouping")

1. **A `tag` column on items** (chosen): one optional text field, synced and
   conflict-resolved like the note. Tags per list fall out of the items.
2. A tags table per list with ordering: allows a custom walking order for
   the shop, but needs new tables, RPCs and management screens. Later, if
   A–Z isn't good enough.
3. Several tags per item: no grouping rule is obvious when an item sits in
   two groups. Not needed for aisles or rooms.

## Database

Migration `0007_item_tags.sql`: `items.tag` (check: null, or trimmed non-empty
≤ 40 chars). `add_item` gains `p_tag text default null` at the end (old
clients still work); `patch_item` accepts `tag`; `complete_item` copies the
tag to the next occurrence. **The migration must be run in Supabase before
the app is pushed**, or new clients' tag changes are refused.

## Not now

Custom group order, renaming a tag across a list, tags on Today rows, a
"+" on a group heading to add straight into it.
