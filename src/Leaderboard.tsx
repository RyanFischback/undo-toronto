import { useMemo, type JSX } from 'react'
import type { CityEvent } from './supabase'
import { HP } from './useCity'
import './leaderboard.css'

const ROW = 22 // px; must match --lb-row in leaderboard.css
const TOP = 5

type Wrecker = { id: string; name: string; count: number; hits: number; reachedAt: number }

/** Rank players by buildings toppled (the final hit) since the last Rewind, then by hits landed. Ties go to whoever got there first. */
function rankRound(events: CityEvent[]): Wrecker[] {
  let start = 0
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].kind === 'rewind') { start = i + 1; break }
  }
  const onBlock = new Map<number, number>()
  const toppled = new Map<string, number>()
  const hits = new Map<string, number>()
  const reached = new Map<string, number>()
  const names = new Map<string, string>()
  for (let i = start; i < events.length; i++) {
    const e = events[i]
    if (!e.client_id) continue
    const name = e.name?.trim()
    if (name) names.set(e.client_id, name)
    if (e.kind !== 'demolish' || e.block == null || !HP.has(e.block)) continue
    const n = (onBlock.get(e.block) ?? 0) + 1
    onBlock.set(e.block, n)
    if (n > (HP.get(e.block) ?? 1)) continue
    hits.set(e.client_id, (hits.get(e.client_id) ?? 0) + 1)
    if (n === HP.get(e.block)) {
      toppled.set(e.client_id, (toppled.get(e.client_id) ?? 0) + 1)
      reached.set(e.client_id, e.id)
    } else if (!reached.has(e.client_id)) reached.set(e.client_id, e.id)
  }
  return [...hits.keys()]
    .map((id) => ({ id, name: names.get(id) ?? 'Someone', count: toppled.get(id) ?? 0, hits: hits.get(id) ?? 0, reachedAt: reached.get(id)! }))
    .sort((a, b) => b.count - a.count || b.hits - a.hits || a.reachedAt - b.reachedAt)
}

/** Top wreckers since the last Rewind. `events` is the client's event list in id order (may include older rounds); `me` is this browser's client_id. */
export function Leaderboard({ events, me }: { events: CityEvent[]; me: string }): JSX.Element {
  const ranked = useMemo(() => rankRound(events), [events])
  const myIndex = ranked.findIndex((w) => w.id === me)
  const rows = ranked.slice(0, TOP)
  const mine = myIndex >= TOP ? ranked[myIndex] : null

  return (
    <section className="leaderboard" aria-label="Top wreckers this round">
      <div className="lb-head">
        <span>Top wreckers</span>
        <span>This round</span>
      </div>
      <ol className="lb-rows">
        {ranked.length === 0 && <li className="lb-empty">No wreckers yet. Tap a block.</li>}
        {rows.map((w, i) => {
          const isMe = w.id === me
          return (
            <li
              key={w.id}
              className={`lb-row${i === 0 ? ' lb-first' : ''}${isMe ? ' lb-me' : ''}`}
              style={{ transform: `translateY(${i * ROW}px)` }}
            >
              <span className="lb-rank">{i === 0 ? <span role="img" aria-label="1st">👑</span> : i + 1}</span>
              <span className="lb-name">{isMe && w.name === 'Someone' ? 'You' : w.name}</span>
              <b key={w.count} className="lb-count">{w.count}</b>
            </li>
          )
        })}
        {mine && (
          <li
            key={mine.id}
            className="lb-row lb-me lb-you"
            style={{ transform: `translateY(${TOP * ROW}px)` }}
            aria-label={`You, rank ${myIndex + 1}: ${mine.count}`}
          >
            <span className="lb-rank">…</span>
            <span className="lb-name">you:</span>
            <b key={mine.count} className="lb-count">{mine.count}</b>
          </li>
        )}
      </ol>
    </section>
  )
}
