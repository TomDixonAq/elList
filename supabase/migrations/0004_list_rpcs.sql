-- Blossom: list and profile RPCs (online only), and pull_changes, the single
-- read path the local-first client syncs from.
--
-- Errors (same strings as 0003; the client matches them exactly):
--   'forbidden'  the caller isn't a member, or can see the list but may not
--                do this to it
--   'not_found'  the caller can't see the list, it doesn't exist, or it has
--                been deleted (deleted lists are invisible to writes)
--   'invalid'    a constraint or a bad value, including a duplicate list id
--
-- Rules (spec 5.2, 5.4):
--   * Only the owner may rename a list, delete it, or switch its privacy.
--   * Household lists have no owner: either person may rename them; nobody may
--     delete them or make them private.

-- ---------------------------------------------------------------------------
-- Internal helper (not callable by clients; the RPCs run as their owner).
-- Rejects non-members, then locks and returns the list, or raises 'not_found'
-- if it doesn't exist, the caller can't see it, or it has been deleted.
-- ---------------------------------------------------------------------------
create function public.lock_writable_list(p_list_id uuid) returns public.lists
language plpgsql
set search_path = public
as $$
declare
  v_list public.lists;
begin
  if not public.is_member() then
    raise exception 'forbidden';
  end if;
  select * into v_list from public.lists where id = p_list_id for update;
  if not found or v_list.deleted_at is not null or not public.can_see_list(v_list.id) then
    raise exception 'not_found';
  end if;
  return v_list;
end
$$;

-- ---------------------------------------------------------------------------
-- create_list: the caller owns it. Online only, so a duplicate id is an error
-- ('invalid'), not a replay.
-- ---------------------------------------------------------------------------
create function public.create_list(p_list_id uuid, p_name text, p_is_shared boolean default true) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_member() then
    raise exception 'forbidden';
  end if;
  if p_list_id is null or p_is_shared is null then
    raise exception 'invalid';
  end if;
  begin
    insert into public.lists (id, name, owner_id, is_household, is_shared)
    values (p_list_id, btrim(p_name), auth.uid(), false, p_is_shared);
  exception
    when integrity_constraint_violation or data_exception then
      raise exception 'invalid';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- rename_list: the owner, or anyone on a household list.
-- ---------------------------------------------------------------------------
create function public.rename_list(p_list_id uuid, p_name text) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_list public.lists;
begin
  v_list := public.lock_writable_list(p_list_id);
  if not v_list.is_household and v_list.owner_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;
  begin
    update public.lists set name = btrim(p_name) where id = p_list_id;
  exception
    when integrity_constraint_violation or data_exception then
      raise exception 'invalid';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- set_list_shared: the owner only, never on a household list. When the value
-- really changes, every item on the list is touched (its updated_at trigger
-- fires) so a cursor pull hands the partner the items of a list that has just
-- become shared again, however old they are. Items of a list going private
-- drop out of the partner's visible_item_ids instead.
-- ---------------------------------------------------------------------------
create function public.set_list_shared(p_list_id uuid, p_is_shared boolean) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_list public.lists;
begin
  v_list := public.lock_writable_list(p_list_id);
  if v_list.is_household or v_list.owner_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;
  if p_is_shared is null then
    raise exception 'invalid';
  end if;
  if p_is_shared = v_list.is_shared then
    return;
  end if;
  update public.lists set is_shared = p_is_shared where id = p_list_id;
  update public.items set updated_at = clock_timestamp() where list_id = p_list_id;
end
$$;

-- ---------------------------------------------------------------------------
-- delete_list: the owner only, never on a household list. A soft delete of
-- the list and every item on it that isn't already deleted, so the updated_at
-- triggers fire and pull_changes passes the tombstones on.
-- ---------------------------------------------------------------------------
create function public.delete_list(p_list_id uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_list public.lists;
begin
  v_list := public.lock_writable_list(p_list_id);
  if v_list.is_household or v_list.owner_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;
  update public.lists set deleted_at = now() where id = p_list_id;
  update public.items set deleted_at = now() where list_id = p_list_id and deleted_at is null;
end
$$;

-- ---------------------------------------------------------------------------
-- update_profile: the caller's own display name (1 to 40 characters trimmed).
-- ---------------------------------------------------------------------------
create function public.update_profile(p_display_name text) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_member() then
    raise exception 'forbidden';
  end if;
  if p_display_name is null then
    raise exception 'invalid';
  end if;
  begin
    update public.profiles set display_name = btrim(p_display_name) where id = auth.uid();
  exception
    when integrity_constraint_violation or data_exception then
      raise exception 'invalid';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- pull_changes: security invoker, so the RLS policies on profiles, lists and
-- items decide what the caller sees; a private list never leaks. A non-member
-- gets 'forbidden'.
--
-- Returns {
--   server_time:      ISO-8601 timestamptz string, taken at the start of the
--                     call; the client sends it back as p_since next time,
--   profiles:         every profile row (there are two),
--   lists, items:     every column of each visible row with
--                     updated_at > p_since - 10 seconds (all rows when p_since
--                     is null), deleted rows (tombstones) included,
--   visible_list_ids,
--   visible_item_ids: ids (uuid strings) of every visible row that isn't
--                     deleted, so the client can drop rows it can no longer
--                     see. Never null: [] when empty.
-- }
-- The 10 second overlap covers rows stamped before server_time but committed
-- after this call's snapshot. Everything is read in one statement, so one
-- snapshot.
-- ---------------------------------------------------------------------------
create function public.pull_changes(p_since timestamptz) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_from timestamptz := coalesce(p_since - interval '10 seconds', '-infinity');
begin
  if not public.is_member() then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'server_time', to_jsonb(v_now),
    'profiles', coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from public.profiles p), '[]'::jsonb),
    'lists', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.updated_at) from public.lists l where l.updated_at > v_from),
      '[]'::jsonb),
    'items', coalesce(
      (select jsonb_agg(to_jsonb(i) order by i.updated_at) from public.items i where i.updated_at > v_from),
      '[]'::jsonb),
    'visible_list_ids', coalesce(
      (select jsonb_agg(l.id) from public.lists l where l.deleted_at is null),
      '[]'::jsonb),
    'visible_item_ids', coalesce(
      (select jsonb_agg(i.id) from public.items i where i.deleted_at is null),
      '[]'::jsonb)
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE to anon; take it back.
-- ---------------------------------------------------------------------------
revoke execute on function public.lock_writable_list(uuid) from public, anon, authenticated;

revoke execute on function public.create_list(uuid, text, boolean) from public, anon;
revoke execute on function public.rename_list(uuid, text) from public, anon;
revoke execute on function public.set_list_shared(uuid, boolean) from public, anon;
revoke execute on function public.delete_list(uuid) from public, anon;
revoke execute on function public.update_profile(text) from public, anon;
revoke execute on function public.pull_changes(timestamptz) from public, anon;

grant execute on function public.create_list(uuid, text, boolean) to authenticated;
grant execute on function public.rename_list(uuid, text) to authenticated;
grant execute on function public.set_list_shared(uuid, boolean) to authenticated;
grant execute on function public.delete_list(uuid) to authenticated;
grant execute on function public.update_profile(text) to authenticated;
grant execute on function public.pull_changes(timestamptz) to authenticated;
