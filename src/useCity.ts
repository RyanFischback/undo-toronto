import { useCallback, useEffect, useRef, useState } from 'react'
import { BLOCKS } from './city'
import { supabase, type CityEvent } from './supabase'

// One random id per browser. The database uses it for per-person timeouts.
export const CLIENT_ID = (() => {
  const key = 'undo-toronto-client'
  let id = localStorage.getItem(key)
  if (!id) {
    id = crypto.randomUUID().replace(/-/g, '').slice(0, 20)
    localStorage.setItem(key, id)
  }
  return id
})()

export const nameOf = (block: number | null) => BLOCKS.find((b) => b.id === block)?.name ?? 'a block'

/** Replay: the city is whatever the events since the last rewind say it is. */
// The database accepts any block number; only real, non-lake blocks count.
const REAL = new Set(BLOCKS.filter((b) => b.style !== 'lake').map((b) => b.id))
const isDemolish = (e: CityEvent): e is CityEvent & { block: number } =>
  e.kind === 'demolish' && e.block !== null && REAL.has(e.block)

export function replay(events: CityEvent[]): Set<number> {
  const down = new Set<number>()
  for (const e of events) {
    if (e.kind === 'rewind') down.clear()
    else if (isDemolish(e)) down.add(e.block)
  }
  return down
}

/** Blocks demolished since the previous rewind, newest first: the order Rewind rebuilds them in. */
export function rebuildOrder(events: CityEvent[]): number[] {
  const out: number[] = []
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e.kind === 'rewind') break
    if (isDemolish(e) && !out.includes(e.block)) out.push(e.block)
  }
  return out
}

/** Parses the database's `rate_limited:<seconds>` error. */
export function cooldownSeconds(message: string): number | null {
  const m = message.match(/rate_limited:(\d+)/)
  return m ? Number(m[1]) : null
}

const REWIND_MS = 2600

export function useCity() {
  const [events, setEvents] = useState<CityEvent[]>([])
  const [shown, setShown] = useState<Set<number>>(new Set())
  const [rewinding, setRewinding] = useState(false)
  const [people, setPeople] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const [ready, setReady] = useState(false)
  /** The latest demolition by someone else, so the page can ping that block. */
  const [othersHit, setOthersHit] = useState<{ id: number; block: number } | null>(null)
  /** When the current Rewind animation began and how long it runs. */
  const [rewindRun, setRewindRun] = useState<{ at: number; ms: number } | null>(null)

  const eventsRef = useRef<CityEvent[]>([])
  const rewindingRef = useRef(false)

  /** Animate blocks rising one by one, newest demolition first, then settle on the replayed truth. */
  const playRewind = useCallback((order: number[]) => {
    rewindingRef.current = true
    setRewinding(true)
    const step = order.length ? Math.min(260, REWIND_MS / order.length) : 0
    setRewindRun({ at: Date.now(), ms: 500 + order.length * step })
    order.forEach((block, i) => {
      setTimeout(() => setShown((s) => { const n = new Set(s); n.delete(block); return n }), 300 + i * step)
    })
    setTimeout(() => {
      rewindingRef.current = false
      setRewinding(false)
      setShown(replay(eventsRef.current))
    }, 500 + order.length * step)
  }, [])

  const ingest = useCallback(
    (e: CityEvent) => {
      if (e.kind === 'demolish' && !isDemolish(e)) return
      if (eventsRef.current.some((x) => x.id === e.id)) return
      const before = eventsRef.current
      const next = [...before, e].sort((a, b) => a.id - b.id)
      eventsRef.current = next
      setEvents(next)
      if (e.kind === 'demolish') {
        if (e.client_id !== CLIENT_ID) setOthersHit({ id: e.id, block: e.block as number })
        if (!rewindingRef.current) setShown((s) => new Set(s).add(e.block as number))
      } else if (e.kind === 'rewind') {
        playRewind(rebuildOrder(before))
      }
    },
    [playRewind],
  )

  useEffect(() => {
    if (!supabase) return
    const db = supabase
    let live = true // ignore callbacks from a channel we already tore down
    // Subscribe first, then load history, so no event can fall in the gap.
    const channel = db
      .channel('city', { config: { presence: { key: CLIENT_ID } } })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events' }, (p) => ingest(p.new as CityEvent))
      .on('presence', { event: 'sync' }, () => setPeople(Math.max(1, Object.keys(channel.presenceState()).length)))
      .subscribe(async (status) => {
        if (!live) return
        if (status === 'SUBSCRIBED') {
          channel.track({ at: Date.now() })
          // Only events since the last rewind matter: find it, then load everything after it.
          const last = await db.from('events').select('*').eq('kind', 'rewind').order('id', { ascending: false }).limit(1)
          if (last.error) return setError(`Couldn't load the city: ${last.error.message}`)
          const since = (last.data as CityEvent[])[0]
          const { data, error } = await db
            .from('events')
            .select('*')
            .eq('kind', 'demolish')
            .gt('id', since?.id ?? 0)
            .order('id', { ascending: true })
            .limit(5000)
          if (error) return setError(`Couldn't load the city: ${error.message}`)
          if (!live) return
          const history = since ? [since, ...(data as CityEvent[])] : (data as CityEvent[])
          const merged = [...history, ...eventsRef.current.filter((e) => !history.some((h) => h.id === e.id))].sort((a, b) => a.id - b.id)
          eventsRef.current = merged
          setEvents(merged)
          setShown(replay(merged))
          setReady(true)
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Live updates disconnected. Refresh to reconnect.')
        }
      })
    return () => {
      live = false
      db.removeChannel(channel)
    }
  }, [ingest])

  const write = useCallback(async (kind: 'demolish' | 'rewind', block: number | null) => {
    if (!supabase) return false
    const { error } = await supabase.from('events').insert({ kind, block, client_id: CLIENT_ID })
    if (!error) return true
    const secs = cooldownSeconds(error.message)
    if (secs !== null) setCooldownUntil(Date.now() + secs * 1000)
    else setError(`Couldn't save that: ${error.message}`)
    return false
  }, [])

  const demolish = useCallback(
    async (block: number) => {
      if (rewindingRef.current) return
      setShown((s) => new Set(s).add(block)) // optimistic
      const ok = await write('demolish', block)
      if (!ok) setShown(replay(eventsRef.current))
    },
    [write],
  )

  const rewind = useCallback(async () => {
    if (rewindingRef.current) return
    await write('rewind', null)
  }, [write])

  return { events, shown, rewinding, othersHit, rewindRun, people, error, cooldownUntil, ready, demolish, rewind, playRewind, setShown }
}
