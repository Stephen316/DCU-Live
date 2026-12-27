-- DCU Timetable — phase 58: drop module_deadlines' unused "delete own" policy.
--
-- RUN ORDER: after phase 51. Safe to re-run.
--
-- Why: since phase 51 a poster withdraws a deadline through withdraw_deadline(), which also
-- keeps a rejected one (phase 3 needs it to recognise a repeat). The policy phase 6 left
-- behind still allowed a direct DELETE of one's own rows — useless for a filtered DELETE (the
-- base table has no student SELECT policy, so it matches nothing), but it made the table look
-- writable by students, and an unfiltered DELETE is not held to SELECT the same way. With no
-- DELETE policy, RLS refuses every student delete; withdraw_deadline() runs as its owner.

drop policy if exists "delete own" on public.module_deadlines;

-- Check:
--   select polname, polcmd from pg_policy where polrelid = 'public.module_deadlines'::regclass;
--   -- no row with polcmd = 'd' other than an admin one
