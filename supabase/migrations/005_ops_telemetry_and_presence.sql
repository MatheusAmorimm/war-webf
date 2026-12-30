-- Fronteira Global — Owner-only Ops Management Dashboard & Live Presence Telemetry
-- Run after 001, 002, 003, and 004 in Supabase SQL Editor (DEV and PROD).
--
-- Security & LGPD guarantees:
-- 1. Zero PII (no emails, no display names, no usernames) exposed by telemetry RPCs.
-- 2. Direct SELECT/INSERT/UPDATE/DELETE on public.live_presence and private.ops_operators
--    are revoked from public, anon, and authenticated roles.
-- 3. get_ops_dashboard_metrics() strictly verifies membership in private.ops_operators
--    and raises SQLSTATE 42501 ('Acesso negado.') for everyone else.
-- 4. Cost-free ($0): lightweight single-row heartbeat upsert + opportunistic 5-minute TTL cleanup.

-- =========================================================================
-- 1. Non-exposed Operators Allowlist (inside `private` schema)
-- =========================================================================
create table if not exists private.ops_operators (
  profile_id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'analyst')),
  created_at timestamptz not null default now()
);

alter table private.ops_operators enable row level security;
revoke all on table private.ops_operators from public, anon, authenticated;

-- =========================================================================
-- 2. Live Presence Table (ephemeral heartbeats, zero PII exposed)
-- =========================================================================
create table if not exists public.live_presence (
  client_id text primary key check (client_id ~ '^[a-f0-9-]{36}$'),
  profile_id uuid references public.profiles (id) on delete set null,
  is_authenticated boolean not null default false,
  status text not null check (status in ('auth', 'hub', 'lobby', 'playing')),
  room_key text check (room_key is null or char_length(room_key) between 1 and 48),
  match_mode text check (match_mode is null or match_mode in ('online', 'local')),
  last_seen_at timestamptz not null default now()
);

create index if not exists idx_live_presence_last_seen
  on public.live_presence (last_seen_at desc);
create index if not exists idx_live_presence_status_seen
  on public.live_presence (status, last_seen_at desc);

alter table public.live_presence enable row level security;
revoke all on table public.live_presence from public, anon, authenticated;

-- =========================================================================
-- 3. Presence Heartbeat & Leave RPCs (write-only for clients)
-- =========================================================================
create or replace function public.heartbeat_presence(
  p_client_id text,
  p_status text,
  p_room_key text default null,
  p_match_mode text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room_key text;
  v_mode text;
begin
  if p_client_id is null or p_client_id !~ '^[a-f0-9-]{36}$' then
    return;
  end if;
  if p_status is null or p_status not in ('auth', 'hub', 'lobby', 'playing') then
    return;
  end if;

  if p_match_mode is not null and p_match_mode in ('online', 'local') then
    v_mode := p_match_mode;
  else
    v_mode := null;
  end if;

  if p_room_key is not null and char_length(trim(p_room_key)) > 0 then
    v_room_key := left(trim(p_room_key), 48);
  else
    v_room_key := null;
  end if;

  insert into public.live_presence (
    client_id,
    profile_id,
    is_authenticated,
    status,
    room_key,
    match_mode,
    last_seen_at
  )
  values (
    p_client_id,
    v_uid,
    (v_uid is not null),
    p_status,
    v_room_key,
    v_mode,
    now()
  )
  on conflict (client_id) do update
  set
    profile_id = excluded.profile_id,
    is_authenticated = excluded.is_authenticated,
    status = excluded.status,
    room_key = excluded.room_key,
    match_mode = excluded.match_mode,
    last_seen_at = now();

  -- Opportunistic TTL cleanup keeps the table tiny ($0 Free Tier).
  delete from public.live_presence
  where last_seen_at < now() - interval '5 minutes';
end;
$$;

create or replace function public.leave_presence(p_client_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_client_id is null or p_client_id !~ '^[a-f0-9-]{36}$' then
    return;
  end if;
  delete from public.live_presence where client_id = p_client_id;
end;
$$;

revoke execute on function public.heartbeat_presence(text, text, text, text) from public;
revoke execute on function public.leave_presence(text) from public;
grant execute on function public.heartbeat_presence(text, text, text, text) to anon, authenticated;
grant execute on function public.leave_presence(text) to anon, authenticated;

-- =========================================================================
-- 4. Operator Check & Aggregated Telemetry RPC (Owner-only, zero PII)
-- =========================================================================
create or replace function public.is_ops_operator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.ops_operators o
    where o.profile_id = (select auth.uid())
  );
$$;

revoke execute on function public.is_ops_operator() from public, anon;
grant execute on function public.is_ops_operator() to authenticated;

create or replace function public.get_ops_dashboard_metrics()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_live_cutoff timestamptz := now() - interval '90 seconds';
  v_result jsonb;
begin
  if v_uid is null or not exists (
    select 1 from private.ops_operators where profile_id = v_uid
  ) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;

  -- Clean expired presence rows before computing live stats.
  delete from public.live_presence
  where last_seen_at < now() - interval '5 minutes';

  select jsonb_build_object(
    'generated_at', now(),
    'live', (
      select jsonb_build_object(
        'players_online', count(*),
        'authenticated_online', count(*) filter (where lp.is_authenticated),
        'guests_online', count(*) filter (where not lp.is_authenticated),
        'playing_players', count(*) filter (where lp.status = 'playing'),
        'lobby_players', count(*) filter (where lp.status = 'lobby'),
        'active_matches_total', count(distinct lp.room_key) filter (where lp.status = 'playing' and lp.room_key is not null),
        'active_matches_online', count(distinct lp.room_key) filter (where lp.status = 'playing' and lp.match_mode = 'online' and lp.room_key is not null),
        'active_matches_local', count(distinct lp.room_key) filter (where lp.status = 'playing' and lp.match_mode = 'local' and lp.room_key is not null),
        'waiting_lobbies', count(distinct lp.room_key) filter (where lp.status = 'lobby' and lp.room_key is not null)
      )
      from public.live_presence lp
      where lp.last_seen_at >= v_live_cutoff
    ),
    'users', jsonb_build_object(
      'total_registered', (select count(*) from public.profiles),
      'confirmed_emails', (select count(*) from auth.users where email_confirmed_at is not null),
      'new_24h', (select count(*) from public.profiles where created_at >= now() - interval '24 hours'),
      'new_7d', (select count(*) from public.profiles where created_at >= now() - interval '7 days'),
      'new_30d', (select count(*) from public.profiles where created_at >= now() - interval '30 days'),
      'active_7d', (
        select count(distinct actor_id) from (
          select mp.profile_id as actor_id
          from public.match_participants mp
          join public.matches m on m.id = mp.match_id
          where mp.profile_id is not null
            and m.ended_at >= now() - interval '7 days'
          union
          select m.created_by as actor_id
          from public.matches m
          where m.created_by is not null
            and m.ended_at >= now() - interval '7 days'
        ) active_union
      )
    ),
    'matches', (
      select jsonb_build_object(
        'total_finished', count(*),
        'finished_24h', count(*) filter (where m.ended_at >= now() - interval '24 hours'),
        'finished_7d', count(*) filter (where m.ended_at >= now() - interval '7 days'),
        'online_count', count(*) filter (where m.mode = 'online'),
        'local_count', count(*) filter (where m.mode = 'local'),
        'objective_wins', count(*) filter (where m.victory_mode = 'objective'),
        'domination_wins', count(*) filter (where m.victory_mode = 'domination'),
        'avg_rounds', coalesce(round(avg(m.rounds)::numeric, 1), 0),
        'avg_duration_sec', coalesce(round(avg(m.duration_sec)::numeric, 0), 0),
        'total_battles', coalesce((select sum(mp.battles) from public.match_participants mp), 0),
        'total_conquests', coalesce((select sum(mp.conquests) from public.match_participants mp), 0),
        'total_eliminations', coalesce((select sum(mp.eliminations) from public.match_participants mp), 0)
      )
      from public.matches m
    ),
    'social', jsonb_build_object(
      'accepted_friendships', (select count(*) from public.friendships where status = 'accepted'),
      'pending_friendships', (select count(*) from public.friendships where status = 'pending'),
      'pending_invites', (select count(*) from public.room_invites),
      'total_achievements_unlocked', (select count(*) from public.player_achievements)
    ),
    'daily_activity', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'day', to_char(d.day, 'YYYY-MM-DD'),
          'matches', coalesce(mc.cnt, 0),
          'signups', coalesce(sc.cnt, 0)
        )
        order by d.day asc
      )
      from generate_series(
        date_trunc('day', now() at time zone 'UTC') - interval '13 days',
        date_trunc('day', now() at time zone 'UTC'),
        interval '1 day'
      ) as d(day)
      left join (
        select date_trunc('day', ended_at at time zone 'UTC') as day, count(*) as cnt
        from public.matches
        where ended_at >= date_trunc('day', now() at time zone 'UTC') - interval '13 days'
        group by 1
      ) mc on mc.day = d.day
      left join (
        select date_trunc('day', created_at at time zone 'UTC') as day, count(*) as cnt
        from public.profiles
        where created_at >= date_trunc('day', now() at time zone 'UTC') - interval '13 days'
        group by 1
      ) sc on sc.day = d.day
    ), '[]'::jsonb),
    'empire_distribution', coalesce((
      select jsonb_agg(
        jsonb_build_object('color', t.empire_color, 'count', t.cnt)
        order by t.cnt desc
      )
      from (
        select mp.empire_color, count(*) as cnt
        from public.match_participants mp
        group by mp.empire_color
      ) t
    ), '[]'::jsonb),
    'recent_matches', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'mode', r.mode,
          'victory_mode', r.victory_mode,
          'winner_color', r.winner_color,
          'rounds', r.rounds,
          'duration_sec', r.duration_sec,
          'player_count', r.player_count,
          'bot_count', r.bot_count,
          'ended_at', r.ended_at
        )
        order by r.ended_at desc
      )
      from (
        select
          m.id,
          m.mode,
          m.victory_mode,
          m.winner_color,
          m.rounds,
          m.duration_sec,
          coalesce((select count(*) from public.match_participants mp where mp.match_id = m.id), 0) as player_count,
          coalesce((select count(*) from public.match_participants mp where mp.match_id = m.id and mp.is_bot), 0) as bot_count,
          m.ended_at
        from public.matches m
        order by m.ended_at desc
        limit 10
      ) r
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke execute on function public.get_ops_dashboard_metrics() from public, anon;
grant execute on function public.get_ops_dashboard_metrics() to authenticated;

-- =========================================================================
-- 5. Authorize YOUR account as Owner (replace email and run once!)
-- =========================================================================
-- insert into private.ops_operators (profile_id, role)
-- select id, 'owner'
-- from auth.users
-- where email = 'SEU_EMAIL@EXEMPLO.COM'
-- on conflict (profile_id) do nothing;

