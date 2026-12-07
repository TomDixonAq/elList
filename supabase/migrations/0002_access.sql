-- Blossom: access rules. Clients may only SELECT, and only what RLS allows;
-- every write goes through security definer RPCs (later migrations).

-- ---------------------------------------------------------------------------
-- Helpers. security definer so they can read the tables they check without
-- recursing into RLS; owned by the migration runner.
-- ---------------------------------------------------------------------------

-- The caller is one of the two people (has a profile).
create function public.is_member() returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid())
$$;

-- The caller may see the list: household, shared, or their own private list.
create function public.can_see_list(p_list_id uuid) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_member()
     and exists (
       select 1
       from public.lists l
       where l.id = p_list_id
         and (l.is_household or l.is_shared or l.owner_id = auth.uid())
     )
$$;

-- The caller may fully edit items on the list (text, due date, repeat,
-- assignee, delete). Same rule as seeing the list: an assignee who cannot see
-- the list may only tick/untick/edit the note, which the RPCs check separately.
create function public.can_edit_item(p_list_id uuid) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.can_see_list(p_list_id)
$$;

-- Only signed-in users need these (RLS policies call them as the caller).
revoke execute on function public.is_member() from public, anon;
revoke execute on function public.can_see_list(uuid) from public, anon;
revoke execute on function public.can_edit_item(uuid) from public, anon;
grant execute on function public.is_member() to authenticated;
grant execute on function public.can_see_list(uuid) to authenticated;
grant execute on function public.can_edit_item(uuid) to authenticated;

-- Trigger functions are never called directly.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.lists enable row level security;
alter table public.items enable row level security;
alter table public.applied_mutations enable row level security;

create policy profiles_select on public.profiles
  for select to authenticated
  using (public.is_member());

create policy lists_select on public.lists
  for select to authenticated
  using (public.can_see_list(id));

-- An item is visible if its list is, or if it is assigned to the caller
-- (the one exception for private lists: spec 5.4).
create policy items_select on public.items
  for select to authenticated
  using (public.is_member() and (public.can_see_list(list_id) or assignee_id = auth.uid()));

-- applied_mutations: no policy, so no rows for anyone but the RPCs.

-- ---------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant everything to anon and
-- authenticated; take it all back and allow reads only.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.lists, public.items to authenticated;
