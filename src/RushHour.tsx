import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { audio } from './fx'
import { serverNow } from './serverClock'
import { supabase, type CityEvent } from './supabase'
import './rush.css'

// Rush Hour: at every 5-minute mark on the server clock, a 10 s siren, then 45 s where the whole room
// demolishes together, then the score for 3 s. Every phone works out the same timing from serverNow().

const PERIOD_MS = 300_000
const LEAD_MS = 10_000
const ROUND_MS = 45_000
const OVER_MS = 3_000
const MIN_PEOPLE = 5 // a smaller room would feel empty
const TICK_MS = 250
const IDLE_RECHECK_MS = 60_000 // the server clock estimate can shift, so re-aim the idle timeout this often
const SETTLE_MS = 1_500 // hits reach us up to ~1 s late; the final count waits for them
const JOIN_SLACK_MS = 1_000 // open within this of the round's start and every hit still reaches feed()

type Phase = 'idle' | 'lead' | 'round' | 'over'
/** `cycle` is the 5-minute slot of the current (or, when idle, the next) Rush Hour. `left` is whole seconds. */
type Clock = { phase: Phase; cycle: number; endsAt: number; left: number }
/**
 * Hits in one round: `base` rows before `cut` (from a count query, for a phone that joined late; null
 * until it returns), plus the ids fed to us at or after `cut`. The two never overlap.
 */
type Track = { cycle: number; cut: number; base: number | null; ids: Set<number> } // ids: copied, never mutated, once in state

const roundStart = (cycle: number) => cycle * PERIOD_MS + LEAD_MS
const roundEnd = (cycle: number) => roundStart(cycle) + ROUND_MS

function clockAt(t: number): Clock {
  const cycle = Math.floor(t / PERIOD_MS)
  const into = t - cycle * PERIOD_MS
  const at = (phase: Phase, c: number, endsAt: number): Clock => ({ phase, cycle: c, endsAt, left: Math.ceil((endsAt - t) / 1000) })
  if (into < LEAD_MS) return at('lead', cycle, roundStart(cycle))
  if (into < LEAD_MS + ROUND_MS) return at('round', cycle, roundEnd(cycle))
  if (into < LEAD_MS + ROUND_MS + OVER_MS) return at('over', cycle, roundEnd(cycle) + OVER_MS)
  return at('idle', cycle + 1, (cycle + 1) * PERIOD_MS)
}

const sameClock = (a: Clock, b: Clock) => a.phase === b.phase && a.cycle === b.cycle && a.left === b.left

function open(cycle: number, now: number): Track {
  const early = now < roundStart(cycle) + JOIN_SLACK_MS
  return early
    ? { cycle, cut: roundStart(cycle), base: 0, ids: new Set() }
    : { cycle, cut: Math.min(now, roundEnd(cycle)), base: null, ids: new Set() }
}

/** Read-only: demolish rows created in [from, to) on the server clock. Null on failure. */
async function countHits(from: number, to: number): Promise<number | null> {
  if (!supabase) return null
  const { count, error } = await supabase
    .from('events').select('id', { count: 'exact', head: true }).eq('kind', 'demolish')
    .gte('created_at', new Date(from).toISOString()).lt('created_at', new Date(to).toISOString())
  return error ? null : count
}

/** A soft two-tone siren (hi-lo, two cycles, ~1.4 s). Silent when muted or locked. */
function siren(): void {
  const a = audio()
  if (!a) return
  try {
    const { ctx, out } = a
    const t0 = ctx.currentTime + 0.02
    const step = 0.34
    const end = t0 + 4 * step
    const osc = new OscillatorNode(ctx, { type: 'triangle', frequency: 740 })
    for (let i = 0; i < 4; i++) osc.frequency.setTargetAtTime(i % 2 ? 587 : 740, t0 + i * step, 0.02)
    const g = new GainNode(ctx, { gain: 0.0001 })
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(0.08, t0 + 0.08)
    g.gain.setValueAtTime(0.08, end - 0.15)
    g.gain.exponentialRampToValueAtTime(0.0001, end)
    osc.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1800 })).connect(g).connect(out)
    osc.start(t0)
    osc.stop(end + 0.05)
  } catch { /* no sound on this browser */ }
}

/**
 * The shared Rush Hour clock. `feed` takes every incoming batch of rows (ticks and own inserts) and counts
 * demolish rows inside the round window, deduped by id. Stays idle unless `people >= 5` when it starts;
 * once a Rush Hour shows, it runs to the end.
 */
export function useRushHour(people: number): {
  phase: Phase; endsAt: number; tally: number; last: number | null; feed: (rows: CityEvent[]) => void
} {
  const [clock, setClock] = useState(() => clockAt(serverNow()))
  const [on, setOn] = useState<number | null>(null) // the cycle that's showing
  const [track, setTrack] = useState<Track | null>(null)
  const [counts, setCounts] = useState<ReadonlyMap<number, number>>(new Map()) // settled round totals by cycle
  const asked = useRef(new Set<string>())

  if (clock.phase !== 'idle' && people >= MIN_PEOPLE && on !== clock.cycle) setOn(clock.cycle)
  const phase: Phase = clock.phase !== 'idle' && on === clock.cycle ? clock.phase : 'idle'
  const { cycle, endsAt } = clock
  // Start counting at the lead-in (or as soon as we notice a round under way).
  if (clock.phase !== 'idle' && (!track || track.cycle < cycle)) setTrack(open(cycle, serverNow()))

  // One 250 ms interval while showing; otherwise a timeout to the next phase change (the next lead-in).
  useEffect(() => {
    const update = () => setClock((prev) => {
      const next = clockAt(serverNow())
      return sameClock(prev, next) ? prev : next
    })
    if (phase !== 'idle') {
      const id = window.setInterval(update, TICK_MS)
      return () => clearInterval(id)
    }
    let id = 0
    const aim = () => {
      const wait = Math.min(Math.max(endsAt - serverNow(), 0) + 30, IDLE_RECHECK_MS)
      id = window.setTimeout(() => { update(); aim() }, wait)
    }
    aim()
    return () => clearTimeout(id)
  }, [phase, endsAt])

  const feed = useCallback((rows: CityEvent[]) => {
    const hits = rows
      .filter((r) => r.kind === 'demolish')
      .map((r) => ({ id: r.id, t: Date.parse(r.created_at) }))
      .filter((h) => Number.isFinite(h.t))
    if (!hits.length) return
    setTrack((prev) => {
      let tr = prev
      let copied = false
      for (const { id, t } of hits) {
        const c = Math.floor((t - LEAD_MS) / PERIOD_MS) // the only round that could hold time t
        if (t >= roundEnd(c)) continue
        if (!tr || c > tr.cycle) { tr = open(c, serverNow()); copied = false }
        if (c !== tr.cycle || t < tr.cut || tr.ids.has(id)) continue
        if (!copied) { tr = { ...tr, ids: new Set(tr.ids) }; copied = true }
        tr.ids.add(id)
      }
      return tr
    })
  }, [])

  /** Runs `query` once per key; a failure frees the key so a later change can retry. */
  const once = useCallback((key: string, query: () => Promise<boolean>) => {
    if (asked.current.has(key)) return
    asked.current.add(key)
    query().then((ok) => { if (!ok) asked.current.delete(key) })
  }, [])

  const settle = useCallback((c: number) => once(`total:${c}`, async () => {
    const n = await countHits(roundStart(c), roundEnd(c))
    if (n !== null) setCounts((m) => new Map(m).set(c, n))
    return n !== null
  }), [once])

  // Last Rush Hour's total, when we don't have it yet (on load, or after a round we didn't show).
  useEffect(() => {
    if (phase !== 'idle' && !counts.has(cycle - 1)) settle(cycle - 1)
  }, [phase, cycle, counts, settle])

  // Joined late: count the hits before we started listening.
  useEffect(() => {
    if (phase === 'idle' || !track || track.cycle !== cycle || track.base !== null) return
    const { cut } = track
    once(`base:${cycle}`, async () => {
      const n = await countHits(roundStart(cycle), cut)
      setTrack((t) => (t && t.cycle === cycle && t.base === null ? { ...t, base: n ?? 0 } : t))
      return true
    })
  }, [phase, cycle, track, once])

  // Once late hits have landed, take the database's total: it fixes anything this phone missed,
  // and every phone then compares against the same "last" next time.
  useEffect(() => {
    if (phase !== 'over') return
    const id = window.setTimeout(() => settle(cycle), Math.max(0, roundEnd(cycle) + SETTLE_MS - serverNow()))
    return () => clearTimeout(id)
  }, [phase, cycle, settle])

  useEffect(() => { if (phase === 'lead') siren() }, [phase])

  const fed = track && track.cycle === cycle ? (track.base ?? 0) + track.ids.size : 0
  const tally = Math.max(fed, counts.get(cycle) ?? 0)
  return { phase, endsAt, tally, last: counts.get(cycle - 1) ?? null, feed }
}

// ---------- Drawing ----------

const hits = (n: number) => `${n} hit${n === 1 ? '' : 's'}`
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** How the round went against the last one, or '' when there's nothing to compare. */
function verdict(tally: number, last: number | null): string {
  if (!last) return ''
  return tally > last ? `+${tally - last} on last time!` : `record still ${last}`
}

/** Read once per phase by screen readers; the visible banner ticks every second and stays quiet. */
function announce(phase: Phase, tally: number, last: number | null): string {
  if (phase === 'lead') return 'Rush Hour in 10 seconds.'
  if (phase === 'round') return `Rush Hour! 45 seconds.${last ? ` Last Rush Hour: ${hits(last)}.` : ''}`
  if (phase === 'over') {
    const v = !last ? '' : tally > last ? ` ${tally - last} more than last time.` : ` Record still ${last}.`
    return `Rush Hour over. ${hits(tally)}.${v}`
  }
  return ''
}

/** Fixed banner + tint layer (z-index 17, pointer-events none, role=status for phase changes only). */
export function RushHourLayer({ rush }: { rush: ReturnType<typeof useRushHour> }): JSX.Element | null {
  const { phase, endsAt, tally, last } = rush
  const [said, setSaid] = useState<{ phase: Phase; text: string }>({ phase: 'idle', text: '' })
  if (said.phase !== phase) setSaid({ phase, text: announce(phase, tally, last) })

  // The hook re-renders us each second while a Rush Hour shows.
  const left = Math.max(0, Math.ceil((endsAt - serverNow()) / 1000))
  const urgent = phase === 'round' && left <= 10
  const status = <p className="rush-sr" role="status">{said.text}</p>
  if (phase === 'idle') return status

  const v = verdict(tally, last)
  return (
    <>
      <div className={`rush rush-${phase}${urgent ? ' rush-urgent' : ''}`} aria-hidden="true">
        <div className="rush-tint" />
        {phase === 'lead' && <><div className="rush-light rush-light-a" /><div className="rush-light rush-light-b" /></>}
        <div className="rush-top">
          <div key={phase} className="rush-banner">
            {phase === 'lead' && (
              <div className="rush-text">
                <strong className="rush-title">
                  Rush Hour in <b key={left} className="rush-num">{left}</b>
                </strong>
                <span className="rush-line">45 seconds. Everyone, all at once.</span>
              </div>
            )}
            {phase === 'round' && (
              <>
                <b key={urgent ? left : 'calm'} className="rush-timer">{mmss(left)}</b>
                <div className="rush-text">
                  <span className="rush-eyebrow">Rush Hour</span>
                  <span className="rush-line">
                    <b>{hits(tally)}</b>{last ? ` · last Rush Hour: ${last}` : ''}
                  </span>
                </div>
              </>
            )}
            {phase === 'over' && (
              <div className="rush-text">
                <span className="rush-eyebrow">Rush Hour over</span>
                <span className="rush-line">
                  <b>{hits(tally)}</b>{v && ` (${v})`}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
      {status}
    </>
  )
}
