import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { serverNow } from './serverClock'
import { supabase, type CityEvent } from './supabase'
import { CLIENT_ID } from './useCity'
import './tally.css'

// The day's tally: every hit and every Rewind since midnight in Toronto, shared by the whole room.
// A count query gives the total up to a cut; rows fed after the cut add to it. The two never overlap.

const ZONE = 'America/Toronto'
const MILESTONE = 1000
const RESYNC_MS = 120_000 // recount now and then: fixes rows that came in while we weren't listening
const IDLE_RECHECK_MS = 60_000 // the server clock estimate can shift, so re-aim the midnight timer this often

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

/** Toronto wall-clock time at instant `t`, read as if it were UTC. */
function wall(t: number): number {
  const p: Record<string, number> = {}
  for (const { type, value } of parts.formatToParts(t)) if (type !== 'literal') p[type] = Number(value)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}

/** The UTC instant of the most recent midnight in Toronto at or before `t` (DST-safe). */
function torontoMidnight(t: number): number {
  const w = wall(t)
  const day = w - (((w % 86_400_000) + 86_400_000) % 86_400_000) // 00:00 of Toronto's date, as UTC
  let guess = day - (w - Math.floor(t / 1000) * 1000) // apply the offset at t
  for (let i = 0; i < 2; i++) guess += day - wall(guess) // re-apply the offset at midnight itself
  return guess
}

/** The midnight after `midnight` (days are 23, 24 or 25 hours long). */
const nextMidnight = (midnight: number) => torontoMidnight(midnight + 30 * 3_600_000)

type Kind = 'demolish' | 'rewind'
type Milestone = { n: number; name: string; mine: boolean }
type Store = {
  day: number // today's midnight
  cut: number // the count query covers [day, cut); fed rows count from cut on
  base: { hits: number; rebuilds: number } | null
  fed: Map<number, { t: number; kind: Kind }> // rows at or after cut, by id
  query: number // the latest count query; older answers are dropped
}

const fresh = (day: number, base: Store['base'] = null): Store => ({ day, cut: day, base, fed: new Map(), query: 0 })

function totals(s: Store): { hits: number | null; rebuilds: number | null } {
  if (!s.base) return { hits: null, rebuilds: null }
  let hits = s.base.hits
  let rebuilds = s.base.rebuilds
  for (const r of s.fed.values()) if (r.kind === 'demolish') hits++; else rebuilds++
  return { hits, rebuilds }
}

/** Read-only: rows of `kind` created in [from, to). Null on failure. */
async function countKind(kind: Kind, from: number, to: number): Promise<number | null> {
  if (!supabase) return null
  const { count, error } = await supabase
    .from('events').select('id', { count: 'exact', head: true }).eq('kind', kind)
    .gte('created_at', new Date(from).toISOString()).lt('created_at', new Date(to).toISOString())
  return error ? null : count
}

/**
 * Counts since midnight Toronto time: hits = kind 'demolish', rebuilds = kind 'rewind'. Pass `feed` every
 * batch of rows useCity sees. `milestone` is the latest 1,000th hit of the day a fed row made (key on `n`).
 */
export function useTally(): {
  hits: number | null; rebuilds: number | null; milestone: Milestone | null; feed: (rows: CityEvent[]) => void
} {
  const store = useRef<Store>(fresh(torontoMidnight(serverNow())))
  const [view, setView] = useState<{ hits: number | null; rebuilds: number | null; milestone: Milestone | null }>(
    { hits: null, rebuilds: null, milestone: null },
  )

  const publish = useCallback((milestone?: Milestone | null) => {
    const t = totals(store.current)
    setView((v) => {
      const m = milestone === undefined ? v.milestone : milestone
      return v.hits === t.hits && v.rebuilds === t.rebuilds && v.milestone === m ? v : { ...t, milestone: m }
    })
  }, [])

  const recount = useCallback(async () => {
    const s = store.current
    const id = ++s.query
    const cut = Math.max(s.day, serverNow())
    const [hits, rebuilds] = await Promise.all([countKind('demolish', s.day, cut), countKind('rewind', s.day, cut)])
    if (store.current !== s || s.query !== id || hits === null || rebuilds === null) return
    s.base = { hits, rebuilds }
    s.cut = cut
    for (const [rid, r] of s.fed) if (r.t < cut) s.fed.delete(rid)
    publish()
  }, [publish])

  /** A new day: start at zero from midnight so the ribbon stays up, then ask the database. */
  const rollTo = useCallback((day: number) => {
    store.current = fresh(day, { hits: 0, rebuilds: 0 })
    publish(null)
    recount()
  }, [publish, recount])

  const checkDay = useCallback((t: number) => {
    const s = store.current
    if (t >= nextMidnight(s.day)) rollTo(torontoMidnight(t))
  }, [rollTo])

  const feed = useCallback((rows: CityEvent[]) => {
    const fedRows = rows
      .filter((r): r is CityEvent & { kind: Kind } => r.kind === 'demolish' || r.kind === 'rewind')
      .map((r) => ({ r, t: Date.parse(r.created_at) }))
      .filter(({ t }) => Number.isFinite(t))
      .sort((a, b) => a.r.id - b.r.id)
    if (!fedRows.length) return
    checkDay(Math.max(serverNow(), ...fedRows.map(({ t }) => t)))
    const s = store.current
    let hits = totals(s).hits
    let milestone: Milestone | undefined
    let changed = false
    for (const { r, t } of fedRows) {
      if (t < s.cut || s.fed.has(r.id)) continue // before midnight, already in the count, or seen
      s.fed.set(r.id, { t, kind: r.kind })
      changed = true
      if (r.kind !== 'demolish' || hits === null) continue
      hits++
      if (hits % MILESTONE === 0) {
        const mine = r.client_id === CLIENT_ID
        milestone = { n: hits, name: mine ? 'You' : r.name || 'Someone', mine }
      }
    }
    if (changed) publish(milestone)
  }, [checkDay, publish])

  // Count on mount, then now and then, and whenever the tab comes back.
  useEffect(() => {
    recount()
    const resync = window.setInterval(recount, RESYNC_MS)
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const before = store.current
      checkDay(serverNow())
      if (store.current === before) recount()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(resync)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [recount, checkDay])

  // Roll over at midnight even when nothing is happening.
  useEffect(() => {
    let id = 0
    const aim = () => {
      const wait = Math.min(Math.max(nextMidnight(store.current.day) - serverNow(), 0) + 50, IDLE_RECHECK_MS)
      id = window.setTimeout(() => { checkDay(serverNow()); aim() }, wait)
    }
    aim()
    return () => clearTimeout(id)
  }, [checkDay])

  return { ...view, feed }
}

// ---------- Drawing ----------

const fmt = (n: number) => n.toLocaleString('en-CA')

/** A number that pops a little when it changes (not on first show). */
function Num({ value }: { value: number }): JSX.Element {
  const [first] = useState(value)
  return <b key={value} className={value === first ? 'tally-num' : 'tally-num tally-pop'}>{fmt(value)}</b>
}

/** One slim line: "Toronto rebuilt 7× today · 9,970 hits". Nothing until both counts load. */
export function TallyRibbon({ tally }: { tally: ReturnType<typeof useTally> }): JSX.Element | null {
  const { hits, rebuilds } = tally
  if (hits === null || rebuilds === null) return null
  const noun = hits === 1 ? 'hit' : 'hits'
  const sentence = `Toronto rebuilt ${fmt(rebuilds)}× today · ${fmt(hits)} ${noun}`
  return (
    <p className="tally" role="img" aria-label={sentence.replace(' · ', ', ').replace('×', ' times')}>
      <span aria-hidden="true">
        Toronto rebuilt <Num value={rebuilds} />× today<span className="tally-dot"> · </span>
        <Num value={hits} /> {noun}
      </span>
    </p>
  )
}
