-- Undo Toronto: the city is derived only by replaying this table.
create table if not exists public.events (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind       text not null check (kind in ('demolish', 'rewind', 'ping')),
  block      int,
  client_id  text
);

alter table public.events enable row level security;

drop policy if exists "anon can read events" on public.events;
create policy "anon can read events"
  on public.events for select
  to anon, authenticated
  using (true);

drop policy if exists "anon can insert events" on public.events;
create policy "anon can insert events"
  on public.events for insert
  to anon, authenticated
  with check (kind in ('demolish', 'rewind', 'ping') and (block is null or block between 0 and 999));

-- Realtime: broadcast inserts on this table.
-- Was in the supabase_realtime publication; batch.sql moved live updates to a 1-second broadcast.
