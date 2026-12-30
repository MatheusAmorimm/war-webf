-- Fronteira Global — LGPD Encryption (pgcrypto + Vault), Strict RLS, Avatars & Name Moderation
-- Run after 001_accounts_history_achievements_friends.sql in Supabase SQL Editor.

create extension if not exists "pgcrypto";

-- =========================================================================
-- 1. Non-exposed private schema for encryption keys & crypto helpers
-- =========================================================================
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.encryption_keys (
  name text primary key,
  key_hex text not null,
  created_at timestamptz not null default now()
);
alter table private.encryption_keys enable row level security;
revoke all on table private.encryption_keys from public, anon, authenticated;

-- Seed a fallback CSPRNG 256-bit key if Supabase Vault does not contain 'fg_pii_encryption_key'.
insert into private.encryption_keys (name, key_hex)
values ('fg_pii_encryption_key', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

create or replace function private.get_encryption_key()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  -- Prefer Supabase Vault when available in the project.
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'vault' and table_name = 'decrypted_secrets'
  ) then
    execute $q$
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'fg_pii_encryption_key'
      limit 1
    $q$ into v_key;
  end if;

  if v_key is null or length(v_key) < 16 then
    select key_hex into v_key
    from private.encryption_keys
    where name = 'fg_pii_encryption_key'
    limit 1;
  end if;

  if v_key is null then
    raise exception 'Encryption key not initialized';
  end if;
  return v_key;
end;
$$;

revoke all on function private.get_encryption_key() from public, anon, authenticated;

create or replace function private.encrypt_text(p_plain text)
returns bytea
language sql
security definer
set search_path = ''
as $$
  select case
    when p_plain is null then null
    else extensions.pgp_sym_encrypt(p_plain, private.get_encryption_key(), 'cipher-algo=aes256')
  end;
$$;

revoke all on function private.encrypt_text(text) from public, anon, authenticated;

create or replace function private.decrypt_text(p_cipher bytea)
returns text
language sql
security definer
set search_path = ''
as $$
  select case
    when p_cipher is null then null
    else extensions.pgp_sym_decrypt(p_cipher, private.get_encryption_key())
  end;
$$;

revoke all on function private.decrypt_text(bytea) from public, anon, authenticated;

create or replace function private.blind_hash(p_value text)
returns text
language sql
security definer
set search_path = ''
as $$
  select case
    when p_value is null then null
    else encode(
      extensions.digest(lower(trim(p_value)) || ':' || private.get_encryption_key(), 'sha256'),
      'hex'
    )
  end;
$$;

revoke all on function private.blind_hash(text) from public, anon, authenticated;

-- =========================================================================
-- 2. Name & Profanity Moderation Helper (DB Defense-in-Depth)
-- =========================================================================
create or replace function public.is_clean_name(p_val text)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  v_norm text;
begin
  if p_val is null then
    return false;
  end if;
  v_norm := lower(p_val);
  v_norm := translate(v_norm, '0134578@$!áàâãéêíóôõúç', 'oieastbasiaaaaeeiooouc');
  v_norm := regexp_replace(v_norm, '[^a-z]', '', 'g');

  if v_norm ~ '(hitler|mussolini|epstein|goebbels|himmler|mengele|eichmann|heydrich|binladen|nazista|nazismo|neonazi|gestapo|suastica|swastika|holocaust|kuklux|thirdreich|terceiroreich|stalin|polpot|pinochet|pedofil|pedoph|estupr|rapist|zoofil|filhodaputa|motherfucker)' then
    return false;
  end if;
  return true;
end;
$$;

-- =========================================================================
-- 3. Upgrade public.profiles for LGPD Encryption, Blind Hashes & Avatars
-- =========================================================================
alter table public.profiles
  add column if not exists avatar_preset text not null default 'marshal'
    check (avatar_preset in ('marshal', 'admiral', 'aviator', 'strategist', 'empress', 'vanguard', 'sentinel', 'diplomat')),
  add column if not exists avatar_photo_enc bytea,
  add column if not exists display_name_enc bytea,
  add column if not exists username_hash text,
  add column if not exists friend_code_hash text,
  add column if not exists lgpd_consent_at timestamptz not null default now();

create index if not exists idx_profiles_username_hash on public.profiles (username_hash);
create index if not exists idx_profiles_friend_code_hash on public.profiles (friend_code_hash);

-- Allow both new FRT-XXXX and legacy WAR-XXXX friend codes during transition.
alter table public.profiles drop constraint if exists profiles_friend_code_check;
alter table public.profiles add constraint profiles_friend_code_check
  check (friend_code ~ '^(FRT|WAR)-[A-Z0-9]{4}$');

create or replace function public.generate_friend_code()
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
  i integer;
  exists_flag boolean;
begin
  loop
    code := 'FRT-';
    for i in 1..4 loop
      code := code || substr(alphabet, floor(random() * length(alphabet) + 1)::int, 1);
    end loop;
    select exists(select 1 from public.profiles where friend_code = code) into exists_flag;
    exit when not exists_flag;
  end loop;
  return code;
end;
$$;

create or replace function private.encrypt_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.username is distinct from old.username)
     and not public.is_clean_name(new.username) then
    raise exception 'Nome de usuário não permitido.';
  end if;
  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name)
     and not public.is_clean_name(new.display_name) then
    raise exception 'Nome de exibição não permitido.';
  end if;

  new.display_name_enc := private.encrypt_text(new.display_name);
  new.username_hash := private.blind_hash(new.username);
  new.friend_code_hash := private.blind_hash(new.friend_code);
  return new;
end;
$$;

revoke all on function private.encrypt_profile_fields() from public, anon, authenticated;

drop trigger if exists trg_encrypt_profile_fields on public.profiles;
create trigger trg_encrypt_profile_fields
  before insert or update on public.profiles
  for each row execute function private.encrypt_profile_fields();

-- Backfill hashes & encrypted display_name for existing rows (sanitizing any legacy non-compliant name).
update public.profiles
set
  display_name = case when public.is_clean_name(display_name) then display_name else 'Comandante' end,
  updated_at = now()
where username_hash is null or display_name_enc is null;

-- =========================================================================
-- 4. Encrypt Match Names at Rest (Pseudonymize plaintext if desired)
-- =========================================================================
alter table public.matches
  add column if not exists winner_name_enc bytea;

alter table public.match_participants
  add column if not exists seat_name_enc bytea;

create or replace function private.encrypt_match_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_clean_name(new.winner_name) then
    new.winner_name := 'Comandante';
  end if;
  new.winner_name_enc := private.encrypt_text(new.winner_name);
  return new;
end;
$$;

revoke all on function private.encrypt_match_fields() from public, anon, authenticated;

drop trigger if exists trg_encrypt_match_fields on public.matches;
create trigger trg_encrypt_match_fields
  before insert or update on public.matches
  for each row execute function private.encrypt_match_fields();

create or replace function private.encrypt_participant_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_clean_name(new.seat_name) then
    new.seat_name := 'Jogador';
  end if;
  new.seat_name_enc := private.encrypt_text(new.seat_name);
  return new;
end;
$$;

revoke all on function private.encrypt_participant_fields() from public, anon, authenticated;

drop trigger if exists trg_encrypt_participant_fields on public.match_participants;
create trigger trg_encrypt_participant_fields
  before insert or update on public.match_participants
  for each row execute function private.encrypt_participant_fields();

-- =========================================================================
-- 5. Tighten RLS Policies (Prevent Enumeration / BOLA under LGPD)
-- =========================================================================
drop policy if exists "profiles_select_authenticated" on public.profiles;
drop policy if exists "profiles_select_own_and_social" on public.profiles;
create policy "profiles_select_own_and_social"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.friendships f
      where (f.requester_id = (select auth.uid()) and f.addressee_id = profiles.id)
         or (f.addressee_id = (select auth.uid()) and f.requester_id = profiles.id)
    )
    or exists (
      select 1 from public.room_invites ri
      where ri.to_profile_id = (select auth.uid()) and ri.from_profile_id = profiles.id
    )
  );

drop policy if exists "achievements_select_authenticated" on public.player_achievements;
drop policy if exists "achievements_select_own_and_friends" on public.player_achievements;
create policy "achievements_select_own_and_friends"
  on public.player_achievements for select to authenticated
  using (
    profile_id = (select auth.uid())
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and (
          (f.requester_id = (select auth.uid()) and f.addressee_id = player_achievements.profile_id)
          or (f.addressee_id = (select auth.uid()) and f.requester_id = player_achievements.profile_id)
        )
    )
  );

-- =========================================================================
-- 6. Authorized User RPCs (Decrypt Own Data, Blind-Hash Lookup, LGPD Art. 18)
-- =========================================================================
create or replace function public.get_my_decrypted_profile()
returns table (
  id uuid,
  username text,
  display_name text,
  friend_code text,
  favorite_empire text,
  avatar_preset text,
  avatar_photo text,
  lgpd_consent_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select
    p.id,
    p.username,
    coalesce(private.decrypt_text(p.display_name_enc), p.display_name),
    p.friend_code,
    p.favorite_empire,
    p.avatar_preset,
    private.decrypt_text(p.avatar_photo_enc),
    p.lgpd_consent_at
  from public.profiles p
  where p.id = (select auth.uid());
$$;

create or replace function public.update_my_profile_secure(
  p_display_name text,
  p_favorite_empire text,
  p_avatar_preset text default 'marshal',
  p_avatar_photo text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := left(trim(coalesce(p_display_name, '')), 16);
begin
  if v_uid is null then
    raise exception 'Não autenticado.';
  end if;
  if char_length(v_name) < 1 or not public.is_clean_name(v_name) then
    raise exception 'Nome de exibição inválido ou não permitido.';
  end if;
  if p_favorite_empire not in ('orange', 'blue', 'brown', 'purple', 'green', 'red', 'white', 'yellow') then
    raise exception 'Império inválido.';
  end if;
  if p_avatar_preset not in ('marshal', 'admiral', 'aviator', 'strategist', 'empress', 'vanguard', 'sentinel', 'diplomat') then
    raise exception 'Avatar inválido.';
  end if;
  if p_avatar_photo is not null and (
    char_length(p_avatar_photo) > 45000
    or p_avatar_photo !~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$'
  ) then
    raise exception 'Foto de perfil inválida.';
  end if;

  update public.profiles
  set
    display_name = v_name,
    display_name_enc = private.encrypt_text(v_name),
    favorite_empire = p_favorite_empire,
    avatar_preset = p_avatar_preset,
    avatar_photo_enc = case when p_avatar_photo is null then null else private.encrypt_text(p_avatar_photo) end,
    updated_at = now()
  where id = v_uid;

  return found;
end;
$$;

create or replace function public.lookup_player_for_friend_request(p_query text)
returns table (
  id uuid,
  username text,
  display_name text,
  friend_code text,
  favorite_empire text,
  avatar_preset text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clean text := lower(trim(regexp_replace(coalesce(p_query, ''), '^@+', '')));
  v_hash text;
begin
  if v_uid is null or char_length(v_clean) < 3 then
    return;
  end if;
  v_hash := private.blind_hash(v_clean);

  return query
  select
    p.id,
    p.username,
    coalesce(private.decrypt_text(p.display_name_enc), p.display_name),
    p.friend_code,
    p.favorite_empire,
    p.avatar_preset
  from public.profiles p
  where p.friend_code_hash = v_hash
     or p.username_hash = v_hash
  limit 1;
end;
$$;

create or replace function public.export_my_lgpd_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Não autenticado.';
  end if;

  select jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select jsonb_build_object(
        'id', p.id,
        'username', p.username,
        'display_name', coalesce(private.decrypt_text(p.display_name_enc), p.display_name),
        'friend_code', p.friend_code,
        'favorite_empire', p.favorite_empire,
        'avatar_preset', p.avatar_preset,
        'has_custom_photo', (p.avatar_photo_enc is not null),
        'lgpd_consent_at', p.lgpd_consent_at,
        'created_at', p.created_at
      )
      from public.profiles p where p.id = v_uid
    ),
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'mode', m.mode,
        'victory_mode', m.victory_mode,
        'winner_name', coalesce(private.decrypt_text(m.winner_name_enc), m.winner_name),
        'rounds', m.rounds,
        'duration_sec', m.duration_sec,
        'ended_at', m.ended_at
      ))
      from public.matches m
      where m.created_by = v_uid or m.winner_profile_id = v_uid
    ), '[]'::jsonb),
    'achievements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'achievement_id', a.achievement_id,
        'unlocked_at', a.unlocked_at
      ))
      from public.player_achievements a where a.profile_id = v_uid
    ), '[]'::jsonb),
    'friendships_count', (
      select count(*) from public.friendships f
      where f.requester_id = v_uid or f.addressee_id = v_uid
    )
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.delete_my_account_data()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Não autenticado.';
  end if;
  delete from public.profiles where id = v_uid;
  return found;
end;
$$;

revoke execute on function public.get_my_decrypted_profile() from public, anon;
revoke execute on function public.update_my_profile_secure(text, text, text, text) from public, anon;
revoke execute on function public.lookup_player_for_friend_request(text) from public, anon;
revoke execute on function public.export_my_lgpd_data() from public, anon;
revoke execute on function public.delete_my_account_data() from public, anon;

grant execute on function public.get_my_decrypted_profile() to authenticated;
grant execute on function public.update_my_profile_secure(text, text, text, text) to authenticated;
grant execute on function public.lookup_player_for_friend_request(text) to authenticated;
grant execute on function public.export_my_lgpd_data() to authenticated;
grant execute on function public.delete_my_account_data() to authenticated;

