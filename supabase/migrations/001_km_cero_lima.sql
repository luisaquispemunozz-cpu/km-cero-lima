begin;

create table public.kcl_events (
  slug text primary key,
  opens_at timestamptz not null
);

create table public.kcl_distances (
  event_slug text not null references public.kcl_events (slug),
  distance text not null check (distance in ('5k', '10k')),
  capacity integer not null check (capacity > 0),
  reserved integer not null default 0 check (reserved between 0 and capacity),
  primary key (event_slug, distance)
);

create table public.kcl_registrations (
  request_id uuid primary key,
  event_slug text not null,
  distance text not null,
  name text not null check (length(name) between 2 and 80),
  email text not null check (length(email) <= 254 and email = lower(btrim(email))),
  confirmation text not null unique,
  registered_at timestamptz not null default now(),
  foreign key (event_slug, distance) references public.kcl_distances (event_slug, distance),
  unique (event_slug, email)
);

alter table public.kcl_events enable row level security;
alter table public.kcl_distances enable row level security;
alter table public.kcl_registrations enable row level security;

revoke all on table public.kcl_events, public.kcl_distances, public.kcl_registrations
  from public, anon, authenticated, service_role;
grant select on table public.kcl_events, public.kcl_distances, public.kcl_registrations to service_role;
grant update (reserved) on table public.kcl_distances to service_role;
grant insert on table public.kcl_registrations to service_role;

create function public.kcl_race_status(p_event text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'now', statement_timestamp(),
    'opensAt', event.opens_at,
    'distances', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', distance.distance,
        'capacity', distance.capacity,
        'remaining', distance.capacity - distance.reserved
      ) order by case distance.distance when '5k' then 1 else 2 end)
      from public.kcl_distances as distance
      where distance.event_slug = event.slug
    ), '[]'::jsonb)
  )
  from public.kcl_events as event
  where event.slug = p_event;
$$;

create function public.kcl_reserve(
  p_event text, p_distance text, p_name text, p_email text, p_request_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_opens_at timestamptz;
  v_distance public.kcl_distances%rowtype;
  v_entry public.kcl_registrations%rowtype;
  v_name text := btrim(p_name);
  v_email text := lower(btrim(p_email));
  v_code text;
begin
  if p_request_id is null or v_name is null or length(v_name) not between 2 and 80
    or v_email is null or length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or p_distance is null or p_distance not in ('5k', '10k') then
    return jsonb_build_object('status', 'invalid');
  end if;

  select opens_at into v_opens_at from public.kcl_events where slug = p_event;
  if not found then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if clock_timestamp() < v_opens_at then
    return jsonb_build_object('status', 'before_open');
  end if;

  -- A single lock per distance serializes updates to its remaining places.
  select * into v_distance from public.kcl_distances
    where event_slug = p_event and distance = p_distance for update;
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;

  select * into v_entry from public.kcl_registrations where request_id = p_request_id;
  if found then
    if v_entry.event_slug = p_event and v_entry.email = v_email
      and v_entry.distance = p_distance and v_entry.name = v_name then
      return jsonb_build_object('status', 'confirmed', 'code', v_entry.confirmation);
    end if;
    return jsonb_build_object('status', 'duplicate');
  end if;
  if exists (select 1 from public.kcl_registrations where event_slug = p_event and email = v_email) then
    return jsonb_build_object('status', 'duplicate');
  end if;
  if v_distance.reserved = v_distance.capacity then
    return jsonb_build_object('status', 'sold_out');
  end if;

  v_code := 'KCL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.kcl_registrations (request_id, event_slug, distance, name, email, confirmation)
    values (p_request_id, p_event, p_distance, v_name, v_email, v_code)
    on conflict do nothing returning confirmation into v_code;
  if not found then
    return jsonb_build_object('status', 'duplicate');
  end if;

  update public.kcl_distances set reserved = reserved + 1
    where event_slug = p_event and distance = p_distance;
  return jsonb_build_object('status', 'confirmed', 'code', v_code);
end;
$$;

revoke all on function public.kcl_race_status(text) from public, anon, authenticated;
revoke all on function public.kcl_reserve(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.kcl_race_status(text) to service_role;
grant execute on function public.kcl_reserve(text, text, text, text, uuid) to service_role;

insert into public.kcl_events (slug, opens_at)
  values ('km-cero-lima', '2026-12-13 12:00:00-05');
insert into public.kcl_distances (event_slug, distance, capacity)
  values ('km-cero-lima', '5k', 150), ('km-cero-lima', '10k', 100);

commit;
