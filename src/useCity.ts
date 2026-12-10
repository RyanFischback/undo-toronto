import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BLOCKS } from './city'
import { supabase, type CityEvent } from './supabase'
import { noteServerTime } from './serverClock'

// One random id per browser. The database uses it (salted with your IP) for per-person timeouts.
export const CLIENT_ID = (() => {
  const key = 'undo-toronto-client'
  try {
    let id = localStorage.getItem(key)
    if (!id) {
      id = crypto.randomUUID().replace(/-/g, '').slice(0, 20)
      localStorage.setItem(key, id)
    }
    return id
  } catch {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20)
  }
})()

export const nameOf = (block: number | null) => BLOCKS.find((b) => b.id === block)?.name ?? 'a block'

/** Hits needed to bring each building down. Must match private.block_hp in supabase/batch.sql. */
export const HP: ReadonlyMap<number, number> = new Map(
  BLOCKS.filter((b) => b.style !== 'lake').map((b) => [b.id, Math.max(1, 1 + Math.round(b.height * 11))]),
)

const isHit = (e: CityEvent): e is CityEvent & { block: number } =>
  e.kind === 'demolish' && e.block !== null && HP.has(e.block)

/** Only events since the last rewind matter. Keeps that rewind so history can show it. */
function sinceLastRewind(events: CityEvent[]): CityEvent[] {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].kind === 'rewind') return events.slice(i)
  return events
}

/** Replay: hits per block since the last rewind, plus my own taps still in flight. */
export function replay(events: CityEvent[], pending: ReadonlyMap<number, number> = new Map()) {
  const hits = new Map<number, number>(pending)
  for (const e of sinceLastRewind(events)) if (isHit(e)) hits.set(e.block, (hits.get(e.block) ?? 0) + 1)
  const down = new Set<number>()
  const damage = new Map<number, number>()
  for (const [block, n] of hits) {
    const hp = HP.get(block) ?? 1
    if (n >= hp) down.add(block)
    else damage.set(block, n / hp)
  }
  return { down, damage, hits }
}

/** Blocks that fell since the previous rewind, most recently felled first: the order Rewind raises them. */
function rebuildOrder(events: CityEvent[]): number[] {
  const { down } = replay(events)
  const lastHit = new Map<number, number>()
  for (const e of sinceLastRewind(events)) if (isHit(e)) lastHit.set(e.block, e.id)
  return [...down].sort((a, b) => (lastHit.get(b) ?? 0) - (lastHit.get(a) ?? 0))
}

/** Parses the database's `rate_limited:<seconds>` error. */
export function cooldownSeconds(message: string): number | null {
  const m = message.match(/rate_limited:(\d+)/)
  return m ? Number(m[1]) : null
}

export type Hit = { id: number; block: number; name: string; felled: boolean }
export type Cooldown = { until: number; what: 'demolish' | 'rewind' }

const REWIND_MS = 2600
const COUNTDOWN_MS = 1500 // "3·2·1, hold your phone up!" before the city rebuilds
const MAX_SENDS_PER_SEC = 3
const RESYNC_MS = 60_000

/** Adds events (deduped by id), keeps id order, and drops everything before the last rewind. */
function merge(current: CityEvent[], incoming: CityEvent[]): CityEvent[] {
  const seen = new Set(current.map((e) => e.id))
  const fresh = incoming.filter((e) => !seen.has(e.id) && e.kind !== 'ping' && e.kind !== 'react')
  if (!fresh.length) return current
  const all = [...current, ...fresh].sort((a, b) => a.id - b.id)
  return sinceLastRewind(all)
}

/** `onRows` sees every new row as it arrives (ticks and our own inserts), before trimming. */
export function useCity(name: string, onRows?: (rows: CityEvent[]) => void) {
  const [events, setEvents] = useState<CityEvent[]>([])
  const [pending, setPending] = useState<ReadonlyMap<number, number>>(new Map())
  const [anim, setAnim] = useState<Set<number> | null>(null) // blocks shown down while Rewind animates
  const [people, setPeople] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState<Cooldown | null>(null)
  const [ready, setReady] = useState(false)
  const [sendingRewind, setSendingRewind] = useState(false)
  /** Other people's hits from the latest batch, so the page can play them as notes. */
  const [othersBatch, setOthersBatch] = useState<{ id: number; blocks: number[] } | null>(null)
  /** The latest hit by someone else, so the page can ping that block. */
  const [othersHit, setOthersHit] = useState<Hit | null>(null)
  /** The latest emoji reaction from anyone. */
  const [reaction, setReaction] = useState<{ id: number; emoji: number; mine: boolean } | null>(null)
  /** When the current Rewind animation began and how long it runs. */
  const [rewindRun, setRewindRun] = useState<{ at: number; ms: number } | null>(null)
  /** When the pre-Rewind countdown began; null when none is running. */
  const [countdownAt, setCountdownAt] = useState<number | null>(null)

  const eventsRef = useRef<CityEvent[]>([])
  const pendingRef = useRef(pending)
  const nameRef = useRef(name)
  const onRowsRef = useRef(onRows)
  const animRef = useRef(anim)
  const timers = useRef<number[]>([])
  const sends = useRef<number[]>([])
  useEffect(() => {
    nameRef.current = name
    onRowsRef.current = onRows
    pendingRef.current = pending
    animRef.current = anim
  })

  const truth = useMemo(() => replay(events, pending), [events, pending])
  const shown = anim ?? truth.down
  const rewinding = anim !== null

  /** Animate blocks rising one by one, most recently felled first, then show the replayed truth. */
  const playRewind = useCallback((order: number[]) => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    const step = order.length ? Math.min(260, REWIND_MS / order.length) : 0
    const ms = 500 + order.length * step
    setRewindRun({ at: Date.now(), ms })
    setAnim(new Set(order))
    animRef.current = new Set(order)
    order.forEach((block, i) => {
      timers.current.push(window.setTimeout(() => setAnim((s) => {
        if (!s) return s
        const n = new Set(s)
        n.delete(block)
        return n
      }), 300 + i * step))
    })
    timers.current.push(window.setTimeout(() => { animRef.current = null; setAnim(null) }, ms))
  }, [])

  /** Takes new rows (from a tick, a fetch, or our own insert) and reacts to what they mean. */
  const ingest = useCallback((rows: CityEvent[], live: boolean) => {
    onRowsRef.current?.(rows)
    const before = eventsRef.current
    if (live) {
      for (const r of rows) {
        if (r.kind === 'react' && r.block !== null && r.client_id !== CLIENT_ID) {
          setReaction({ id: r.id, emoji: r.block, mine: false })
        }
      }
    }
    const next = merge(before, rows)
    if (next === before) return
    eventsRef.current = next
    setEvents(next)
    if (!live) return
    const known = new Set(before.map((b) => b.id))
    const added = rows.filter((r) => !known.has(r.id))
    const rewind = [...added].reverse().find((e) => e.kind === 'rewind')
    if (rewind) {
      const prior = [...before, ...added.filter((e) => e.id < rewind.id)].sort((a, b) => a.id - b.id)
      const order = rebuildOrder(prior)
      // Freeze the city as it was and count down together, then rebuild.
      timers.current.forEach(clearTimeout)
      timers.current = []
      animRef.current = new Set(order)
      setAnim(new Set(order))
      setCountdownAt(Date.now())
      timers.current.push(window.setTimeout(() => { setCountdownAt(null); playRewind(order) }, COUNTDOWN_MS))
      return
    }
    const theirs = added.filter((e) => isHit(e) && e.client_id !== CLIENT_ID)
    const last = theirs[theirs.length - 1]
    if (last) setOthersBatch({ id: last.id, blocks: theirs.map((e) => e.block as number) })
    if (last && last.block !== null) {
      const felled = replay(next).down.has(last.block) && !replay(before).down.has(last.block)
      setOthersHit({ id: last.id, block: last.block, name: last.name || 'Someone', felled })
    }
  }, [playRewind])

  /** Full load: the last rewind and every event after it (bounded by the hit points in the city). */
  const load = useCallback(async () => {
    if (!supabase) return
    const last = await supabase.from('events').select('*').eq('kind', 'rewind').order('id', { ascending: false }).limit(1)
    if (last.error) return setError(`Couldn't load the city: ${last.error.message}`)
    const since = (last.data as CityEvent[])[0]
    const { data, error } = await supabase
      .from('events').select('*').in('kind', ['demolish', 'rewind'])
      .gte('id', since?.id ?? 0).order('id', { ascending: true }).limit(1000)
    if (error) return setError(`Couldn't load the city: ${error.message}`)
    const rows = data as CityEvent[]
    // Replace, keeping anything newer that arrived while we were fetching.
    const newest = rows.length ? rows[rows.length - 1].id : 0
    const merged = merge(sinceLastRewind(rows), eventsRef.current.filter((e) => e.id > newest))
    eventsRef.current = merged
    setEvents(merged)
    setReady(true)
  }, [])

  useEffect(() => {
    if (!supabase) return
    const db = supabase
    let live = true
    let paused = 0
    // One update per second for the whole city (see supabase/batch.sql), plus presence for the count.
    const channel = db
      .channel('city-live', { config: { private: true, presence: { key: CLIENT_ID } } })
      .on('broadcast', { event: 'tick' }, (msg) => {
        const rows = (msg.payload as { events?: CityEvent[] } | undefined)?.events
        if (live && Array.isArray(rows)) ingest(rows, true)
      })
      .on('presence', { event: 'sync' }, () => setPeople(Math.max(1, Object.keys(channel.presenceState()).length)))
      .subscribe((status) => {
        if (!live) return
        if (status === 'SUBSCRIBED') {
          clearTimeout(paused)
          setError(null)
          channel.track({ at: Date.now() })
          load()
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          // Quick reconnects are normal; only say so if it lasts.
          clearTimeout(paused)
          paused = window.setTimeout(() => { if (live) setError('Live updates paused. Reconnecting…') }, 3000)
        }
      })
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    const resync = window.setInterval(load, RESYNC_MS)
    const pendingTimers = timers.current
    return () => {
      live = false
      clearTimeout(paused)
      pendingTimers.forEach(clearTimeout)
      clearInterval(resync)
      document.removeEventListener('visibilitychange', onVisible)
      db.removeChannel(channel)
    }
  }, [ingest, load])

  // Errors that aren't about the connection clear themselves.
  useEffect(() => {
    if (!error || error.startsWith('Live updates')) return
    const t = setTimeout(() => setError(null), 4000)
    return () => clearTimeout(t)
  }, [error])

  const insert = useCallback(async (kind: CityEvent['kind'], block: number | null) => {
    if (!supabase) return null
    const sentAt = Date.now()
    const { data, error } = await supabase
      .from('events').insert({ kind, block, client_id: CLIENT_ID, name: nameRef.current || null }).select().single()
    if (!error) {
      noteServerTime(sentAt, Date.now(), (data as CityEvent).created_at)
      return data as CityEvent
    }
    const secs = cooldownSeconds(error.message)
    if (secs !== null) setCooldown({ until: Date.now() + secs * 1000, what: kind === 'rewind' ? 'rewind' : 'demolish' })
    else if (!/already_down|nothing_to_rewind/.test(error.message)) setError(`Couldn't save that: ${error.message}`)
    return null
  }, [])

  const bump = useCallback((block: number, by: number) => {
    setPending((p) => {
      const n = new Map(p)
      const v = (n.get(block) ?? 0) + by
      if (v > 0) n.set(block, v)
      else n.delete(block)
      pendingRef.current = n
      return n
    })
  }, [])

  /**
   * One hit on a block. Returns whether it was sent and whether it (optimistically) brings the
   * building down, so the page can play the right effect. Taps beyond 3 a second only wobble.
   */
  const demolish = useCallback((block: number): { sent: boolean; fells: boolean } => {
    if (animRef.current !== null || !HP.has(block)) return { sent: false, fells: false }
    const now = Date.now()
    sends.current = sends.current.filter((t) => now - t < 1000)
    if (sends.current.length >= MAX_SENDS_PER_SEC) return { sent: false, fells: false }
    const current = replay(eventsRef.current, pendingRef.current)
    if (current.down.has(block)) return { sent: false, fells: false }
    sends.current.push(now)
    const fells = (current.hits.get(block) ?? 0) + 1 >= (HP.get(block) ?? 1)
    bump(block, 1)
    insert('demolish', block).then((row) => {
      if (row) ingest([row], false)
      bump(block, -1)
    })
    return { sent: true, fells }
  }, [bump, ingest, insert])

  const rewind = useCallback(async () => {
    if (animRef.current !== null || sendingRewind) return
    setSendingRewind(true)
    const row = await insert('rewind', null)
    setSendingRewind(false)
    if (row) ingest([row], true)
  }, [sendingRewind, ingest, insert])

  // Your own reactions show at once (negative ids never clash with database ids); the batch skips them.
  const localReact = useRef(0)
  const react = useCallback((emoji: number) => {
    setReaction({ id: --localReact.current, emoji, mine: true })
    insert('react', emoji)
  }, [insert])

  return {
    events, shown, damage: truth.damage, hits: truth.hits, rewinding, sendingRewind, othersHit, othersBatch, reaction, rewindRun, countdownAt,
    people, error, cooldown, ready, demolish, rewind, react,
  }
}
