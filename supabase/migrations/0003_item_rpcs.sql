-- Blossom: item mutation RPCs. The offline client replays these, possibly more
-- than once and from both phones, so each one is idempotent on p_mutation_id
-- and checks permissions itself.
--
-- Errors (the client matches these exact messages):
--   'forbidden'  the caller can't do this
--   'not_found'  the caller can't see the item (or it doesn't exist)
--   'invalid'    a constraint, unknown patch key or bad value
--
-- Rules (spec 5.3, 5.4, 5.6):
--   * Full editors (can_edit_item(list_id)) may do anything.
--   * Assignee-only callers (an item on the partner's private list assigned to
--     them) may only tick, untick, and patch the note.
--   * Field clashes: a patched field applies only if p_client_ts is newer than
--     the field's clock in field_clock. Ticking and unticking share the clock
--     key 'completed', so the latest tick/untick wins too.
--   * Delete wins: on a deleted item every call but delete_item is a no-op, and
--     deleting an item also deletes its untouched next occurrence.
--   * Ticking a repeating item creates its next occurrence exactly once, with a
--     deterministic id (uuid v5 of '<item id>:next').

-- uuid_generate_v5 comes from uuid-ossp. Supabase installs it in the
-- `extensions` schema; the PGlite test harness installs it in `public`. The
-- one function that needs it (next_occurrence_id) puts both schemas on its
-- search_path (a schema that doesn't exist is ignored), so the same SQL runs
-- unchanged in both places.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'uuid-ossp') then
    create extension "uuid-ossp" with schema extensions;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- next_due_date: the due date of a repeating item's next occurrence. Steps
-- forward from the previous due date (never from today) until the result is
-- today or later, always at least one step. Months and years are added to the
-- original due date, so Jan 31 -> Feb 28 -> Mar 31.
-- ---------------------------------------------------------------------------
create function public.next_due_date(p_due date, p_repeat text, p_today date) returns date
language plpgsql
immutable
strict
set search_path = public
as $$
declare
  v_days int;
  v_months int;
  v_n int;
  v_result date;
begin
  case p_repeat
    when 'daily' then v_days := 1;
    when 'weekly' then v_days := 7;
    when 'fortnightly' then v_days := 14;
    when 'monthly' then v_months := 1;
    when 'yearly' then v_months := 12;
    else raise exception 'invalid';
  end case;

  if v_days is not null then
    v_n := greatest(1, ceil((p_today - p_due)::numeric / v_days)::int);
    return p_due + v_n * v_days;
  end if;

  v_n := 1;
  loop
    v_result := (p_due + make_interval(months => v_n * v_months))::date;
    exit when v_result >= p_today;
    v_n := v_n + 1;
  end loop;
  return v_result;
end
$$;

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable by clients; the RPCs run as their owner).
-- ---------------------------------------------------------------------------

-- Rejects non-members, then records the mutation id. Returns false if the id
-- was already applied, in which case the caller must do nothing. The insert
-- (not a prior select) makes concurrent replays of one id wait for each other;
-- if the call later raises, the whole call rolls back and the id stays free.
create function public.claim_mutation(p_mutation_id uuid) returns boolean
language plpgsql
set search_path = public
as $$
begin
  if not public.is_member() then
    raise exception 'forbidden';
  end if;
  if p_mutation_id is null then
    raise exception 'invalid';
  end if;
  insert into public.applied_mutations (id, user_id)
  values (p_mutation_id, auth.uid())
  on conflict (id) do nothing;
  return found;
end
$$;

-- The deterministic id of an item's next occurrence. The client derives the
-- same id (uuid v5, URL namespace, '<item id>:next') for offline ticks.
create function public.next_occurrence_id(p_item_id uuid) returns uuid
language sql
immutable
strict
set search_path = public, extensions
as $$
  select uuid_generate_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8'::uuid, p_item_id::text || ':next')
$$;

-- Locks and returns the item, or raises 'not_found' if it doesn't exist or the
-- caller can't see it (same rule as the items_select policy, spec 5.4).
create function public.lock_visible_item(p_item_id uuid) returns public.items
language plpgsql
set search_path = public
as $$
declare
  v_item public.items;
begin
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if (public.can_see_list(v_item.list_id) or v_item.assignee_id = auth.uid()) is not true then
    raise exception 'not_found';
  end if;
  return v_item;
end
$$;

-- ---------------------------------------------------------------------------
-- add_item
-- ---------------------------------------------------------------------------
create function public.add_item(
  p_mutation_id uuid,
  p_item_id uuid,
  p_list_id uuid,
  p_text text,
  p_assignee_id uuid,
  p_due_date date,
  p_repeat text,
  p_repeat_assign text,
  p_note text,
  p_client_ts timestamptz
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clock jsonb;
begin
  if not public.claim_mutation(p_mutation_id) then
    return;
  end if;
  if p_item_id is null or p_client_ts is null then
    raise exception 'invalid';
  end if;
  if not exists (
    select 1 from public.lists
    where id = p_list_id and deleted_at is null and public.can_edit_item(id)
  ) then
    raise exception 'forbidden';
  end if;

  -- The add writes every field at p_client_ts, so an older patch loses.
  select jsonb_object_agg(f, to_jsonb(p_client_ts)) into v_clock
  from unnest(array['text', 'assignee_id', 'due_date', 'repeat', 'repeat_assign', 'note']) f;

  begin
    insert into public.items (
      id, list_id, text, assignee_id, due_date, repeat, repeat_assign, note, created_by, field_clock
    ) values (
      p_item_id, p_list_id, btrim(p_text), p_assignee_id, p_due_date, p_repeat,
      coalesce(p_repeat_assign, 'same'), nullif(btrim(p_note), ''), auth.uid(), v_clock
    )
    on conflict (id) do nothing;
  exception
    when integrity_constraint_violation or data_exception then
      raise exception 'invalid';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- patch_item
-- ---------------------------------------------------------------------------
create function public.patch_item(
  p_mutation_id uuid,
  p_item_id uuid,
  p_patch jsonb,
  p_client_ts timestamptz
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.items;
  v_applied jsonb;
  v_assignee_id uuid;
  v_due_date date;
begin
  if not public.claim_mutation(p_mutation_id) then
    return;
  end if;
  if p_client_ts is null or jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'invalid';
  end if;
  if exists (
    select 1 from jsonb_each(p_patch) e (k, v)
    where k not in ('text', 'assignee_id', 'due_date', 'repeat', 'repeat_assign', 'note')
       or (k in ('text', 'repeat_assign') and jsonb_typeof(v) <> 'string')
       or (k in ('assignee_id', 'due_date', 'repeat', 'note') and jsonb_typeof(v) not in ('string', 'null'))
  ) then
    raise exception 'invalid';
  end if;

  -- Validate every provided value up front, whether or not it will win the
  -- clock, so a bad value is 'invalid' however stale it is. Only the
  -- cross-field rule (a repeat needs a due date) depends on the final row and
  -- is left to the table constraint below.
  begin
    v_assignee_id := (p_patch ->> 'assignee_id')::uuid;
    v_due_date := (p_patch ->> 'due_date')::date;
  exception
    when data_exception then
      raise exception 'invalid';
  end;
  if coalesce(btrim(p_patch ->> 'text') = '' or char_length(btrim(p_patch ->> 'text')) > 500, false)
     or coalesce(char_length(btrim(p_patch ->> 'note')) > 1000, false)
     or coalesce(p_patch ->> 'repeat' not in ('daily', 'weekly', 'fortnightly', 'monthly', 'yearly'), false)
     or coalesce(p_patch ->> 'repeat_assign' not in ('same', 'anyone'), false)
     or (v_assignee_id is not null and not exists (select 1 from public.profiles where id = v_assignee_id)) then
    raise exception 'invalid';
  end if;

  v_item := public.lock_visible_item(p_item_id);
  if v_item.deleted_at is not null then
    return;
  end if;
  if not public.can_edit_item(v_item.list_id)
     and exists (select 1 from jsonb_object_keys(p_patch) k where k <> 'note') then
    raise exception 'forbidden';
  end if;

  -- The fields whose clock this patch beats, each stamped with p_client_ts.
  select jsonb_object_agg(k, to_jsonb(p_client_ts)) into v_applied
  from jsonb_object_keys(p_patch) k
  where p_client_ts > coalesce((v_item.field_clock ->> k)::timestamptz, '-infinity');
  if v_applied is null then
    return;
  end if;

  begin
    update public.items set
      text = case when v_applied ? 'text' then btrim(p_patch ->> 'text') else text end,
      assignee_id = case when v_applied ? 'assignee_id' then v_assignee_id else assignee_id end,
      due_date = case when v_applied ? 'due_date' then v_due_date else due_date end,
      repeat = case when v_applied ? 'repeat' then p_patch ->> 'repeat' else repeat end,
      repeat_assign = case when v_applied ? 'repeat_assign' then p_patch ->> 'repeat_assign' else repeat_assign end,
      note = case when v_applied ? 'note' then nullif(btrim(p_patch ->> 'note'), '') else note end,
      field_clock = field_clock || v_applied
    where id = p_item_id;
  exception
    when integrity_constraint_violation or data_exception then
      raise exception 'invalid';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- complete_item: tick off. Ticks and unticks share the clock 'completed': the
-- call applies only if p_client_ts is newer. A repeating item gets its next
-- occurrence only when it really goes from unticked to ticked, and the insert
-- is on conflict do nothing, so the next occurrence exists at most once.
-- ---------------------------------------------------------------------------
create function public.complete_item(
  p_mutation_id uuid,
  p_item_id uuid,
  p_today date,
  p_client_ts timestamptz
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.items;
begin
  if not public.claim_mutation(p_mutation_id) then
    return;
  end if;
  if p_today is null or p_client_ts is null then
    raise exception 'invalid';
  end if;

  -- Visible means full editor or assignee; both may tick.
  v_item := public.lock_visible_item(p_item_id);
  if v_item.deleted_at is not null
     or p_client_ts <= coalesce((v_item.field_clock ->> 'completed')::timestamptz, '-infinity') then
    return;
  end if;

  -- Already ticked: the newer tick wins the clock but keeps the first tick's
  -- time and person ("both people tick it: it's simply ticked").
  update public.items
  set completed_at = coalesce(completed_at, p_client_ts),
      completed_by = case when completed_at is null then auth.uid() else completed_by end,
      field_clock = field_clock || jsonb_build_object('completed', p_client_ts)
  where id = p_item_id;

  if v_item.completed_at is null and v_item.repeat is not null then
    insert into public.items (
      id, list_id, text, assignee_id, due_date, repeat, repeat_assign, note, created_by
    ) values (
      public.next_occurrence_id(p_item_id),
      v_item.list_id,
      v_item.text,
      case when v_item.repeat_assign = 'same' then v_item.assignee_id end,
      public.next_due_date(v_item.due_date, v_item.repeat, p_today),
      v_item.repeat,
      v_item.repeat_assign,
      v_item.note,
      v_item.created_by
    )
    on conflict (id) do nothing;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- uncomplete_item: untick, if p_client_ts beats the 'completed' clock. A next
-- occurrence already created is left alone.
-- ---------------------------------------------------------------------------
create function public.uncomplete_item(
  p_mutation_id uuid,
  p_item_id uuid,
  p_client_ts timestamptz
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.items;
begin
  if not public.claim_mutation(p_mutation_id) then
    return;
  end if;
  if p_client_ts is null then
    raise exception 'invalid';
  end if;

  v_item := public.lock_visible_item(p_item_id);
  if v_item.deleted_at is not null
     or p_client_ts <= coalesce((v_item.field_clock ->> 'completed')::timestamptz, '-infinity') then
    return;
  end if;

  update public.items
  set completed_at = null,
      completed_by = null,
      field_clock = field_clock || jsonb_build_object('completed', p_client_ts)
  where id = p_item_id;
end
$$;

-- ---------------------------------------------------------------------------
-- delete_item: soft delete (pull_changes propagates it). Full editors only.
-- Delete wins even over a tick that reached the server first: the next
-- occurrence that tick created is deleted too, unless someone has touched it
-- (ticked it, or changed any field, which leaves a mark in field_clock).
-- ---------------------------------------------------------------------------
create function public.delete_item(p_mutation_id uuid, p_item_id uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.items;
begin
  if not public.claim_mutation(p_mutation_id) then
    return;
  end if;

  v_item := public.lock_visible_item(p_item_id);
  if not public.can_edit_item(v_item.list_id) then
    raise exception 'forbidden';
  end if;
  if v_item.deleted_at is not null then
    return;
  end if;

  update public.items set deleted_at = now() where id = p_item_id;

  update public.items
  set deleted_at = now()
  where id = public.next_occurrence_id(p_item_id)
    and deleted_at is null
    and completed_at is null
    and field_clock = '{}'::jsonb;
end
$$;

-- ---------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE to anon; take it back.
-- ---------------------------------------------------------------------------
revoke execute on function public.claim_mutation(uuid) from public, anon, authenticated;
revoke execute on function public.lock_visible_item(uuid) from public, anon, authenticated;
revoke execute on function public.next_occurrence_id(uuid) from public, anon, authenticated;

revoke execute on function public.next_due_date(date, text, date) from public, anon;
revoke execute on function public.add_item(uuid, uuid, uuid, text, uuid, date, text, text, text, timestamptz) from public, anon;
revoke execute on function public.patch_item(uuid, uuid, jsonb, timestamptz) from public, anon;
revoke execute on function public.complete_item(uuid, uuid, date, timestamptz) from public, anon;
revoke execute on function public.uncomplete_item(uuid, uuid, timestamptz) from public, anon;
revoke execute on function public.delete_item(uuid, uuid) from public, anon;

grant execute on function public.next_due_date(date, text, date) to authenticated;
grant execute on function public.add_item(uuid, uuid, uuid, text, uuid, date, text, text, text, timestamptz) to authenticated;
grant execute on function public.patch_item(uuid, uuid, jsonb, timestamptz) to authenticated;
grant execute on function public.complete_item(uuid, uuid, date, timestamptz) to authenticated;
grant execute on function public.uncomplete_item(uuid, uuid, timestamptz) to authenticated;
grant execute on function public.delete_item(uuid, uuid) to authenticated;
