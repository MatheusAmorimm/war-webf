-- Fronteira Global — Fix Circular RLS Recursion on matches / match_participants + History RPC
-- Run after 001_accounts_history_achievements_friends.sql and 002_lgpd_pgcrypto_avatars_moderation.sql
-- in Supabase SQL Editor (DEV and PROD).

-- =========================================================================
-- 1. Supporting composite index for fast per-match participant lookups
-- =========================================================================
create index if not exists idx_match_participants_match_profile
  on public.match_participants (match_id, profile_id);

-- =========================================================================
-- 2. Non-recursive SECURITY DEFINER RLS helpers inside unexposed `private` schema
--    (Strictly scoped to `(select auth.uid())` — prevents cross-user IDOR / BOLA.)
-- =========================================================================
grant usage on schema private to authenticated;

create or replace function private.is_match_participant(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.match_participants mp
    where mp.match_id = p_match_id
      and mp.profile_id = (select auth.uid())
  );
$$;

create or replace function private.is_match_creator(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.matches m
    where m.id = p_match_id
      and m.created_by = (select auth.uid())
  );
$$;

revoke execute on function private.is_match_participant(uuid) from public, anon;
revoke execute on function private.is_match_creator(uuid) from public, anon;
grant execute on function private.is_match_participant(uuid) to authenticated;
grant execute on function private.is_match_creator(uuid) to authenticated;

-- =========================================================================
-- 3. Replace mutually recursive RLS policies (fixes Postgres 42P17 error)
-- =========================================================================
drop policy if exists "matches_select_own" on public.matches;
create policy "matches_select_own"
  on public.matches for select to authenticated
  using (
    created_by = (select auth.uid())
    or winner_profile_id = (select auth.uid())
    or private.is_match_participant(id)
  );

drop policy if exists "match_participants_select_own" on public.match_participants;
create policy "match_participants_select_own"
  on public.match_participants for select to authenticated
  using (
    profile_id = (select auth.uid())
    or private.is_match_creator(match_id)
  );

drop policy if exists "match_participants_insert_creator" on public.match_participants;
create policy "match_participants_insert_creator"
  on public.match_participants for insert to authenticated
  with check (private.is_match_creator(match_id));

-- =========================================================================
-- 4. Authorized RPC returning decrypted match history + caller stats
-- =========================================================================
create or replace function public.get_my_match_history(p_limit integer default 50)
returns table (
  id uuid,
  room_code text,
  mode text,
  victory_mode text,
  winner_name text,
  winner_color text,
  self_won boolean,
  self_empire_color text,
  rounds integer,
  duration_sec integer,
  battles integer,
  conquests integer,
  eliminations integer,
  cards_traded integer,
  armies_lost_attacking integer,
  armies_inflicted integer,
  ended_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select (select auth.uid()) as uid
  )
  select
    m.id,
    m.room_code,
    m.mode,
    m.victory_mode,
    coalesce(private.decrypt_text(m.winner_name_enc), m.winner_name) as winner_name,
    m.winner_color,
    (coalesce(mp.is_winner, false) or m.winner_profile_id = me.uid) as self_won,
    coalesce(mp.empire_color, m.winner_color) as self_empire_color,
    m.rounds,
    m.duration_sec,
    coalesce(mp.battles, 0) as battles,
    coalesce(mp.conquests, 0) as conquests,
    coalesce(mp.eliminations, 0) as eliminations,
    coalesce(mp.cards_traded, 0) as cards_traded,
    coalesce(mp.armies_lost_attacking, 0) as armies_lost_attacking,
    coalesce(mp.armies_inflicted, 0) as armies_inflicted,
    m.ended_at
  from public.matches m
  cross join me
  left join lateral (
    select
      p.empire_color,
      p.is_winner,
      p.battles,
      p.conquests,
      p.eliminations,
      p.cards_traded,
      p.armies_lost_attacking,
      p.armies_inflicted
    from public.match_participants p
    where p.match_id = m.id
      and p.profile_id = me.uid
    limit 1
  ) mp on true
  where me.uid is not null
    and (
      m.created_by = me.uid
      or m.winner_profile_id = me.uid
      or exists (
        select 1
        from public.match_participants mp2
        where mp2.match_id = m.id
          and mp2.profile_id = me.uid
      )
    )
  order by m.ended_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

revoke execute on function public.get_my_match_history(integer) from public, anon;
grant execute on function public.get_my_match_history(integer) to authenticated;

