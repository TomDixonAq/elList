-- Blossom: the two household lists, and the realtime publication.

-- Household lists (spec 5.2): no owner, always shared. The client knows these
-- ids (the home-screen + adds to "To do").
insert into public.lists (id, name, owner_id, is_household, is_shared) values
  ('00000000-0000-4000-8000-000000000001', 'Shopping', null, true, true),
  ('00000000-0000-4000-8000-000000000002', 'To do', null, true, true)
on conflict (id) do nothing;

-- Realtime only pokes the client to sync sooner; the data still comes through
-- pull_changes. Supabase creates the supabase_realtime publication; PGlite
-- (the test harness) doesn't, so the step is skipped there.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.lists, public.items;
  end if;
end
$$;
