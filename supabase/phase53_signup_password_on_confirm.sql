-- DCU Timetable — phase 53: the password is chosen on the link's page, not with the request.
--
-- RUN ORDER: after phase 50. Run it, then deploy the `signup` function straight after.
-- Safe to run more than once.
--
-- Why: phase 50 stored the password with the pending sign-up. Anyone could send a sign-up
-- request for someone else's address with a password of their own; the newest request
-- replaced the stored one, and the link in the real student's inbox then made the account
-- with the stranger's password. Now a request stores nothing but the link's hash, and the
-- password is typed on the page the link opens — which only the mailbox's owner can reach.
--
-- In the gap between running this and deploying the function, a link from the old function
-- whose row has been cleared below answers "Something went wrong"; once the new function is
-- live the same link works, and asks for the password.
--
-- ⚠️  AFTER DEPLOYING: the function no longer reads SIGNUP_ENC_KEY. Delete that secret
--     (Edge Functions → Secrets) once the new version is live.

alter table public.pending_signups alter column secret drop not null;

-- The encrypted passwords stored so far are no longer used. Cleared rather than kept until
-- they expire: a secret nobody needs is one less to lose.
update public.pending_signups set secret = null where secret is not null;

-- Once the new function has been live for an hour (every older link expired), the column
-- can go too:
--   alter table public.pending_signups drop column if exists secret;

-- Check:
--   select count(*) from public.pending_signups where secret is not null;   -- 0
