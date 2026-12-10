import type { JSX } from 'react'
import { BLOCKS } from './city'
import { footprint, poly, up } from './iso'
import type { CityEvent } from './supabase'
import { HP } from './useCity'
import './turf.css'

// Turf: two teams, and every building you bring down takes your team's colour.

export type Team = 'blue' | 'red'

export const TEAM_COLOR: Record<Team, string> = { blue: '#3b82f6', red: '#ef4444' }
const TEAM_NAME: Record<Team, string> = { blue: 'Blue', red: 'Red' }

/** Stable team from a client id (FNV-1a hash, so every screen agrees). */
export function teamOf(clientId: string): Team {
  let h = 0x811c9dc5
  for (let i = 0; i < clientId.length; i++) h = Math.imul(h ^ clientId.charCodeAt(i), 0x01000193)
  return (h >>> 0) % 2 === 0 ? 'blue' : 'red'
}

type Score = { blue: number; red: number; owner: Map<number, Team> }

/**
 * Turf in a stretch of history: events with fromId < id < toId. Each building that fell belongs to the
 * team of whoever landed its final hit, worth its HP. Call it before useCity trims older history.
 */
export function scoreBetween(events: CityEvent[], fromId: number, toId: number): Score {
  const hits = new Map<number, number>()
  const owner = new Map<number, Team>()
  for (const e of events) {
    if (e.id <= fromId || e.id >= toId || e.kind !== 'demolish' || e.block === null || !HP.has(e.block)) continue
    const n = (hits.get(e.block) ?? 0) + 1
    hits.set(e.block, n)
    if (n === HP.get(e.block) && e.client_id) owner.set(e.block, teamOf(e.client_id))
  }
  const score = { blue: 0, red: 0, owner }
  for (const [block, team] of owner) score[team] += HP.get(block) ?? 0
  return score
}

const lastRewindBefore = (events: CityEvent[], id: number) =>
  events.reduce((m, e) => (e.kind === 'rewind' && e.id < id && e.id > m ? e.id : m), -Infinity)

/** Turf since the last rewind. */
export function turfScore(events: CityEvent[]): Score {
  return scoreBetween(events, lastRewindBefore(events, Infinity), Infinity)
}

/**
 * Who took the city in the round the latest rewind ended (the history before it). Null when there was
 * no rewind, or nothing fell. useCity's events start at the last rewind, so this needs the untrimmed
 * history; otherwise use scoreBetween before trimming.
 */
export function turfWinner(events: CityEvent[]): Team | 'tie' | null {
  const end = lastRewindBefore(events, Infinity)
  if (end === -Infinity) return null
  const { blue, red } = scoreBetween(events, lastRewindBefore(events, end), end)
  if (!blue && !red) return null
  return blue === red ? 'tie' : blue > red ? 'blue' : 'red'
}

/** A slim bar: which team you're on, and how the city is split. */
export function TurfBar({ events, me }: { events: CityEvent[]; me: string }): JSX.Element {
  const mine = teamOf(me)
  const { blue, red } = turfScore(events)
  const total = blue + red
  const b = total ? blue / total : 0.5
  return (
    <div className="turfbar">
      <span className={`turfbar-you turfbar-${mine}`}>You're {TEAM_NAME[mine]}</span>
      <div
        className={`turfbar-meter${total ? '' : ' turfbar-empty'}`}
        role="img"
        aria-label={`Turf: Blue ${blue}, Red ${red}`}
      >
        <span className="turfbar-fill turfbar-fill-blue" style={{ transform: `scaleX(${b})` }} />
        <span className="turfbar-fill turfbar-fill-red" style={{ transform: `scaleX(${1 - b})` }} />
        <span className="turfbar-num turfbar-num-blue">Blue {blue}</span>
        <span className="turfbar-num turfbar-num-red">Red {red}</span>
      </div>
    </div>
  )
}

const LOTS = new Map(BLOCKS.map((b) => [b.id, b]))
const RUBBLE_H = 6 // matches the rubble slab in Skyline.tsx

/** For City's top overlay slot: tints each felled lot's rubble with its owner's colour. */
export function TurfTint({ owner }: { owner: ReadonlyMap<number, Team> }): JSX.Element {
  return (
    <g className="turftint" pointerEvents="none" aria-hidden="true">
      <defs>
        <filter id="turf-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      {[...owner].map(([id, team]) => {
        const b = LOTS.get(id)
        if (!b) return null
        const f = footprint(b.col, b.row, 0.18)
        // Outline of the rubble slab: its base on the near side, its top on the far side.
        const pts = poly([f.w, f.s, f.e, up(f.e, RUBBLE_H), up(f.n, RUBBLE_H), up(f.w, RUBBLE_H)])
        return (
          <g key={id} className="turftint-lot">
            <polygon points={pts} fill={TEAM_COLOR[team]} opacity={0.55} filter="url(#turf-glow)" />
            <polygon points={pts} fill={TEAM_COLOR[team]} fillOpacity={0.45} stroke={TEAM_COLOR[team]} strokeOpacity={0.8} strokeWidth={1} />
          </g>
        )
      })}
    </g>
  )
}
