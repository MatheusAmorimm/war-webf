-- WAR Tático — Contas, Histórico de Partidas, Conquistas e Amigos
-- Migration inicial segura com RLS otimizado ((select auth.uid())) e search_path fixo.

create extension if not exists "pgcrypto";

-- =========================================================================
-- 1. Perfis de Jogador (1:1 com auth.users)
-- =========================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,16}$'),
  display_name text not null check (char_length(display_name) between 1 and 16),
  friend_code text not null unique check (friend_code ~ '^WAR-[A-Z0-9]{4}$'),
  favorite_empire text not null default 'blue' check (favorite_empire in ('orange', 'blue', 'brown', 'purple', 'green', 'red', 'white', 'yellow')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_username on public.profiles (username);
create index if not exists idx_profiles_friend_code on public.profiles (friend_code);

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
    code := 'WAR-';
    for i in 1..4 loop
      code := code || substr(alphabet, floor(random() * length(alphabet) + 1)::int, 1);
    end loop;
    select exists(select 1 from public.profiles where friend_code = code) into exists_flag;
    exit when not exists_flag;
  end loop;
  return code;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw_user text;
  safe_user text;
  safe_display text;
begin
  raw_user := lower(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1), 'cmd'));
  safe_user := left(regexp_replace(raw_user, '[^a-z0-9_]', '', 'g'), 12);
  if char_length(safe_user) < 3 then
    safe_user := 'cmd' || substr(replace(new.id::text, '-', ''), 1, 5);
  end if;
  if exists(select 1 from public.profiles where username = safe_user) then
    safe_user := left(safe_user, 11) || '_' || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;

  safe_display := left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', safe_user)), 16);
  if char_length(safe_display) < 1 then
    safe_display := 'Comandante';
  end if;

  insert into public.profiles (id, username, display_name, friend_code)
  values (new.id, safe_user, safe_display, public.generate_friend_code())
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =========================================================================
-- 2. Partidas e Participantes (Histórico)
-- =========================================================================
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  room_code text,
  mode text not null check (mode in ('online', 'local')),
  victory_mode text not null check (victory_mode in ('objective', 'domination')),
  winner_name text not null check (char_length(winner_name) between 1 and 16),
  winner_color text not null check (winner_color in ('orange', 'blue', 'brown', 'purple', 'green', 'red', 'white', 'yellow')),
  winner_profile_id uuid references public.profiles (id) on delete set null,
  rounds integer not null check (rounds >= 1),
  duration_sec integer not null check (duration_sec >= 0),
  created_by uuid references public.profiles (id) on delete set null,
  ended_at timestamptz not null default now()
);

create index if not exists idx_matches_ended_at on public.matches (ended_at desc);
create index if not exists idx_matches_created_by on public.matches (created_by);
create index if not exists idx_matches_winner_profile_id on public.matches (winner_profile_id);

create table if not exists public.match_participants (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  seat_name text not null check (char_length(seat_name) between 1 and 16),
  empire_color text not null check (empire_color in ('orange', 'blue', 'brown', 'purple', 'green', 'red', 'white', 'yellow')),
  is_bot boolean not null default false,
  is_winner boolean not null default false,
  battles integer not null default 0 check (battles >= 0),
  conquests integer not null default 0 check (conquests >= 0),
  eliminations integer not null default 0 check (eliminations >= 0),
  cards_traded integer not null default 0 check (cards_traded >= 0),
  armies_lost_attacking integer not null default 0 check (armies_lost_attacking >= 0),
  armies_inflicted integer not null default 0 check (armies_inflicted >= 0)
);

create index if not exists idx_match_participants_match_id on public.match_participants (match_id);
create index if not exists idx_match_participants_profile_id on public.match_participants (profile_id);

-- =========================================================================
-- 3. Conquistas Desbloqueadas
-- =========================================================================
create table if not exists public.player_achievements (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  achievement_id text not null check (char_length(achievement_id) between 1 and 48),
  match_id uuid references public.matches (id) on delete set null,
  unlocked_at timestamptz not null default now(),
  unique (profile_id, achievement_id)
);

create index if not exists idx_player_achievements_profile_id on public.player_achievements (profile_id);
create index if not exists idx_player_achievements_match_id on public.player_achievements (match_id);

-- =========================================================================
-- 4. Amizades
-- =========================================================================
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (requester_id <> addressee_id),
  unique (requester_id, addressee_id)
);

create index if not exists idx_friendships_requester on public.friendships (requester_id);
create index if not exists idx_friendships_addressee on public.friendships (addressee_id);

-- =========================================================================
-- 5. Convites de Sala entre Amigos
-- =========================================================================
create table if not exists public.room_invites (
  id uuid primary key default gen_random_uuid(),
  from_profile_id uuid not null references public.profiles (id) on delete cascade,
  to_profile_id uuid not null references public.profiles (id) on delete cascade,
  room_code text not null check (room_code ~ '^[A-Z0-9]{4,12}$'),
  created_at timestamptz not null default now(),
  check (from_profile_id <> to_profile_id)
);

create index if not exists idx_room_invites_to_profile on public.room_invites (to_profile_id, created_at desc);
create index if not exists idx_room_invites_from_profile on public.room_invites (from_profile_id);

-- =========================================================================
-- 6. Grants explícitos (Data API) + Row Level Security (RLS)
-- =========================================================================
grant select, update on public.profiles to authenticated;
grant select, insert on public.matches to authenticated;
grant select, insert on public.match_participants to authenticated;
grant select, insert on public.player_achievements to authenticated;
grant select, insert, update, delete on public.friendships to authenticated;
grant select, insert, delete on public.room_invites to authenticated;

alter table public.profiles enable row level security;
alter table public.matches enable row level security;
alter table public.match_participants enable row level security;
alter table public.player_achievements enable row level security;
alter table public.friendships enable row level security;
alter table public.room_invites enable row level security;

-- Profiles: authenticated users can search players and edit only their own profile.
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles for select to authenticated using (true);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Matches & Participants: visible to creator or participant; insertable by authenticated creator.
drop policy if exists "matches_select_own" on public.matches;
create policy "matches_select_own"
  on public.matches for select to authenticated
  using (
    created_by = (select auth.uid())
    or winner_profile_id = (select auth.uid())
    or exists (
      select 1 from public.match_participants mp
      where mp.match_id = matches.id and mp.profile_id = (select auth.uid())
    )
  );

drop policy if exists "matches_insert_authenticated" on public.matches;
create policy "matches_insert_authenticated"
  on public.matches for insert to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists "match_participants_select_own" on public.match_participants;
create policy "match_participants_select_own"
  on public.match_participants for select to authenticated
  using (
    profile_id = (select auth.uid())
    or exists (
      select 1 from public.matches m
      where m.id = match_participants.match_id and m.created_by = (select auth.uid())
    )
  );

drop policy if exists "match_participants_insert_creator" on public.match_participants;
create policy "match_participants_insert_creator"
  on public.match_participants for insert to authenticated
  with check (
    exists (
      select 1 from public.matches m
      where m.id = match_participants.match_id and m.created_by = (select auth.uid())
    )
  );

-- Achievements: users can read achievements and unlock only their own.
drop policy if exists "achievements_select_authenticated" on public.player_achievements;
create policy "achievements_select_authenticated"
  on public.player_achievements for select to authenticated using (true);

drop policy if exists "achievements_insert_own" on public.player_achievements;
create policy "achievements_insert_own"
  on public.player_achievements for insert to authenticated
  with check (profile_id = (select auth.uid()));

-- Friendships: visible/manageable only by the two participants.
drop policy if exists "friendships_select_involved" on public.friendships;
create policy "friendships_select_involved"
  on public.friendships for select to authenticated
  using (requester_id = (select auth.uid()) or addressee_id = (select auth.uid()));

drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester"
  on public.friendships for insert to authenticated
  with check (requester_id = (select auth.uid()) and status = 'pending');

drop policy if exists "friendships_update_addressee" on public.friendships;
create policy "friendships_update_addressee"
  on public.friendships for update to authenticated
  using (addressee_id = (select auth.uid()))
  with check (addressee_id = (select auth.uid()) and status in ('accepted', 'declined'));

drop policy if exists "friendships_delete_involved" on public.friendships;
create policy "friendships_delete_involved"
  on public.friendships for delete to authenticated
  using (requester_id = (select auth.uid()) or addressee_id = (select auth.uid()));

-- Room Invites: sender inserts, recipient views & dismisses.
drop policy if exists "room_invites_select_involved" on public.room_invites;
create policy "room_invites_select_involved"
  on public.room_invites for select to authenticated
  using (from_profile_id = (select auth.uid()) or to_profile_id = (select auth.uid()));

drop policy if exists "room_invites_insert_sender" on public.room_invites;
create policy "room_invites_insert_sender"
  on public.room_invites for insert to authenticated
  with check (from_profile_id = (select auth.uid()));

drop policy if exists "room_invites_delete_involved" on public.room_invites;
create policy "room_invites_delete_involved"
  on public.room_invites for delete to authenticated
  using (from_profile_id = (select auth.uid()) or to_profile_id = (select auth.uid()));
