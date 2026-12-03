-- NestNote (暖巢记) Phase 2: Local-First Realtime Cloud Sync Schema
-- Run this SQL in your Supabase SQL Editor.
-- Security model:
--   1. RLS is enabled on both tables with NO direct anon SELECT/INSERT/UPDATE/DELETE policies.
--   2. All client operations go through PIN-verified SECURITY DEFINER RPCs.
--   3. Conflict resolution uses Last-Write-Wins (LWW) timestamps for baby profile,
--      active_timer (including null), handover_note (including null), and activity events (including deleted_at tombstones).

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
  deleted_at timestamptz,
  caregiver_name text not null,
  caregiver_role text not null,
  note text,
  payload jsonb not null default '{}'::jsonb,
  primary key (family_code, id)
);

create index if not exists idx_nestnote_activities_family_updated
  on public.nestnote_activities (family_code, updated_at desc);

alter table public.nestnote_families enable row level security;
alter table public.nestnote_activities enable row level security;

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
set search_path = public
as $$
declare
  v_code text := upper(regexp_replace(trim(coalesce(p_family_code, '')), '[^A-Za-z0-9-]', '', 'g'));
  v_existing public.nestnote_families%rowtype;
begin
  if v_code = '' or coalesce(trim(p_pin_hash), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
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
      p_pin_hash,
      p_initial_baby,
      coalesce(p_baby_updated_at, now()),
      null,
      now(),
      null,
      now(),
      now()
    );
    return jsonb_build_object('ok', true, 'created', true, 'server_time', now());
  end if;

  if v_existing.pin_hash <> p_pin_hash then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  return jsonb_build_object('ok', true, 'created', false, 'server_time', now());
end;
$$;

-- 2. Pull family metadata + incremental activities updated since cursor
create or replace function public.nestnote_pull_changes(
  p_family_code text,
  p_pin_hash text,
  p_since timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(regexp_replace(trim(coalesce(p_family_code, '')), '[^A-Za-z0-9-]', '', 'g'));
  v_family public.nestnote_families%rowtype;
  v_activities jsonb;
begin
  select * into v_family
  from public.nestnote_families
  where family_code = v_code;

  if not found or v_family.pin_hash <> p_pin_hash then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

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
    and (p_since is null or a.updated_at >= p_since - interval '2 seconds');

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

-- 3. Push outbox batch with server-side LWW conflict resolution
create or replace function public.nestnote_push_batch(
  p_family_code text,
  p_pin_hash text,
  p_family_meta jsonb default null,
  p_activities jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(regexp_replace(trim(coalesce(p_family_code, '')), '[^A-Za-z0-9-]', '', 'g'));
  v_family public.nestnote_families%rowtype;
  v_item jsonb;
  v_inc_baby_at timestamptz;
  v_inc_timer_at timestamptz;
  v_inc_handover_at timestamptz;
  v_act_updated timestamptz;
  v_act_deleted timestamptz;
  v_payload jsonb;
begin
  select * into v_family
  from public.nestnote_families
  where family_code = v_code
  for update;

  if not found or v_family.pin_hash <> p_pin_hash then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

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

      insert into public.nestnote_activities (
        family_code,
        id,
        type,
        start_at,
        end_at,
        updated_at,
        deleted_at,
        caregiver_name,
        caregiver_role,
        note,
        payload
      ) values (
        v_code,
        v_item ->> 'id',
        v_item ->> 'type',
        (v_item ->> 'startAt')::timestamptz,
        nullif(v_item ->> 'endAt', '')::timestamptz,
        v_act_updated,
        v_act_deleted,
        coalesce(nullif(v_item ->> 'caregiverName', ''), '照护者'),
        coalesce(nullif(v_item ->> 'caregiverRole', ''), 'other'),
        nullif(v_item ->> 'note', ''),
        v_payload
      )
      on conflict (family_code, id) do update
      set
        type = excluded.type,
        start_at = excluded.start_at,
        end_at = excluded.end_at,
        updated_at = excluded.updated_at,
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
set search_path = public
as $$
declare
  v_code text := upper(regexp_replace(trim(coalesce(p_family_code, '')), '[^A-Za-z0-9-]', '', 'g'));
  v_family public.nestnote_families%rowtype;
begin
  if v_code = '' or coalesce(trim(p_old_pin_hash), '') = '' or coalesce(trim(p_new_pin_hash), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  select * into v_family
  from public.nestnote_families
  where family_code = v_code
  for update;

  if not found or v_family.pin_hash <> p_old_pin_hash then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin');
  end if;

  update public.nestnote_families
  set pin_hash = p_new_pin_hash,
      updated_at = now()
  where family_code = v_code;

  return jsonb_build_object('ok', true, 'server_time', now());
end;
$$;

grant execute on function public.nestnote_change_pin(text, text, text) to anon, authenticated;
