-- Blossom: cap membership at two people in the database itself, and keep the
-- order of items added offline.
--
-- 1. handle_new_user (0001) gave every new auth user a profile, and having a
--    profile is what makes someone a member (is_member, 0002). Sign-ups are
--    turned off in the dashboard, but that is configuration, not a rule. Now
--    the trigger skips anonymous users and creates a profile only while there
--    are fewer than two. is_member is unchanged: an auth user without a
--    profile is forbidden from every function and sees no rows.
-- 2. add_item (0003) stamped created_at with the server's now(), so items
--    added offline took the time they reached the server, not the time they
--    were added. It now uses p_client_ts. Signature, checks and errors are
--    otherwise identical.

-- ---------------------------------------------------------------------------
-- handle_new_user: at most two profiles, none for anonymous users.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Read through jsonb so this also runs where auth.users has no
  -- is_anonymous column; a missing or null value counts as not anonymous.
  if coalesce((to_jsonb(new) ->> 'is_anonymous')::boolean, false) then
    return new;
  end if;
  -- Serialise concurrent sign-ups so two of them can't both see one free slot.
  perform pg_advisory_xact_lock(hashtext('blossom.handle_new_user'));
  if (select count(*) from public.profiles) < 2 then
    insert into public.profiles (id) values (new.id);
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- add_item: as 0003, but created_at = p_client_ts.
-- ---------------------------------------------------------------------------
create or replace function public.add_item(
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
      id, list_id, text, assignee_id, due_date, repeat, repeat_assign, note, created_by, created_at, field_clock
    ) values (
      p_item_id, p_list_id, btrim(p_text), p_assignee_id, p_due_date, p_repeat,
      coalesce(p_repeat_assign, 'same'), nullif(btrim(p_note), ''), auth.uid(), p_client_ts, v_clock
    )
    on conflict (id) do nothing;
  exception
    when integrity_constraint_violation or data_exception then
      raise exception 'invalid';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- Grants. create or replace keeps existing privileges; restated so this file
-- says what it means on its own.
-- ---------------------------------------------------------------------------
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.add_item(uuid, uuid, uuid, text, uuid, date, text, text, text, timestamptz) from public, anon;
grant execute on function public.add_item(uuid, uuid, uuid, text, uuid, date, text, text, text, timestamptz) to authenticated;
