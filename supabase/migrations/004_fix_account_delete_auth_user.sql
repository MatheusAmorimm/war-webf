-- Fronteira Global — Complete LGPD Account Erasure (delete auth.users alongside public.profiles)
-- Run after 001, 002, and 003 in Supabase SQL Editor (DEV and PROD).
--
-- Why this is needed:
-- Previously, delete_my_account_data() only deleted from public.profiles when the /api/account-delete
-- serverless fallback wasn't used (e.g., local dev or missing SUPABASE_SERVICE_ROLE_KEY).
-- That left an orphaned row in auth.users, causing Supabase Auth signUp() to silently return
-- HTTP 200 with identities = [] and send NO confirmation email on re-registration.

create or replace function public.delete_my_account_data()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile_deleted integer := 0;
  v_auth_deleted integer := 0;
begin
  if v_uid is null then
    raise exception 'Não autenticado.';
  end if;

  delete from public.profiles where id = v_uid;
  get diagnostics v_profile_deleted = row_count;

  delete from auth.users where id = v_uid;
  get diagnostics v_auth_deleted = row_count;

  return (v_profile_deleted > 0 or v_auth_deleted > 0);
end;
$$;

revoke execute on function public.delete_my_account_data() from public, anon;
grant execute on function public.delete_my_account_data() to authenticated;

