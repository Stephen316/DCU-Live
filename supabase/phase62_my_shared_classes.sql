-- Restore removal controls after sign-in without exposing anyone else's identity.
create or replace function public.my_shared_class_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select change_id from private.shared_class_authors where author_id = auth.uid();
$$;
revoke all on function public.my_shared_class_ids() from public, anon;
grant execute on function public.my_shared_class_ids() to authenticated;
