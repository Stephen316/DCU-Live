-- DCU Timetable — phase 56: a class changed a second time sends a second push.
--
-- RUN ORDER: after phases 37–39. Safe to re-run.
--
-- Why: the outbox removes repeats on (kind, ref, subscription), and a verdict's ref was
-- "<event_key>:<state>". So a class moved once and then moved again (another room, another
-- time) never sent the second push, and neither did a class cancelled again after "it's on
-- after all": the student's last notification kept the old details.
--
-- Now the ref is "<event_key>:<state>@<when decided>", and `decided_at` moves forward
-- whenever the decision itself changes (state, room or time — not a note's wording, which
-- would push again for a typo). The refs already in the outbox are rewritten to the new form
-- in the same run, so the verdicts already sent aren't sent a second time.
--
-- queue_pushes() below is phase 37's, which the live project was checked to match on
-- 11 Nov 2026, with only steps 1 and 2 changed.

-- The ref a verdict's push is filed under.
create or replace function public.verdict_push_ref(p_key text, p_state text, p_decided timestamptz)
  returns text language sql stable set search_path = '' as $$
  select p_key || ':' || p_state || '@' || floor(extract(epoch from p_decided))::bigint::text;
$$;

revoke all on function public.verdict_push_ref(text, text, timestamptz) from public, anon, authenticated;

-- The app replaces a verdict with an upsert that doesn't send decided_at, so it is set here.
create or replace function public.touch_verdict_decided_at() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if new.state is distinct from old.state
     or new.room_override is distinct from old.room_override
     or new.start_override is distinct from old.start_override then
    -- Never backwards, and never the same second, or the new ref would equal the old one.
    new.decided_at := greatest(now(), old.decided_at + interval '1 second');
  end if;
  return new;
end $$;

revoke all on function public.touch_verdict_decided_at() from public, anon, authenticated;

drop trigger if exists event_verdicts_touch_decided_at on public.event_verdicts;
create trigger event_verdicts_touch_decided_at
  before update on public.event_verdicts
  for each row execute function public.touch_verdict_decided_at();

-- Refs already sent, in the old form, for verdicts still standing: moved to the new form, so
-- the next run sees them as sent. Old refs for a state the verdict has since left stay as
-- they are; nothing new can match them, and step 2 still finds a ":cancelled" one below.
update public.push_outbox o
   set ref = public.verdict_push_ref(v.event_key, v.state, v.decided_at)
  from public.event_verdicts v
 where o.kind = 'class'
   and o.ref = v.event_key || ':' || v.state;

create or replace function public.queue_pushes()
  returns integer language plpgsql security definer set search_path = '' as $$
declare
  queued integer := 0;
  n      integer;
  fn_url text;
  fn_key text;
begin
  -- 1. An organiser's verdict: cancelled or moved. Above the crowd, as in the app. The ref
  --    carries when it was decided (phase 56), so a class moved a second time, or called
  --    off again after "it's on after all", is a new push rather than a repeat of the first.
  insert into public.push_outbox (kind, ref, subscription_id, payload)
  select 'class', public.verdict_push_ref(v.event_key, v.state, v.decided_at), s.id,
         jsonb_build_object('type', 'verdict', 'eventKey', v.event_key, 'state', v.state,
                            'room', v.room_override, 'start', v.start_override, 'note', v.note,
                            'by', v.decided_by_label, 'names', s.module_names)
    from public.event_verdicts v
    join public.push_subscriptions s on s.class_status and s.event_keys @> array[v.event_key]
   where v.state in ('cancelled', 'moved')
     and public.event_key_start(v.event_key) between now() and now() + interval '15 days'
  on conflict do nothing;
  get diagnostics n = row_count; queued := queued + n;

  -- 2. "It's on after all": a verdict of running, only to those told it was off.
  insert into public.push_outbox (kind, ref, subscription_id, payload)
  select 'class', public.verdict_push_ref(v.event_key, 'running', v.decided_at), s.id,
         jsonb_build_object('type', 'verdict', 'eventKey', v.event_key, 'state', 'running',
                            'note', v.note, 'by', v.decided_by_label, 'names', s.module_names)
    from public.event_verdicts v
    join public.push_subscriptions s on s.class_status and s.event_keys @> array[v.event_key]
   where v.state = 'running'
     and public.event_key_start(v.event_key) between now() and now() + interval '15 days'
     and exists (select 1 from public.push_outbox o
                  where o.subscription_id = s.id and o.kind = 'class'
                    and (starts_with(o.ref, v.event_key || ':cancelled@')
                         or o.ref in (v.event_key || ':cancelled', v.event_key || ':crowd')))
  on conflict do nothing;
  get diagnostics n = row_count; queued := queued + n;

  -- 3. The crowd calling it off, with no verdict either way: the app's bar of 3 reports
  --    and 2 more than "it went ahead" (CancellationRules), banned accounts not counted.
  --    Not to those who reported it themselves: they know.
  insert into public.push_outbox (kind, ref, subscription_id, payload)
  select 'class', t.event_key || ':crowd', s.id,
         jsonb_build_object('type', 'crowd', 'eventKey', t.event_key, 'count', t.cancelled,
                            'names', s.module_names)
    from (select r.event_key,
                 count(distinct r.reporter_id) filter (where r.stance = 'cancelled') as cancelled,
                 count(distinct r.reporter_id) filter (where r.stance = 'on')        as went_ahead
            from public.cancellation_reports r
            left join public.profiles p on p.id::text = r.reporter_id
           where r.reported_at > now() - interval '15 days'
             and not coalesce(p.banned_until > now(), false)
           group by r.event_key) t
    join public.push_subscriptions s on s.class_status and s.event_keys @> array[t.event_key]
   where t.cancelled >= 3 and t.cancelled - t.went_ahead >= 2
     and public.event_key_start(t.event_key) between now() and now() + interval '15 days'
     and not exists (select 1 from public.event_verdicts v where v.event_key = t.event_key)
     and not exists (select 1 from public.cancellation_reports r
                      where r.event_key = t.event_key and r.reporter_id = s.user_id::text)
  on conflict do nothing;
  get diagnostics n = row_count; queued := queued + n;

  -- 4. A new deadline, once it has stood for 10 minutes: long enough for its author to
  --    fix a typo and for a junk one to be reported or rejected first. Shown only as the
  --    app would show it to that student (module_deadlines_public's rules), never to its
  --    author, and only while it's still to come.
  insert into public.push_outbox (kind, ref, subscription_id, payload)
  select 'deadline', d.id::text, s.id,
         jsonb_build_object('type', 'deadline', 'id', d.id, 'moduleKey', d.module_key,
                            'title', d.title, 'dueAt', d.due_at, 'kind', d.kind,
                            'names', s.module_names)
    from public.module_deadlines d
    join public.push_subscriptions s
      on s.new_deadlines and s.module_keys @> array[d.module_key] and s.user_id::text <> d.submitter_id
    left join public.profiles author on author.id::text = d.submitter_id
   where d.submitted_at between now() - interval '2 days' and now() - interval '10 minutes'
     and d.due_at > now()
     and d.status <> 'rejected'
     and not coalesce(author.banned_until > now(), false)
     and not exists (select 1 from public.hidden_authors h
                      where h.user_id = s.user_id and h.hidden_id = d.submitter_id)
     and not exists (select 1 from public.deadline_reports r
                      where r.deadline_id = d.id and r.reporter_id = s.user_id
                        and r.resolved_at is null and r.reason not in ('wrong', 'details'))
     and (d.status = 'verified'
          or (select count(*) from public.deadline_reports r
               where r.deadline_id = d.id and r.resolved_at is null
                 and r.reason not in ('wrong', 'details')) < 3)
  on conflict do nothing;
  get diagnostics n = row_count; queued := queued + n;

  -- Sent rows are kept three weeks: long enough for "it's on after all" (step 2) to find
  -- the cancellation it corrects, for any class the app could have followed.
  delete from public.push_outbox where created_at < now() - interval '21 days';

  -- Anything left to send, new or retried: wake the Edge Function. The request goes when
  -- this transaction commits. Without the Vault secrets (docs/PUSH.md) the outbox fills and
  -- waits, rather than the whole run failing and taking the queued rows with it.
  -- Trimmed: a value pasted from Terminal can carry its line break into Vault.
  select btrim(decrypted_secret, E' \n\r\t') into fn_url from vault.decrypted_secrets where name = 'push_function_url';
  select btrim(decrypted_secret, E' \n\r\t') into fn_key from vault.decrypted_secrets where name = 'push_function_key';
  if fn_url is not null and fn_key is not null
     and exists (select 1 from public.push_outbox
                  where sent_at is null and attempts < 3
                    and (claimed_at is null or claimed_at < now() - interval '5 minutes')) then
    perform net.http_post(
      url := fn_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || fn_key),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000);
  end if;
  return queued;
end $$;

revoke all on function public.queue_pushes() from public, anon, authenticated;

-- Check:
--   select ref, created_at, sent_at from public.push_outbox
--    where kind = 'class' order by id desc limit 20;   -- verdict refs end "@<seconds>"
