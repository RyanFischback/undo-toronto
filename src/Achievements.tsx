import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import { BLOCKS } from './city'
import { HP } from './useCity'
import type { CityEvent } from './supabase'
import './achievements.css'

type Badge = { icon: string; title: string; line: string }

const BADGES = {
  firstSwing: { icon: '🔨', title: 'First Swing', line: 'Your first hit on the city' },
  toppler: { icon: '🏗️', title: 'Toppler', line: 'You brought a block down' },
  tower: { icon: '🗼', title: 'Tower Toppler', line: 'You toppled the CN Tower' },
  dome: { icon: '⚾', title: 'Dome Buster', line: 'Rogers Centre is rubble' },
  union: { icon: '🚆', title: 'Union Shutdown', line: 'No trains at Union Station' },
  fiveAlarm: { icon: '🚒', title: 'Five-Alarm', line: 'Five blocks down in one round' },
  crew: { icon: '🤝', title: 'Crew Player', line: 'You joined someone else’s demolition' },
  onFire: { icon: '🔥', title: 'On Fire', line: 'x10 combo' },
  unstoppable: { icon: '⚡', title: 'Unstoppable', line: 'x20 combo' },
  timeLord: { icon: '🕰️', title: 'Time Lord', line: 'You hit Rewind' },
  lastStanding: { icon: '🏆', title: 'Last Standing', line: 'Your hit brought the whole city down' },
} satisfies Record<string, Badge>

type BadgeId = keyof typeof BADGES

const LANDMARK_BADGES: Partial<Record<string, BadgeId>> = {
  'CN Tower': 'tower',
  'Rogers Centre': 'dome',
  'Union Station': 'union',
}
const BLOCK_BADGE = new Map(
  BLOCKS.flatMap((b) => (LANDMARK_BADGES[b.name] ? [[b.id, LANDMARK_BADGES[b.name]!] as const] : [])),
)

const STORE_KEY = 'undo-toronto-badges'
const SHOW_MS = 2400
const FADE_MS = 300 // matches .ach-toast.out in achievements.css

function loadEarned(): Set<BadgeId> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]')
    return new Set((Array.isArray(raw) ? raw : []).filter((k): k is BadgeId => k in BADGES))
  } catch {
    return new Set()
  }
}

function saveEarned(earned: Set<BadgeId>) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify([...earned]))
  } catch {
    // Private mode or full storage: badges just won't persist.
  }
}

/**
 * Badges my events since `after` earn, from one pass over the round (the list holds only events
 * since the last rewind, in id order).
 */
function badgesFrom(events: CityEvent[], me: string, after: number): BadgeId[] {
  const out: BadgeId[] = []
  const hits = new Map<number, number>()
  const hitters = new Map<number, Set<string>>()
  let down = 0
  let myFells = 0
  for (const e of events) {
    const mine = e.client_id === me && e.id > after
    if (e.kind === 'rewind') {
      if (mine) out.push('timeLord')
      continue
    }
    if (e.kind !== 'demolish' || e.block === null || !HP.has(e.block)) continue
    const hp = HP.get(e.block) ?? 1
    const n = hits.get(e.block) ?? 0
    if (n >= hp) continue // already down; the database refuses these anyway
    const by = hitters.get(e.block) ?? new Set<string>()
    const fells = n + 1 >= hp
    if (e.client_id === me && fells) myFells++
    if (fells) down++
    if (mine) {
      out.push('firstSwing')
      if ([...by].some((c) => c !== me)) out.push('crew')
      if (fells) {
        out.push('toppler')
        const landmark = BLOCK_BADGE.get(e.block)
        if (landmark) out.push(landmark)
        if (myFells >= 5) out.push('fiveAlarm')
        if (down === HP.size) out.push('lastStanding')
      }
    }
    hits.set(e.block, n + 1)
    if (e.client_id) by.add(e.client_id)
    hitters.set(e.block, by)
  }
  return out
}

/** Watches events and pops a toast (top-right on wide screens, top-center on phones; position fixed, z-index 16, pointer-events none, role=status) when *I* (client_id === me) earn a badge. One toast at a time, queued; each shows ~2.4 s with a slide+scale in, then fades. Earned badges persist in localStorage 'undo-toronto-badges' and never pop twice. */
export function Achievements({ events, me, combo }: { events: CityEvent[]; me: string; combo: number }): JSX.Element {
  const earned = useRef<Set<BadgeId> | null>(null)
  const mountedAt = useRef(Date.now())
  // Events up to this id are history from before we opened the page; null until the first list arrives.
  const baseline = useRef<number | null>(null)
  const [queue, setQueue] = useState<BadgeId[]>([])
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    const award = (ids: BadgeId[]) => {
      earned.current ??= loadEarned()
      const fresh = [...new Set(ids)].filter((id) => !earned.current!.has(id))
      if (!fresh.length) return
      fresh.forEach((id) => earned.current!.add(id))
      saveEarned(earned.current)
      setQueue((q) => [...q, ...fresh])
    }

    if (baseline.current === null) {
      if (!events.length) return
      // The first list is the loaded history. Anything in it created after mount is new (allow for clock skew).
      baseline.current = events.reduce(
        (max, e) => (Date.parse(e.created_at) < mountedAt.current - 2000 ? Math.max(max, e.id) : max),
        0,
      )
    }
    const ids = badgesFrom(events, me, baseline.current)
    if (combo >= 10) ids.push('onFire')
    if (combo >= 20) ids.push('unstoppable')
    award(ids)
  }, [events, me, combo])

  const current = queue[0]
  useEffect(() => {
    if (!current) return
    const out = setTimeout(() => setLeaving(true), SHOW_MS)
    const next = setTimeout(() => {
      setLeaving(false)
      setQueue((q) => q.slice(1))
    }, SHOW_MS + FADE_MS)
    return () => {
      clearTimeout(out)
      clearTimeout(next)
    }
  }, [current])

  const badge = current ? BADGES[current] : null
  return (
    <div className="ach" role="status" aria-live="polite">
      {badge && (
        <div key={current} className={`ach-toast ${leaving ? 'out' : ''}`}>
          <span className="ach-icon" aria-hidden="true">{badge.icon}</span>
          <span className="ach-text">
            <span className="ach-eyebrow">Badge earned</span>
            <b className="ach-title">{badge.title}</b>
            <span className="ach-line">{badge.line}</span>
          </span>
        </div>
      )}
    </div>
  )
}
