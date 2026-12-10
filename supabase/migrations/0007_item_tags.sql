-- elList: one optional tag per item ("Bakery", "Living Room"). The list groups
-- its items under their tags. Run this in Supabase BEFORE the app that uses it
-- goes live: older apps keep working, but a newer app's tag changes are
-- refused until it is here.

alter table public.items
  add column tag text null
  constraint items_tag_check check (tag is null or (btrim(tag) <> '' and char_length(tag) <= 40));

-- ---------------------------------------------------------------------------
-- add_item: as 0006 (created_at = p_client_ts) plus p_tag, last and optional, so a call from an
-- app that predates tags still matches. Every field, tag included, is stamped
-- with p_client_ts.
-- ---------------------------------------------------------------------------
drop function public.add_item(uuid, uuid, uuid, text, uuid, date, text, text, text, timestamptz);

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
  p_client_ts timestamptz,
  p_tag text default null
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

  select jsonb_object_agg(f, to_jsonb(p_client_ts)) into v_clock
  from unnest(array['text', 'assignee_id', 'due_date', 'repeat', 'repeat_assign', 'note', 'tag']) f;

  begin
    insert into public.items (
      id, list_id, text, assignee_id, due_date, repeat, repeat_assign, note, tag, created_by, created_at, field_clock
    ) values (
      p_item_id, p_list_id, btrim(p_text), p_assignee_id, p_due_date, p_repeat,
      coalesce(p_repeat_assign, 'same'), nullif(btrim(p_note), ''), nullif(btrim(p_tag), ''), auth.uid(), p_client_ts, v_clock
    )
    on conflict (id) do nothing;
  exception
    when integrity_constraint_violation or data_exception then
      raise exception 'invalid';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- patch_item: as in 0003, plus 'tag' (text or null; blank means no tag). The
-- assignee-only rule is unchanged: they may patch the note only.
-- ---------------------------------------------------------------------------
create or replace function public.patch_item(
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
    where k not in ('text', 'assignee_id', 'due_date', 'repeat', 'repeat_assign', 'note', 'tag')
       or (k in ('text', 'repeat_assign') and jsonb_typeof(v) <> 'string')
       or (k in ('assignee_id', 'due_date', 'repeat', 'note', 'tag') and jsonb_typeof(v) not in ('string', 'null'))
  ) then
    raise exception 'invalid';
  end if;

  begin
    v_assignee_id := (p_patch ->> 'assignee_id')::uuid;
    v_due_date := (p_patch ->> 'due_date')::date;
  exception
    when data_exception then
      raise exception 'invalid';
  end;
  if coalesce(btrim(p_patch ->> 'text') = '' or char_length(btrim(p_patch ->> 'text')) > 500, false)
     or coalesce(char_length(btrim(p_patch ->> 'note')) > 1000, false)
     or coalesce(char_length(btrim(p_patch ->> 'tag')) > 40, false)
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
      tag = case when v_applied ? 'tag' then nullif(btrim(p_patch ->> 'tag'), '') else tag end,
      field_clock = field_clock || v_applied
    where id = p_item_id;
  exception
    when integrity_constraint_violation or data_exception then
      raise exception 'invalid';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- complete_item: as in 0003; the next occurrence also keeps the tag.
-- ---------------------------------------------------------------------------
create or replace function public.complete_item(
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

  v_item := public.lock_visible_item(p_item_id);
  if v_item.deleted_at is not null
     or p_client_ts <= coalesce((v_item.field_clock ->> 'completed')::timestamptz, '-infinity') then
    return;
  end if;

  update public.items
  set completed_at = coalesce(completed_at, p_client_ts),
      completed_by = case when completed_at is null then auth.uid() else completed_by end,
      field_clock = field_clock || jsonb_build_object('completed', p_client_ts)
  where id = p_item_id;

  if v_item.completed_at is null and v_item.repeat is not null then
    insert into public.items (
      id, list_id, text, assignee_id, due_date, repeat, repeat_assign, note, tag, created_by
    ) values (
      public.next_occurrence_id(p_item_id),
      v_item.list_id,
      v_item.text,
      case when v_item.repeat_assign = 'same' then v_item.assignee_id end,
      public.next_due_date(v_item.due_date, v_item.repeat, p_today),
      v_item.repeat,
      v_item.repeat_assign,
      v_item.note,
      v_item.tag,
      v_item.created_by
    )
    on conflict (id) do nothing;
  end if;
end
$$;

revoke execute on function public.add_item(uuid, uuid, uuid, text, uuid, date, text, text, text, timestamptz, text) from public, anon;
grant execute on function public.add_item(uuid, uuid, uuid, text, uuid, date, text, text, text, timestamptz, text) to authenticated;
