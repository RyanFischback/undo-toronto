# Undo Toronto

A shared miniature Toronto on a grid. Tap a block to demolish it. Hit **Rewind** and the city replays its history backward, rebuilding each block. Everyone who opens the link shares the same city in real time.

The city's state is derived only by replaying the `events` table in Supabase Postgres; live updates come from Supabase Realtime.

Built at Supabase Builder Day.

## Run locally

```bash
cp .env.example .env.local   # fill in your Supabase URL and anon key
npm install
npm run dev
```

Database setup: run `supabase/schema.sql` in the Supabase SQL editor.

Live: https://undo-toronto.vercel.app (Vercel deploys every push to `main`).
