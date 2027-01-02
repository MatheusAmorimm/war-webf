-- Fronteira Global — Cascade manual deletes on public.profiles to auth.users
-- Prevents orphan rows in auth.users when an operator removes an account from Table Editor.

create or replace function private.delete_auth_user_on_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.users where id = old.id;
  return old;
end;
$$;

revoke all on function private.delete_auth_user_on_profile_delete() from public, anon, authenticated;

drop trigger if exists trg_delete_auth_user_on_profile_delete on public.profiles;
create trigger trg_delete_auth_user_on_profile_delete
  after delete on public.profiles
  for each row execute function private.delete_auth_user_on_profile_delete();

-- One-time cleanup of orphan auth.users rows that have no matching public.profiles row.
delete from auth.users u
where not exists (
  select 1 from public.profiles p where p.id = u.id
)
  and u.created_at < now() - interval '1 minute';

