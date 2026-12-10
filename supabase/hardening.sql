-- Undo Toronto: hardening from the live break-test (10 Dec 2026).
-- 1. One network can no longer use the whole room's capacity: the per-IP cap (150/s) sits under the
--    global cap (200/s), and one IP may bring at most 60 new browsers per 10 minutes.
-- 2. Names reject bidi override/isolate characters, which could flip how history lines display.

create table if not exists private.seen_clients (client_id text primary key, first_seen timestamptz not null default now());
alter table private.seen_clients enable row level security;
revoke all on private.seen_clients from public, anon, authenticated;
insert into private.seen_clients (client_id) select distinct client_id from public.events where client_id is not null on conflict do nothing;

alter table public.events drop constraint if exists events_name_check;
alter table public.events add constraint events_name_check
  check (name is null or (char_length(name) between 1 and 20 and name !~ '[[:cntrl:]<>\u202A-\u202E\u2066-\u2069]')) not valid;

create or replace function private.events_rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  headers  json := nullif(current_setting('request.headers', true), '')::json;
  ip       text;
  who      text;  -- per-browser bucket, salted with the IP hash so nobody can burn another player's limit
  since    bigint;
  need     int;
  have     int;
begin
  new.created_at := now();  -- clients can't fake times

  if new.client_id is null or length(new.client_id) not between 8 and 64 then
    raise exception using errcode = '22023', message = 'invalid_client_id';
  end if;
  if new.kind = 'ping' then
    raise exception using errcode = '22023', message = 'ping_disabled';
  end if;

  select coalesce(max(id), 0) into since from public.events where kind = 'rewind';

  if new.kind = 'demolish' then
    select hp into need from private.block_hp where block = new.block;
    if need is null then
      raise exception using errcode = '22023', message = 'invalid_block';
    end if;
    select count(*) into have from public.events where kind = 'demolish' and block = new.block and id > since;
    if have >= need then
      raise exception using errcode = 'P0001', message = 'already_down';
    end if;
  elsif new.kind = 'rewind' then
    if not exists (select 1 from public.events where kind = 'demolish' and id > since) then
      raise exception using errcode = 'P0001', message = 'nothing_to_rewind';
    end if;
  end if;

  -- Real client IP: cf-connecting-ip (Cloudflare refuses client-sent values), else the LAST
  -- x-forwarded-for entry (appended by the proxy). Never the first entry: clients can forge it.
  ip := nullif(trim(headers ->> 'cf-connecting-ip'), '');
  if ip is null then
    ip := nullif(trim(regexp_replace(headers ->> 'x-forwarded-for', '^.*,', '')), '');
  end if;
  ip := encode(sha256(convert_to((select salt from private.rate_limit_salt) || coalesce(ip, 'none'), 'UTF8')), 'hex');
  who := left(ip, 16) || ':' || new.client_id;

  -- A script rotating client ids from one network: cap how many new browsers one IP brings.
  insert into private.seen_clients (client_id) values (new.client_id) on conflict do nothing;
  if found then
    perform private.rate_hit('n:' || ip, 60, interval '10 minutes', false);
  end if;

  if new.kind = 'demolish' then
    perform private.rate_hit('d:' || who, 20, interval '5 seconds', true);
  elsif new.kind = 'rewind' then
    perform private.rate_hit('r:' || who, 1, interval '20 seconds', false);
    perform private.rate_hit('global:rewind', 1, interval '6 seconds', false);
  elsif new.kind = 'react' then
    perform private.rate_hit('e:' || who, 6, interval '3 seconds', false);
  end if;

  -- The whole venue shares one IP: cap it, but never escalate, so one script can't lock out the room.
  perform private.rate_hit('ip:' || ip, 1500, interval '10 seconds', false);  -- under the global cap, so one network can't take it all
  perform private.rate_hit('global', 200, interval '1 second', false);
  return new;
end $$;
revoke all on function private.events_rate_limit() from public, anon, authenticated;
