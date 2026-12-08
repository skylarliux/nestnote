-- iBabyLog / NestNote: Local-First Realtime Cloud Sync Schema
-- Run this SQL in your Supabase SQL Editor (safe to re-run on existing databases).
-- Security model:
--   1. RLS is enabled on all tables with NO direct anon SELECT/INSERT/UPDATE/DELETE policies.
--   2. All client operations go through PIN-verified SECURITY DEFINER RPCs.
--   3. PIN hashes are stored using pgcrypto bcrypt (legacy plain SHA-256 rows are transparently
--      verified and upgraded on next successful login/sync for 100% backward compatibility).
--   4. Failed PIN attempts are rate-limited per family_code with exponential backoff.
--   5. Conflict resolution uses Last-Write-Wins (LWW) timestamps for baby profile,
--      active_timer (including null), handover_note (including null), and activity events
--      (including deleted_at tombstones).
--   6. Incremental pull cursors filter by server_updated_at (set by Postgres now() on every
--      effective upsert), so offline-backfilled records with older client updated_at timestamps
--      are never missed by other devices.

create extension if not exists pgcrypto;

create table if not exists public.nestnote_families (
  family_code text primary key,
  pin_hash text not null,
  baby jsonb not null,
  baby_updated_at timestamptz not null default now(),
  active_timer jsonb,
  timer_updated_at timestamptz not null default now(),
  handover_note jsonb,
  handover_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nestnote_activities (
  family_code text not null references public.nestnote_families(family_code) on delete cascade,
  id text not null,
  type text not null check (type in ('feeding', 'diaper', 'sleep')),
  start_at timestamptz not null,
  end_at timestamptz,
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  caregiver_name text not null,
  caregiver_role text not null,
  note text,
  payload jsonb not null default '{}'::jsonb,
  primary key (family_code, id)
);

-- Backward-compatible migration for existing databases
alter table public.nestnote_activities
  add column if not exists server_updated_at timestamptz not null default now();

create index if not exists idx_nestnote_activities_family_updated
  on public.nestnote_activities (family_code, updated_at desc);

create index if not exists idx_nestnote_activities_family_server_updated
  on public.nestnote_activities (family_code, server_updated_at desc);

create table if not exists public.nestnote_auth_attempts (
  family_code text primary key,
  failed_count integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.nestnote_families enable row level security;
alter table public.nestnote_activities enable row level security;
alter table public.nestnote_auth_attempts enable row level security;

-- Internal helper: verify client SHA-256 PIN hash against stored bcrypt (or legacy SHA-256)
create or replace function public.nestnote_verify_pin(
  p_stored_hash text,
  p_candidate_hash text
)
returns boolean
language plpgsql
immutable
set search_path = public, extensions
as $$
begin
  if coalesce(p_stored_hash, '') = '' or coalesce(p_candidate_hash, '') = '' then
    return false;
  end if;
  if p_stored_hash like '$2%' then
    return crypt(p_candidate_hash, p_stored_hash) = p_stored_hash;
  end if;
  -- Legacy SHA-256 compatibility
  return p_stored_hash = p_candidate_hash;
end;
$$;

-- Internal helper: check whether a family_code is currently rate-limited
create or replace function public.nestnote_is_rate_limited(
  p_family_code text
)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.nestnote_auth_attempts
    where family_code = p_family_code
      and locked_until is not null
      and locked_until > now()
  );
$$;

-- Internal helper: record a failed PIN attempt with exponential backoff after 5 failures
create or replace function public.nestnote_record_auth_failure(
  p_family_code text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_count integer;
  v_lock_seconds integer;
begin
  insert into public.nestnote_auth_attempts (family_code, failed_count, locked_until, updated_at)
  values (p_family_code, 1, null, now())
  on conflict (family_code) do update
  set failed_count = case
        when public.nestnote_auth_attempts.updated_at < now() - interval '30 minutes' then 1
        else public.nestnote_auth_attempts.failed_count + 1
      end,
      updated_at = now()
  returning failed_count into v_count;

  if v_count >= 5 then
    -- 30s, 60s, 120s, 240s, 480s, capped at 900s (15 min)
    v_lock_seconds := least(900, (30 * power(2, least(v_count - 5, 5)))::integer);
    update public.nestnote_auth_attempts
    set locked_until = now() + make_interval(secs => v_lock_seconds)
    where family_code = p_family_code;
  end if;
end;
$$;

-- Internal helper: clear rate-limit state on successful auth
create or replace function public.nestnote_clear_auth_failures(
  p_family_code text
)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.nestnote_auth_attempts where family_code = p_family_code;
$$;

-- Revoke direct execute on internal helpers from anon/authenticated
revoke all on function public.nestnote_verify_pin(text, text) from public, anon, authenticated;
revoke all on function public.nestnote_is_rate_limited(text) from public, anon, authenticated;
revoke all on function public.nestnote_record_auth_failure(text) from public, anon, authenticated;
revoke all on function public.nestnote_clear_auth_failures(text) from public, anon, authenticated;

-- 1. Connect or initialize a family space with PIN hash verification
create or replace function public.nestnote_connect_family(
  p_family_code text,
  p_pin_hash text,
  p_initial_baby jsonb,
  p_baby_updated_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(regexp_replace(trim(coalesce(p_family_code, '')), '[^A-Za-z0-9-]', '', 'g'));
  v_existing public.nestnote_families%rowtype;
begin
  if length(v_code) < 6 or length(v_code) > 24 or coalesce(trim(p_pin_hash), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  if public.nestnote_is_rate_limited(v_code) then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  if p_initial_baby is not null and octet_length(p_initial_baby::text) > 65536 then
    return jsonb_build_object('ok', false, 'error', 'payload_too_large');
  end if;

  select * into v_existing
  from public.nestnote_families
  where family_code = v_code;

  if not found then
    insert into public.nestnote_families (
      family_code,
      pin_hash,
      baby,
      baby_updated_at,
      active_timer,
      timer_updated_at,
      handover_note,
      handover_updated_at,
      updated_at
    ) values (
      v_code,
      crypt(p_pin_hash, gen_salt('bf', 8)),
      coalesce(p_initial_baby, '{}'::jsonb),
      coalesce(p_baby_updated_at, now()),
      null,
      now(),
      null,
      now(),
      now()
    );
    perform public.nestnote_clear_auth_failures(v_code);
    return jsonb_build_object('ok', true, 'created', true, 'server_time', now());
  end if;

  if not public.nestnote_verify_pin(v_existing.pin_hash, p_pin_hash) then
    perform public.nestnote_record_auth_failure(v_code);
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  -- Transparently upgrade legacy SHA-256 pin_hash to bcrypt
  if v_existing.pin_hash not like '$2%' then
    update public.nestnote_families
    set pin_hash = crypt(p_pin_hash, gen_salt('bf', 8))
    where family_code = v_code;
  end if;

  perform public.nestnote_clear_auth_failures(v_code);
  return jsonb_build_object('ok', true, 'created', false, 'server_time', now());
end;
$$;

-- 2. Pull family metadata + incremental activities updated on server since cursor
create or replace function public.nestnote_pull_changes(
  p_family_code text,
  p_pin_hash text,
  p_since timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(regexp_replace(trim(coalesce(p_family_code, '')), '[^A-Za-z0-9-]', '', 'g'));
  v_family public.nestnote_families%rowtype;
  v_activities jsonb;
begin
  if v_code = '' or coalesce(trim(p_pin_hash), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  if public.nestnote_is_rate_limited(v_code) then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select * into v_family
  from public.nestnote_families
  where family_code = v_code;

  if not found or not public.nestnote_verify_pin(v_family.pin_hash, p_pin_hash) then
    perform public.nestnote_record_auth_failure(v_code);
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  if v_family.pin_hash not like '$2%' then
    update public.nestnote_families
    set pin_hash = crypt(p_pin_hash, gen_salt('bf', 8))
    where family_code = v_code;
  end if;

  perform public.nestnote_clear_auth_failures(v_code);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'type', a.type,
        'startAt', a.start_at,
        'endAt', a.end_at,
        'updatedAt', a.updated_at,
        'deletedAt', a.deleted_at,
        'caregiverName', a.caregiver_name,
        'caregiverRole', a.caregiver_role,
        'note', a.note,
        'feeding', a.payload -> 'feeding',
        'diaper', a.payload -> 'diaper',
        'sleep', a.payload -> 'sleep',
        'editHistory', a.payload -> 'editHistory'
      )
      order by a.start_at desc
    ),
    '[]'::jsonb
  )
  into v_activities
  from public.nestnote_activities a
  where a.family_code = v_code
    and (p_since is null or a.server_updated_at >= p_since - interval '2 seconds');

  return jsonb_build_object(
    'ok', true,
    'server_time', now(),
    'family', jsonb_build_object(
      'familyCode', v_family.family_code,
      'baby', v_family.baby,
      'babyUpdatedAt', v_family.baby_updated_at,
      'activeTimer', v_family.active_timer,
      'timerUpdatedAt', v_family.timer_updated_at,
      'handoverNote', v_family.handover_note,
      'handoverUpdatedAt', v_family.handover_updated_at,
      'updatedAt', v_family.updated_at
    ),
    'activities', v_activities
  );
end;
$$;

-- 3. Push outbox batch with server-side LWW conflict resolution and input bounds
create or replace function public.nestnote_push_batch(
  p_family_code text,
  p_pin_hash text,
  p_family_meta jsonb default null,
  p_activities jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(regexp_replace(trim(coalesce(p_family_code, '')), '[^A-Za-z0-9-]', '', 'g'));
  v_family public.nestnote_families%rowtype;
  v_item jsonb;
  v_type text;
  v_id text;
  v_inc_baby_at timestamptz;
  v_inc_timer_at timestamptz;
  v_inc_handover_at timestamptz;
  v_act_updated timestamptz;
  v_act_deleted timestamptz;
  v_payload jsonb;
begin
  if v_code = '' or coalesce(trim(p_pin_hash), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  if public.nestnote_is_rate_limited(v_code) then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  if p_activities is not null and jsonb_typeof(p_activities) = 'array' then
    if jsonb_array_length(p_activities) > 100 then
      return jsonb_build_object('ok', false, 'error', 'payload_too_large');
    end if;
  end if;

  if p_family_meta is not null and octet_length(p_family_meta::text) > 131072 then
    return jsonb_build_object('ok', false, 'error', 'payload_too_large');
  end if;

  select * into v_family
  from public.nestnote_families
  where family_code = v_code
  for update;

  if not found or not public.nestnote_verify_pin(v_family.pin_hash, p_pin_hash) then
    perform public.nestnote_record_auth_failure(v_code);
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  if v_family.pin_hash not like '$2%' then
    update public.nestnote_families
    set pin_hash = crypt(p_pin_hash, gen_salt('bf', 8))
    where family_code = v_code;
  end if;

  perform public.nestnote_clear_auth_failures(v_code);

  if p_family_meta is not null then
    if p_family_meta ? 'baby' and p_family_meta ? 'babyUpdatedAt' then
      v_inc_baby_at := (p_family_meta ->> 'babyUpdatedAt')::timestamptz;
      if v_inc_baby_at > v_family.baby_updated_at then
        update public.nestnote_families
        set baby = p_family_meta -> 'baby',
            baby_updated_at = v_inc_baby_at,
            updated_at = now()
        where family_code = v_code;
      end if;
    end if;

    if p_family_meta ? 'timerUpdatedAt' then
      v_inc_timer_at := (p_family_meta ->> 'timerUpdatedAt')::timestamptz;
      if v_inc_timer_at > v_family.timer_updated_at then
        update public.nestnote_families
        set active_timer = case
              when jsonb_typeof(p_family_meta -> 'activeTimer') = 'null' then null
              else p_family_meta -> 'activeTimer'
            end,
            timer_updated_at = v_inc_timer_at,
            updated_at = now()
        where family_code = v_code;
      end if;
    end if;

    if p_family_meta ? 'handoverUpdatedAt' then
      v_inc_handover_at := (p_family_meta ->> 'handoverUpdatedAt')::timestamptz;
      if v_inc_handover_at > v_family.handover_updated_at then
        update public.nestnote_families
        set handover_note = case
              when jsonb_typeof(p_family_meta -> 'handoverNote') = 'null' then null
              else p_family_meta -> 'handoverNote'
            end,
            handover_updated_at = v_inc_handover_at,
            updated_at = now()
        where family_code = v_code;
      end if;
    end if;
  end if;

  if p_activities is not null and jsonb_typeof(p_activities) = 'array' then
    for v_item in select * from jsonb_array_elements(p_activities)
    loop
      v_id := left(trim(coalesce(v_item ->> 'id', '')), 128);
      v_type := coalesce(v_item ->> 'type', '');
      if v_id = '' or v_type not in ('feeding', 'diaper', 'sleep') then
        continue;
      end if;

      v_act_updated := coalesce(
        nullif(v_item ->> 'updatedAt', '')::timestamptz,
        nullif(v_item ->> 'deletedAt', '')::timestamptz,
        nullif(v_item ->> 'endAt', '')::timestamptz,
        (v_item ->> 'startAt')::timestamptz,
        now()
      );
      v_act_deleted := nullif(v_item ->> 'deletedAt', '')::timestamptz;
      v_payload := jsonb_strip_nulls(
        jsonb_build_object(
          'feeding', v_item -> 'feeding',
          'diaper', v_item -> 'diaper',
          'sleep', v_item -> 'sleep',
          'editHistory', v_item -> 'editHistory'
        )
      );

      if octet_length(v_payload::text) > 16384 then
        return jsonb_build_object('ok', false, 'error', 'payload_too_large');
      end if;

      insert into public.nestnote_activities (
        family_code,
        id,
        type,
        start_at,
        end_at,
        updated_at,
        server_updated_at,
        deleted_at,
        caregiver_name,
        caregiver_role,
        note,
        payload
      ) values (
        v_code,
        v_id,
        v_type,
        (v_item ->> 'startAt')::timestamptz,
        nullif(v_item ->> 'endAt', '')::timestamptz,
        v_act_updated,
        now(),
        v_act_deleted,
        left(coalesce(nullif(v_item ->> 'caregiverName', ''), 'Caregiver'), 64),
        left(coalesce(nullif(v_item ->> 'caregiverRole', ''), 'other'), 32),
        left(nullif(v_item ->> 'note', ''), 1000),
        v_payload
      )
      on conflict (family_code, id) do update
      set
        type = excluded.type,
        start_at = excluded.start_at,
        end_at = excluded.end_at,
        updated_at = excluded.updated_at,
        server_updated_at = now(),
        deleted_at = excluded.deleted_at,
        caregiver_name = excluded.caregiver_name,
        caregiver_role = excluded.caregiver_role,
        note = excluded.note,
        payload = excluded.payload
      where excluded.updated_at > public.nestnote_activities.updated_at
         or (
           excluded.updated_at = public.nestnote_activities.updated_at
           and excluded.deleted_at is not null
           and public.nestnote_activities.deleted_at is null
         );
    end loop;
  end if;

  return jsonb_build_object('ok', true, 'server_time', now());
end;
$$;

grant execute on function public.nestnote_connect_family(text, text, jsonb, timestamptz) to anon, authenticated;
grant execute on function public.nestnote_pull_changes(text, text, timestamptz) to anon, authenticated;
grant execute on function public.nestnote_push_batch(text, text, jsonb, jsonb) to anon, authenticated;

-- 4. Change family sync PIN (verifies old PIN hash before updating to new PIN hash)
create or replace function public.nestnote_change_pin(
  p_family_code text,
  p_old_pin_hash text,
  p_new_pin_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(regexp_replace(trim(coalesce(p_family_code, '')), '[^A-Za-z0-9-]', '', 'g'));
  v_family public.nestnote_families%rowtype;
begin
  if v_code = '' or coalesce(trim(p_old_pin_hash), '') = '' or coalesce(trim(p_new_pin_hash), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  if public.nestnote_is_rate_limited(v_code) then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select * into v_family
  from public.nestnote_families
  where family_code = v_code
  for update;

  if not found or not public.nestnote_verify_pin(v_family.pin_hash, p_old_pin_hash) then
    perform public.nestnote_record_auth_failure(v_code);
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  update public.nestnote_families
  set pin_hash = crypt(p_new_pin_hash, gen_salt('bf', 8)),
      updated_at = now()
  where family_code = v_code;

  perform public.nestnote_clear_auth_failures(v_code);
  return jsonb_build_object('ok', true, 'server_time', now());
end;
$$;

grant execute on function public.nestnote_change_pin(text, text, text) to anon, authenticated;
