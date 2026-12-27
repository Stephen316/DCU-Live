-- DCU Timetable — phase 59: a trusted student can't overwrite an admin's verdict, or sign one
-- with any name they like.
--
-- RUN ORDER: after phase 6 (which last wrote these policies) and phase 43. Safe to re-run.
--
-- Why: the "amend" UPDATE policy asked only that the caller be trusted, so any trusted
-- student could overwrite any verdict — an admin's included — and the WITH CHECK then made
-- it theirs. And `decided_by_label` was free text that nothing checked, and it goes straight
-- into the push every subscribed classmate gets ("— <label>"), so a trusted student could
-- sign a verdict "Dr Ryan".
--
-- Now:
--   • a verdict whose author is an admin account can be amended only by an admin account;
--   • a non-admin's label is one of a short fixed list (or none, shown as "an organiser").
--
-- "Admin account" is the role alone (as private.has_admin_role), not is_admin(): is_admin()
-- also needs an open console, which the app never has, and an admin posting from the app
-- must still be able to correct their own verdict.

create schema if not exists private;

-- Is this account an admin? For the policies below only — reached through the public
-- functions that follow, which answer nothing to a caller who isn't trusted.
create or replace function private.is_admin_account(uid uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select coalesce((select role = 'admin' from public.profiles where id = uid), false);
$$;

revoke all on function private.is_admin_account(uuid) from public, anon, authenticated;

-- May the caller change a verdict made by `author`? An admin account may change any; anyone
-- else, only one an admin didn't make. False for a caller who isn't trusted, so it can't be
-- used to find out which accounts are admins.
create or replace function public.may_amend_verdict(author uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select public.is_trusted()
     and (private.is_admin_account(auth.uid()) or not private.is_admin_account(author));
$$;

-- The source a verdict may be signed with. Admin accounts keep free text (the console's
-- "Dr Ryan's email"); anyone else picks from this list, which the app's own labels must
-- match. To add one, add it here and re-run this file.
create or replace function public.verdict_label_allowed(label text) returns boolean
  language sql stable security definer set search_path = '' as $$
  select label is null
      or private.is_admin_account(auth.uid())
      or label in ('the class rep', 'the lecturer''s email', 'the Loop page');
$$;

revoke all on function public.may_amend_verdict(uuid) from public, anon;
revoke all on function public.verdict_label_allowed(text) from public, anon;
grant execute on function public.may_amend_verdict(uuid) to authenticated, service_role;
grant execute on function public.verdict_label_allowed(text) to authenticated, service_role;

drop policy if exists "write" on event_verdicts;
create policy "write" on event_verdicts
  for insert with check ((select public.is_trusted())
                         and not (select public.is_banned())
                         and decided_by = (select auth.uid())
                         and public.verdict_label_allowed(decided_by_label));

-- USING is checked against the row as it was (who made it); WITH CHECK against the row as
-- it will be (who it now belongs to, and how it is signed). An upsert from the app reaches
-- an existing row through this policy too, so it can't go round it.
drop policy if exists "amend" on event_verdicts;
create policy "amend" on event_verdicts
  for update
  using      ((select public.is_trusted()) and not (select public.is_banned())
              and public.may_amend_verdict(decided_by))
  with check ((select public.is_trusted()) and not (select public.is_banned())
              and decided_by = (select auth.uid())
              and public.verdict_label_allowed(decided_by_label));

-- Check (as postgres):
--   select polname, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)
--     from pg_policy where polrelid = 'public.event_verdicts'::regclass;
--   -- labels outside the list already stored (left as they are; they change when next amended):
--   select event_key, decided_by_label from event_verdicts
--    where not public.verdict_label_allowed(decided_by_label);   -- run as postgres: auth.uid() is null
