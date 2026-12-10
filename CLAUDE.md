# Undo Toronto — working agreement

A shared miniature Toronto on a grid. Tap a block to demolish it. Hit **Rewind** and the city replays its
history backward, rebuilding each block, on every open screen at once. Built in 90 minutes at
Supabase Builder Day, Toronto (10 Dec 2026).

Everything works backward from the submission. If a change doesn't move us toward the definition of done,
it waits.

## The ruleset is the spec

Source of truth: https://supabase.com/builderday/rules and https://supabase.com/builderday/city/toronto.
Re-read both (they can change) **at every milestone**: after Phase 0, before submitting, at minute 60, and
before any change to how we use Supabase. Rules that shape our work:

| Rule | What we do |
|---|---|
| Build during the event; repo started once building starts | New repo and Supabase project only after the Toronto page shows building is open. |
| Must really use Database, Auth, Storage, Edge Functions or Realtime. A client file alone doesn't count | Postgres `events` table is the only source of truth; Realtime drives live updates. The app visibly reads and writes. |
| Commits must be from today; few commits get flagged | Commit after every working change. Small, descriptive messages. Push every commit. |
| Live public URL (no localhost), public GitHub repo, Supabase project connected | Vercel deploys on every push to `main`. Repo stays public. |
| Preview (video + title + description + icon) is captured once at submit and never changes | `<title>`, meta description, favicon set from the start. Attract mode explains the idea in the first seconds. |
| Submit when one main feature works and the page explains itself; not empty, not minute 89 | Submit as soon as tap-to-demolish + shared Rewind + attract mode work on the live URL. Keep building after. |
| One entry; deleting and resubmitting resets votes to zero | Never resubmit without the user's explicit decision. |
| Fair voting | No vote-asking features in the app. |
| Flagged? Host checks the Supabase dashboard for reads/writes | Keep the `events` table readable and obviously in use. |

## Definition of done

- Live public URL on Vercel.
- Public GitHub repo, many small commits from today.
- Supabase Postgres for data, Realtime for live updates; visible reads and writes.
- `<title>`, meta description and favicon set.
- First load auto-plays a short local demo (attract mode).
- Great on a phone with one clear interaction: tap a block.

## Words (use these everywhere: UI, captions, code, commits)

| Say | Never | Meaning |
|---|---|---|
| **the city** | map, grid, board, world | The whole shared Toronto everyone sees |
| **block** | tile, cell, square | One tappable building lot |
| **demolish** | destroy, delete, remove | Tap a block; it comes down |
| **Rewind** | undo, reset, restore | Play history backward; the city rebuilds |
| **history** | log, events (in UI) | The demolitions since the last rewind |

`events` stays the table name in code; the UI never says "events".

## Design principles

1. **Understood in 3 seconds.** A voter decides from a short preview. Captions in attract mode say
   exactly what to do. It must read as *Toronto*: CN Tower, Rogers Centre dome, the lake.
2. **One interaction.** Tap a block. Rewind is the single secondary button.
3. **State = replay of events.** The city is computed only by replaying the `events` table. No other
   state table for the city. Replay only events since the last `rewind` to keep it fast.
4. **Shared Rewind is the wow moment.** Rewind inserts a `rewind` event; every client animates the
   history backward at the same time, then the city is whole again for everyone.
5. **Attract mode never writes.** The demo is a local overlay with fake taps; the first real tap ends it.
   Visitors and the preview bot must not touch the database.
6. **Never a blank screen.** Missing env vars or a failed query show a visible banner.
7. **Simplest thing that looks good.** Plain DOM/CSS or SVG. No canvas or 3D engines.

## Abuse protection

Bad actors get momentary timeouts, enforced in Postgres so a direct API call can't skip them:

- A `BEFORE INSERT` trigger on `events` checks three layers and raises a `rate_limited` error with the
  seconds left. Repeat offences double the timeout, up to a cap.
  1. **Per client** (random id per browser): human tap speed. Tight.
  2. **Per IP** (hashed; never stored raw or exposed to anon): generous, because the whole venue shares
     one Wi-Fi IP. Catches a script that rotates client ids.
  3. **Global**: total events per second, and a rewind cooldown so nobody can keep the city permanently
     rewinding. Caps damage from anything that gets past 1 and 2.
- IP source: read `request.headers` in the trigger. Prefer `cf-connecting-ip` (Cloudflare overwrites it);
  otherwise the **last** `x-forwarded-for` entry (added by the proxy). Never the first entry: clients can
  forge it. Verify on the live project by sending a forged `x-forwarded-for` and checking it's ignored.
- The limits table has RLS on and no anon policies: anon can't read or change it.
- The client shows a friendly countdown, never a raw error.

## Workflow

- **Roles:** product and design calls are Claude's. Engineering trade-offs that change cost, risk or
  scope get flagged to the user; anything the user must understand or decide gets asked.
- Ask before adding any library beyond React and `@supabase/supabase-js`.
- **Deleting database data:** until the project is submitted on the Builder Day platform, Claude and
  subagents may delete test or junk rows in this project's Supabase database without asking. Once it is
  submitted, ask the user before deleting anything (voters and hosts are looking at the real data then).
  Never drop tables, policies or the project itself without asking.
- Deploy after every working feature (push to `main` → Vercel builds). Verify the live URL, not just local.
- Code stays simple and readable. No dead code, no premature abstractions.
- No Claude attribution in commits or PRs.

## Look

- **Isometric night city in one SVG.** Navy sky, slate towers, amber lit windows. Strong contrast reads well
  in a small preview video and on a phone in a dim room.
- 6×6 lots of blocks with varied heights. Lake Ontario runs along the front edge (not tappable).
  Landmarks: CN Tower (red pod) and the Rogers Centre dome. A landmark is a block too and can be demolished.
- Geometry computed in plain TS (no library); painted back-to-front so taller blocks in front overlap
  correctly. The tap target is the whole building group, so you tap what you see.
- Demolish: the tower scales down into its lot (CSS `transform` on the group) and leaves a rubble slab.
- Rewind: blocks rise back one by one in reverse order, and their windows flicker on.
- Only CSS transforms and opacity animate, so it stays smooth on phones. Respect `prefers-reduced-motion`.

## Making it Toronto

**Real data, curated.** OpenStreetMap via Overpass (ODbL; credit "© OpenStreetMap contributors" in the
footer). Researched: one query for downtown (43.636–43.658 N, 79.400–79.360 W) returns 434 named buildings
with height or levels, ~190 KB. CN Tower 553 m, First Canadian Place 292 m, Commerce Court West, TD Tower,
Royal Bank Plaza, Rogers Centre 86 m, Scotiabank Arena, City Hall, St. Lawrence Market are all present.
(The City's own 3D Massing set is 80–250 MB of shapefiles: too heavy for this.)

`scripts/build-city.mjs` (run once, output committed): bin buildings into a 6×6 grid by lat/lon; per cell
prefer a curated landmark, else the tallest named building; cells with no building become lake.
Heights scaled (compressed) so the CN Tower is tallest but the Financial District still reads as a
cluster. Writes `src/city.ts`: each block has a **name**, a **height** and an optional **style**.
Hand-add anything OSM lacks (Union Station).

- Oriented as seen from the lake: front edge = south (Lake Ontario), left = west, right = east.
- West waterfront: CN Tower (tallest by far, red pod), Rogers Centre (dome).
- Centre: Financial District, the tall cluster. First Canadian Place, Scotia Plaza, TD Centre (black),
  Royal Bank Plaza (gold windows).
- Front centre: Union Station and Scotiabank Arena (low, wide). Back: City Hall (twin curved towers),
  Eaton Centre. East: St. Lawrence Market, Distillery District (low brick). West back: Kensington Market.
- Lake strip with the Toronto Islands and a small ferry.
- Names carry the place: the live feed says "Someone demolished Union Station". Rewind says it came back.

## Architecture

- Vite + React + TypeScript, `@supabase/supabase-js`.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (baked in at build time: set in Vercel before deploying).
- `events(id, created_at, kind in ('demolish','rewind','ping'), block, client_id)`, RLS: anon select + insert
  only, no update or delete. In the `supabase_realtime` publication.
- Client: subscribe to Realtime **first**, then fetch, then de-duplicate by `id`, so nothing is missed.
- Schema lives in `supabase/schema.sql`; keep it in sync with what's run in the dashboard.
