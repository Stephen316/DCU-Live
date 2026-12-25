-- DCU Timetable — phase 54: limits on how many sign-up emails can be set off.
--
-- RUN ORDER: after phase 50. Run it BEFORE deploying the `signup` function that calls
-- `signup_throttle_hit` — the function fails every request until this exists.
-- Safe to run more than once.
--
-- Why: the function runs as the service role with JWT verification off, so nothing but its
-- own code limits it. The only limit was one link per address per minute, and the "you
-- already have an account" email had none. Anyone could flood a student's mailbox, or loop
-- through addresses and use up the mail provider's quota and the sending domain's name.
--
-- The function now counts hits per address (1 a minute, 5 a day — the same for registered
-- and new addresses, so the limit says nothing about which is which) and per network
-- (30 an hour). Buckets are stored as hashes, never the address or IP.

create table if not exists public.signup_throttle (
  bucket       text primary key,          -- e.g. 'addr-day:<sha256>'
  window_start timestamptz not null,
  hits         integer not null
);

alter table public.signup_throttle enable row level security;
-- No policies, deliberately: only the service role (the function) touches this table.
revoke all on public.signup_throttle from anon, authenticated;

-- Counts one hit on `p_bucket` and says whether it is still within `p_limit` for the current
-- window. A fixed window: the count starts again once `p_window` has passed since its first hit.
-- One statement, so two requests at once can't both read the old count.
create or replace function public.signup_throttle_hit(p_bucket text, p_limit integer, p_window interval)
  returns boolean
  language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.signup_throttle as t (bucket, window_start, hits)
  values (p_bucket, now(), 1)
  on conflict (bucket) do update set
    window_start = case when t.window_start <= now() - p_window then now() else t.window_start end,
    hits         = case when t.window_start <= now() - p_window then 1 else t.hits + 1 end
  returning hits into n;
  return n <= p_limit;
end $$;

revoke all on function public.signup_throttle_hit(text, integer, interval) from public, anon, authenticated;
grant execute on function public.signup_throttle_hit(text, integer, interval) to service_role;

-- The ten-minute sweep (phase 50) also drops counts no window can still need.
create or replace function public.purge_expired_signups() returns integer
  language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.pending_signups where expires_at < now();
  get diagnostics n = row_count;
  delete from public.signup_throttle where window_start < now() - interval '2 days';
  return n;
end $$;

revoke all on function public.purge_expired_signups() from public, anon, authenticated;

-- Check (as postgres):
--   select public.signup_throttle_hit('test', 2, '1 minute');   -- true, true, then false
--   delete from public.signup_throttle where bucket = 'test';
