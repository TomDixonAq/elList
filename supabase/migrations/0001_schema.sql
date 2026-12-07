-- Blossom: tables, constraints and triggers.
-- Access rules (helpers, RLS, grants) live in 0002_access.sql.

-- ---------------------------------------------------------------------------
-- profiles: one row per auth user, created by trigger on sign-up/invite.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text null
    check (display_name is null or (btrim(display_name) <> '' and char_length(display_name) <= 40)),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- lists: owned (shared or private) or household (no owner, always shared).
-- ---------------------------------------------------------------------------
create table public.lists (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> '' and char_length(name) <= 80),
  owner_id uuid null references public.profiles (id),
  is_household boolean not null default false,
  is_shared boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz null,
  constraint lists_household_has_no_owner check (is_household = (owner_id is null)),
  constraint lists_household_is_shared check (not is_household or is_shared)
);

create index lists_owner_id_idx on public.lists (owner_id);

-- ---------------------------------------------------------------------------
-- items
-- ---------------------------------------------------------------------------
create table public.items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists (id),
  text text not null check (btrim(text) <> '' and char_length(text) <= 500),
  assignee_id uuid null references public.profiles (id),
  due_date date null,
  repeat text null check (repeat in ('daily', 'weekly', 'fortnightly', 'monthly', 'yearly')),
  repeat_assign text not null default 'same' check (repeat_assign in ('same', 'anyone')),
  note text null check (char_length(note) <= 1000),
  completed_at timestamptz null,
  completed_by uuid null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz null,
  field_clock jsonb not null default '{}',
  constraint items_repeat_needs_due_date check (repeat is null or due_date is not null)
);

create index items_list_id_idx on public.items (list_id);
create index items_assignee_id_idx on public.items (assignee_id);

-- ---------------------------------------------------------------------------
-- applied_mutations: idempotency ledger for client-generated mutation ids.
-- ---------------------------------------------------------------------------
create table public.applied_mutations (
  id uuid primary key,
  user_id uuid not null,
  applied_at timestamptz default now()
);

-- ---------------------------------------------------------------------------
-- New auth user -> empty profile (standard Supabase pattern).
-- ---------------------------------------------------------------------------
create function public.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create function public.set_updated_at() returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end
$$;

create trigger lists_set_updated_at
  before update on public.lists
  for each row execute function public.set_updated_at();

create trigger items_set_updated_at
  before update on public.items
  for each row execute function public.set_updated_at();
