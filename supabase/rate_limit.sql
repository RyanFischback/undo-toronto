-- Undo Toronto: abuse protection, enforced in Postgres so a direct API call can't skip it.
--
-- A BEFORE INSERT trigger on public.events checks, in order:
--   client_id  demolish/rewind need a client_id of 8-64 chars
--   per client demolish: 12 per 5 s; reaching the cap starts a timeout (escalating)
--              rewind:   1 per 20 s
--   rewind     global cooldown 6 s (a rewind animation is playing for everyone)
--   per IP     150 events per 10 s (generous: the venue shares one IP); reaching it starts a timeout
--   global     40 events per second
-- Timeouts: 10 s on the first strike, doubling per strike, capped at 120 s. Strikes reset after
-- 10 minutes without a timeout. Rejections raise P0001 with message 'rate_limited:<seconds>'.
--
-- Why the timeout starts on the request that REACHES the cap: a raised exception rolls back the
-- whole transaction, so a rejected request can't record anything. The request that reaches the
-- cap succeeds and commits the timeout with its event; the next one is rejected from that state.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- One row per actor: 'd:<client_id>', 'r:<client_id>', 'ip:<sha256>', 'global', 'global:rewind'.
create table if not exists private.rate_limits (
  actor         text primary key,
  window_start  timestamptz not null default now(),
  hits          int not null default 0,
  blocked_until timestamptz,
  strikes       int not null default 0
);
alter table private.rate_limits enable row level security;  -- no policies: nobody but the owner
revoke all on private.rate_limits from public, anon, authenticated;

-- Secret salt so stored IP hashes can't be reversed by hashing all IPv4 addresses.
create table if not exists private.rate_limit_salt (
  id   boolean primary key default true check (id),
  salt text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table private.rate_limit_salt enable row level security;
revoke all on private.rate_limit_salt from public, anon, authenticated;
insert into private.rate_limit_salt default values on conflict do nothing;

-- Reject with the seconds until `until` (at least 1).
create or replace function private.rate_reject(until timestamptz) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'P0001',
    message = 'rate_limited:' || greatest(1, ceil(extract(epoch from until - now())))::int;
end $$;

-- Count one hit for an actor in a fixed window (single-row upsert). With p_escalate, reaching
-- p_max puts the actor in timeout; otherwise hits beyond p_max are rejected until the window ends.
create or replace function private.rate_hit(p_actor text, p_max int, p_window interval, p_escalate boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r private.rate_limits;
begin
  insert into private.rate_limits as l (actor, window_start, hits)
  values (p_actor, now(), 1)
  on conflict (actor) do update set
    strikes      = case when l.blocked_until < now() - interval '10 minutes' then 0 else l.strikes end,
    window_start = case when l.window_start <= now() - p_window then now() else l.window_start end,
    hits         = case when l.window_start <= now() - p_window then 1 else l.hits + 1 end
  returning * into r;

  if r.blocked_until > now() then
    perform private.rate_reject(r.blocked_until);  -- in timeout
  end if;
  if r.hits > p_max then
    perform private.rate_reject(r.window_start + p_window);  -- over the cap
  end if;
  if p_escalate and r.hits >= p_max then
    update private.rate_limits set
      blocked_until = now() + make_interval(secs => least(10 * 2 ^ r.strikes, 120)),
      strikes       = least(r.strikes + 1, 10),
      hits          = 0,
      window_start  = now()
    where actor = p_actor;
  end if;
end $$;

create or replace function private.events_rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  headers json := nullif(current_setting('request.headers', true), '')::json;
  ip      text;
begin
  if new.kind in ('demolish', 'rewind')
     and (new.client_id is null or length(new.client_id) not between 8 and 64) then
    raise exception using errcode = '22023', message = 'invalid_client_id',
      hint = 'demolish and rewind need a client_id of 8-64 characters';
  end if;

  if new.kind = 'demolish' then
    perform private.rate_hit('d:' || new.client_id, 12, interval '5 seconds', true);
  elsif new.kind = 'rewind' then
    perform private.rate_hit('r:' || new.client_id, 1, interval '20 seconds', false);
    perform private.rate_hit('global:rewind', 1, interval '6 seconds', false);
  end if;

  -- Real client IP: cf-connecting-ip (Cloudflare refuses client-sent values), else the LAST
  -- x-forwarded-for entry (appended by the proxy). Never the first entry: clients can forge it.
  ip := nullif(trim(headers ->> 'cf-connecting-ip'), '');
  if ip is null then
    ip := nullif(trim(regexp_replace(headers ->> 'x-forwarded-for', '^.*,', '')), '');
  end if;
  if ip is not null then
    perform private.rate_hit(
      'ip:' || encode(sha256(convert_to((select salt from private.rate_limit_salt) || ip, 'UTF8')), 'hex'),
      150, interval '10 seconds', true);
  end if;

  perform private.rate_hit('global', 40, interval '1 second', false);
  return new;
end $$;

revoke all on function private.rate_reject(timestamptz) from public, anon, authenticated;
revoke all on function private.rate_hit(text, int, interval, boolean) from public, anon, authenticated;
revoke all on function private.events_rate_limit() from public, anon, authenticated;

drop trigger if exists events_rate_limit on public.events;
create trigger events_rate_limit
  before insert on public.events
  for each row execute function private.events_rate_limit();
