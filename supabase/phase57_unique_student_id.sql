-- DCU Timetable — phase 57: a student ID belongs to one account, and is set only by set_student_id.
--
-- RUN ORDER: after phase 13. Safe to re-run. The unique index fails if two accounts already
-- share an ID; the check at the bottom lists them (none on 11 Nov 2026).
--
-- Why: `profiles.student_id` wasn't unique, and a student could set the first value by a
-- direct UPDATE as well as through the RPC. On a roster listed by ID only (no name), a
-- student could claim another student's ID and be shown that student's lab allocation.
--
-- A wrong ID that someone typed before its owner did is still possible — the owner is then
-- told it's in use and goes to an admin, who can clear it from the console. That is the
-- point: it turns a silent leak into a visible dispute.
--
-- guard_profile_update() and set_student_id() below are phase 13's, which the live project
-- was checked to match on 11 Nov 2026, with the student ID parts changed.

create unique index if not exists profiles_student_id_unique
  on public.profiles (student_id) where student_id is not null;

create or replace function public.guard_profile_update() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if public.is_admin() then
    if old.role = 'admin' and new.role <> 'admin'
       and (select count(*) from public.profiles where role = 'admin') <= 1 then
      raise exception 'refusing to remove the last admin';
    end if;
    return new;
  end if;

  if new.role is distinct from old.role
     or new.banned_until is distinct from old.banned_until
     or new.ban_reason   is distinct from old.ban_reason
     or new.pi           is distinct from old.pi
     or new.note         is distinct from old.note then
    raise exception 'only an admin may change role, ban state, PI or note';
  end if;

  if new.given_name is distinct from old.given_name
     or new.family_name is distinct from old.family_name then
    raise exception 'your name comes from your DCU address — ask an admin to change it';
  end if;

  if old.student_id is not null and new.student_id is distinct from old.student_id then
    raise exception 'your student ID is already set — ask an admin to change it';
  end if;

  -- The first value only through set_student_id(), which marks its own update. A client
  -- can't set this flag: PostgREST runs each request as its own transaction and exposes no
  -- way to call set_config.
  if new.student_id is distinct from old.student_id
     and current_setting('app.setting_student_id', true) is distinct from 'on' then
    raise exception 'set your student ID in the app';
  end if;
  return new;
end $$;

-- Normalises before writing, so " a1234 5678 " and "A12345678" are the same ID.
create or replace function public.set_student_id(p_student_id text)
  returns text language plpgsql security definer set search_path = '' as $$
declare
  normalised text := upper(regexp_replace(coalesce(p_student_id, ''), '\s', '', 'g'));
  current_id text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if normalised !~ '^[A-Z][0-9]{8}$' then
    raise exception 'a student ID is one letter and eight digits, like A00000000';
  end if;

  select student_id into current_id from public.profiles where id = auth.uid();
  if current_id is not null then
    if current_id = normalised then return normalised; end if;
    raise exception 'your student ID is already set — ask an admin to change it';
  end if;

  -- Said plainly rather than left to the index's 409, which the app would show as a
  -- generic failure. Two accounts racing for one ID meet the index instead, caught below.
  if exists (select 1 from public.profiles where student_id = normalised) then
    raise exception 'that student ID is already on another account — ask an admin if it is yours';
  end if;

  perform set_config('app.setting_student_id', 'on', true);
  begin
    update public.profiles set student_id = normalised where id = auth.uid();
  exception when unique_violation then
    perform set_config('app.setting_student_id', '', true);
    raise exception 'that student ID is already on another account — ask an admin if it is yours';
  end;
  perform set_config('app.setting_student_id', '', true);
  return normalised;
end $$;

revoke all    on function public.guard_profile_update() from public, anon, authenticated;
revoke all    on function public.set_student_id(text)   from public, anon;
grant execute on function public.set_student_id(text)   to authenticated;

-- Check (as postgres):
--   select student_id, count(*) from public.profiles
--    where student_id is not null group by student_id having count(*) > 1;   -- no rows
