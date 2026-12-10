-- Undo Toronto: batched Realtime, tough blocks, names, and fixes from break-testing.
--
-- Why: the Free plan allows 100 Realtime messages/s, counted per message delivered to each phone.
-- Pushing every inserted row to every phone (postgres_changes) costs taps x phones messages.
-- Instead a pg_cron job sends ONE broadcast per second with all new rows: 1 x phones messages.
--
-- Flow: phone INSERTs into public.events (trigger validates + rate-limits, insert returns the row)
--   -> cron 'city-tick' every 1 s -> private.broadcast_tick() -> realtime.send(..., 'tick', 'city-live', private)
--   -> phones on the PRIVATE channel 'city-live' receive it. Anon may receive and use presence there,
--      but may not send broadcasts, so nobody can inject fake city updates.

-- Names --------------------------------------------------------------------------------------
alter table public.events add column if not exists name text;
alter table public.events drop constraint if exists events_name_check;
alter table public.events add constraint events_name_check
  check (name is null or (char_length(name) between 1 and 20 and name !~ '[[:cntrl:]<>]'));

-- Reactions (emoji, block = which emoji 0..3) ride the same batch.
alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check check (kind in ('demolish', 'rewind', 'ping', 'react'));

drop policy if exists "anon can insert events" on public.events;
create policy "anon can insert events"
  on public.events for insert to anon, authenticated
  with check (
    (kind = 'demolish' and block between 0 and 35)
    or (kind = 'rewind' and block is null)
    or (kind = 'react' and block between 0 and 3)
  );

create index if not exists events_demolish_block_id on public.events (block, id) where kind = 'demolish';
create index if not exists events_rewind_id on public.events (id) where kind = 'rewind';

-- Tough blocks: hits needed to bring each building down (CN Tower 12). Lake ids are absent.
create table if not exists private.block_hp (block int primary key, hp int not null check (hp between 1 and 50));
alter table private.block_hp enable row level security;
revoke all on private.block_hp from public, anon, authenticated;
insert into private.block_hp (block, hp) values
  (0,2),(1,5),(2,4),(3,7),(4,3),(5,4),(6,4),(7,7),(8,6),(9,8),(10,5),(11,5),(12,5),(13,7),(14,9),(15,8),
  (16,3),(17,3),(18,5),(19,8),(20,8),(21,7),(22,7),(23,7),(24,5),(25,12),(26,4),(27,3),(30,7),(31,5),(32,3)
on conflict (block) do update set hp = excluded.hp;

-- Trigger: validate, then rate-limit ---------------------------------------------------------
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

  if new.kind = 'demolish' then
    perform private.rate_hit('d:' || who, 20, interval '5 seconds', true);
  elsif new.kind = 'rewind' then
    perform private.rate_hit('r:' || who, 1, interval '20 seconds', false);
    perform private.rate_hit('global:rewind', 1, interval '6 seconds', false);
  elsif new.kind = 'react' then
    perform private.rate_hit('e:' || who, 6, interval '3 seconds', false);
  end if;

  -- The whole venue shares one IP: cap it, but never escalate, so one script can't lock out the room.
  perform private.rate_hit('ip:' || ip, 2000, interval '10 seconds', false);
  perform private.rate_hit('global', 200, interval '1 second', false);
  return new;
end $$;
revoke all on function private.events_rate_limit() from public, anon, authenticated;

-- Batch broadcast ----------------------------------------------------------------------------
create table if not exists private.tick_cursor (id boolean primary key default true check (id), last_id bigint not null);
alter table private.tick_cursor enable row level security;
revoke all on private.tick_cursor from public, anon, authenticated;
insert into private.tick_cursor (last_id) select coalesce(max(id), 0) from public.events on conflict do nothing;

create or replace function private.broadcast_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  cur   bigint;
  young bigint;
  batch jsonb;
  top   bigint;
begin
  if not pg_try_advisory_xact_lock(724242) then return; end if;  -- never overlap
  select last_id into cur from private.tick_cursor for update;
  -- Hold back rows newer than 300 ms (and everything after them) so a slow commit with a lower id
  -- can't be skipped by the cursor.
  select min(id) into young from public.events where id > cur and created_at > clock_timestamp() - interval '300 milliseconds';
  select jsonb_agg(to_jsonb(e) order by e.id), max(e.id) into batch, top
  from (
    select id, created_at, kind, block, client_id, name from public.events
    where id > cur and (young is null or id < young)
    order by id limit 500
  ) e;
  if batch is null then return; end if;
  perform realtime.send(jsonb_build_object('events', batch), 'tick', 'city-live', true);
  update private.tick_cursor set last_id = top;
end $$;
revoke all on function private.broadcast_tick() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.unschedule('city-tick') where exists (select 1 from cron.job where jobname = 'city-tick');
select cron.schedule('city-tick', '1 seconds', 'select private.broadcast_tick()');

-- Realtime Authorization for the private channel 'city-live': receive + presence, no sending.
drop policy if exists "city-live receive" on realtime.messages;
create policy "city-live receive" on realtime.messages for select to anon, authenticated
  using (realtime.topic() = 'city-live');
drop policy if exists "city-live presence" on realtime.messages;
create policy "city-live presence" on realtime.messages for insert to anon, authenticated
  with check (realtime.topic() = 'city-live' and extension = 'presence');

-- Applied once the new client was live (phones now get rows only from the 1-second tick):
alter publication supabase_realtime drop table public.events;
