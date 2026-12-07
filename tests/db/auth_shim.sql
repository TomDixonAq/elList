-- TEST-ONLY stand-in for the parts of Supabase's `auth` schema and roles that
-- the migrations rely on. Real Supabase already provides all of this, so this
-- file must never be copied into supabase/migrations/.

create schema if not exists auth;

create table auth.users (
  id uuid primary key,
  email text,
  -- Supabase sets this for anonymous sign-ins (0006 skips them).
  is_anonymous boolean not null default false
);

create or replace function auth.uid() returns uuid
language sql stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
end
$$;

-- Supabase lets these roles resolve auth.uid(), which RLS policies call.
grant usage on schema auth to anon, authenticated;

-- Mirror Supabase's default privileges: anything the migrations create in
-- `public` is granted to anon and authenticated unless a migration revokes it.
-- Without this the grant tests would pass vacuously in PGlite.
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
