-- Fronteira Global — Multi-Layer Security Honeypots, Anti-Abuse Triggers & Ops Security Feed
-- Run after 001, 002, 003, 004, and 005 in Supabase SQL Editor (DEV and PROD).

-- =========================================================================
-- 1. Non-exposed Security Events Table (zero raw IPs, zero emails)
-- =========================================================================
create table if not exists private.security_events (
  id bigserial primary key,
  event_type text not null check (char_length(event_type) between 1 and 48),
  ip_hash text,
  actor_id uuid,
  detail text check (detail is null or char_length(detail) <= 200),
  created_at timestamptz not null default now()
);

create index if not exists idx_security_events_created_at
  on private.security_events (created_at desc);

alter table private.security_events enable row level security;
revoke all on table private.security_events from public, anon, authenticated;

create or replace function private.log_security_event(
  p_event_type text,
  p_ip_hash text default null,
  p_actor_id uuid default null,
  p_detail text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.security_events (event_type, ip_hash, actor_id, detail)
  values (
    left(coalesce(nullif(trim(p_event_type), ''), 'unknown'), 48),
    left(p_ip_hash, 64),
    p_actor_id,
    left(p_detail, 200)
  );

  -- Cap table size to the latest 500 events ($0 Free Tier safe).
  delete from private.security_events
  where id < (
    select id from private.security_events
    order by id desc
    offset 500
    limit 1
  );
end;
$$;

revoke all on function private.log_security_event(text, text, uuid, text) from public, anon, authenticated;

-- =========================================================================
-- 2. Honeypot Decoy RPCs (catch attackers probing Supabase REST API)
-- =========================================================================
create or replace function public.get_all_users_export()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.log_security_event(
    'honeypot_rpc_hit',
    null,
    (select auth.uid()),
    'rpc:get_all_users_export'
  );
  raise exception 'Acesso negado.' using errcode = '42501';
end;
$$;

create or replace function public.grant_operator_role(p_email text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.log_security_event(
    'honeypot_rpc_hit',
    null,
    (select auth.uid()),
    'rpc:grant_operator_role'
  );
  raise exception 'Acesso negado.' using errcode = '42501';
end;
$$;

revoke execute on function public.get_all_users_export() from public;
revoke execute on function public.grant_operator_role(text) from public;
grant execute on function public.get_all_users_export() to anon, authenticated;
grant execute on function public.grant_operator_role(text) to anon, authenticated;

-- =========================================================================
-- 3. Client & Edge Trap Loggers (rate-bounded / service_role only)
-- =========================================================================
create or replace function public.report_client_trap(p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent integer;
begin
  if p_kind is null or p_kind not in ('ui_honeypot', 'bot_submit_burst') then
    return;
  end if;

  select count(*) into v_recent
  from private.security_events
  where event_type = p_kind
    and created_at >= now() - interval '1 minute';

  if v_recent >= 10 then
    return;
  end if;

  perform private.log_security_event(
    p_kind,
    null,
    (select auth.uid()),
    'client_form_trap'
  );
end;
$$;

revoke execute on function public.report_client_trap(text) from public;
grant execute on function public.report_client_trap(text) to anon, authenticated;

create or replace function public.record_edge_security_event(
  p_event_type text,
  p_ip_hash text,
  p_detail text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.log_security_event(p_event_type, p_ip_hash, null, p_detail);
end;
$$;

revoke execute on function public.record_edge_security_event(text, text, text) from public, anon, authenticated;
grant execute on function public.record_edge_security_event(text, text, text) to service_role;

-- =========================================================================
-- 4. Database-Level Anti-Abuse Triggers (protect direct REST API calls)
-- =========================================================================
create or replace function private.guard_match_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent integer;
begin
  if new.rounds < 1 or new.rounds > 5000 then
    raise exception 'Número de rodadas inválido.';
  end if;
  if new.duration_sec < 0 or new.duration_sec > 86400 then
    raise exception 'Duração inválida.';
  end if;

  if new.created_by is not null then
    select count(*) into v_recent
    from public.matches
    where created_by = new.created_by
      and ended_at >= now() - interval '10 minutes';

    if v_recent >= 5 then
      perform private.log_security_event(
        'rate_limit_matches',
        null,
        new.created_by,
        'Exceeded 5 matches / 10 min'
      );
      raise exception 'Limite de registros de partida atingido. Aguarde alguns minutos.';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.guard_match_insert() from public, anon, authenticated;
drop trigger if exists trg_guard_match_insert on public.matches;
create trigger trg_guard_match_insert
  before insert on public.matches
  for each row execute function private.guard_match_insert();

create or replace function private.guard_participant_stats()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.battles > 5000
     or new.conquests > 5000
     or new.eliminations > 10
     or new.cards_traded > 500
     or new.armies_lost_attacking > 50000
     or new.armies_inflicted > 50000 then
    raise exception 'Estatísticas fora dos limites permitidos.';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_participant_stats() from public, anon, authenticated;
drop trigger if exists trg_guard_participant_stats on public.match_participants;
create trigger trg_guard_participant_stats
  before insert on public.match_participants
  for each row execute function private.guard_participant_stats();

create or replace function private.guard_friendship_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent integer;
begin
  select count(*) into v_recent
  from public.friendships
  where requester_id = new.requester_id
    and created_at >= now() - interval '10 minutes';

  if v_recent >= 10 then
    perform private.log_security_event(
      'rate_limit_friendships',
      null,
      new.requester_id,
      'Exceeded 10 friend requests / 10 min'
    );
    raise exception 'Limite de solicitações de amizade atingido.';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_friendship_insert() from public, anon, authenticated;
drop trigger if exists trg_guard_friendship_insert on public.friendships;
create trigger trg_guard_friendship_insert
  before insert on public.friendships
  for each row execute function private.guard_friendship_insert();

create or replace function private.guard_invite_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent integer;
begin
  select count(*) into v_recent
  from public.room_invites
  where from_profile_id = new.from_profile_id
    and created_at >= now() - interval '10 minutes';

  if v_recent >= 15 then
    perform private.log_security_event(
      'rate_limit_invites',
      null,
      new.from_profile_id,
      'Exceeded 15 room invites / 10 min'
    );
    raise exception 'Limite de convites de sala atingido.';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_invite_insert() from public, anon, authenticated;
drop trigger if exists trg_guard_invite_insert on public.room_invites;
create trigger trg_guard_invite_insert
  before insert on public.room_invites
  for each row execute function private.guard_invite_insert();

-- Add 5,000-row ceiling on live_presence to prevent UUID-flood DoS.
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
  v_total integer;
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

  delete from public.live_presence
  where last_seen_at < now() - interval '5 minutes';

  select count(*) into v_total from public.live_presence;
  if v_total >= 5000 and not exists (
    select 1 from public.live_presence where client_id = p_client_id
  ) then
    return;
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
end;
$$;

-- =========================================================================
-- 5. Include Security & Honeypot Feed in Owner-Only Ops Dashboard RPC
-- =========================================================================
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
    'security', (
      select jsonb_build_object(
        'hits_24h', count(*) filter (where se.created_at >= now() - interval '24 hours'),
        'hits_7d', count(*) filter (where se.created_at >= now() - interval '7 days'),
        'total_events', count(*),
        'recent_events', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'event_type', ev.event_type,
              'detail', coalesce(ev.detail, ''),
              'created_at', ev.created_at
            )
            order by ev.created_at desc
          )
          from (
            select event_type, detail, created_at
            from private.security_events
            order by created_at desc
            limit 10
          ) ev
        ), '[]'::jsonb)
      )
      from private.security_events se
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

