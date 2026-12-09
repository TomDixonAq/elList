-- elList: start again with no tasks and no lists of your own.
-- NOT a migration. Run it by hand in the Supabase SQL editor.
--
-- Deletes every task and every list except Shopping and To do. It can't be
-- undone. Accounts and names (profiles) are kept, so nobody has to sign up
-- again.
--
-- Afterwards, on each phone: You → Sign out, then sign back in. That empties
-- the copy saved on the phone, so old tasks don't come back.

begin;
delete from public.items;
delete from public.lists where not is_household;
delete from public.applied_mutations;
commit;

-- Check: should show 0 tasks and 2 lists (Shopping, To do).
select
  (select count(*) from public.items) as tasks,
  (select count(*) from public.lists) as lists;
