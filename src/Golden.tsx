import { useEffect, useMemo, useState, type CSSProperties, type JSX } from 'react'
import { BLOCKS } from './city'
import { audio } from './fx'
import { footprint, poly, rng, up } from './iso'
import { ART } from './landmarks'
import { VIEWBOX } from './Skyline'
import type { CityEvent } from './supabase'
import { CLIENT_ID, HP, replay } from './useCity'
import { serverNow } from './serverClock'
import './golden.css'

// The golden block: once every 3 minutes, for 20 seconds, one building turns gold for the whole city.
// Every phone works out the same block from the server clock and history alone, with no network traffic.

const SLOT_MS = 180_000
const WINDOW_MS = 20_000
const MIN_HP = 4

type Window = { slot: number; openAt: number; endsAt: number }
export type GoldenWin = { block: number; name: string; mine: boolean }

/** The golden window of the slot that contains time `t` (server ms). */
function windowOf(t: number): Window {
  const slot = Math.floor(t / SLOT_MS)
  const r = rng(slot)
  const openAt = slot * SLOT_MS + (20 + Math.floor(r() * 101)) * 1000 // 20..120 s into the slot
  return { slot, openAt, endsAt: openAt + WINDOW_MS }
}

const isOpen = (w: Window, t: number) => t >= w.openAt && t < w.endsAt
const timeOf = (e: CityEvent) => Date.parse(e.created_at)

/** The hit that brought each block down since the last rewind. */
function finalHits(events: CityEvent[]): Map<number, CityEvent> {
  let from = 0
  for (let i = events.length - 1; i >= 0; i--) if (events[i].kind === 'rewind') { from = i; break }
  const count = new Map<number, number>()
  const final = new Map<number, CityEvent>()
  for (const e of events.slice(from)) {
    if (e.kind !== 'demolish' || e.block === null || !HP.has(e.block)) continue
    const n = (count.get(e.block) ?? 0) + 1
    count.set(e.block, n)
    if (n === HP.get(e.block)) final.set(e.block, e)
  }
  return final
}

/**
 * Who is golden in window `w`, judged at server time `now`. Candidates are the standing blocks with
 * HP ≥ 4 at the window's start, by id; the slot seed picks one. If that one falls outside the window
 * (clock skew, a late row), the next candidate takes over. A fall inside the window is a win.
 */
function judge(w: Window, events: CityEvent[], final: Map<number, CityEvent>, now: number) {
  const before = replay(events.filter((e) => timeOf(e) < w.openAt)).down
  const candidates = [...HP].filter(([id, hp]) => hp >= MIN_HP && !before.has(id)).map(([id]) => id).sort((a, b) => a - b)
  if (!candidates.length) return null
  const r = rng(w.slot)
  r() // the first draw placed the window
  const start = Math.floor(r() * candidates.length)
  for (let k = 0; k < candidates.length; k++) {
    const block = candidates[(start + k) % candidates.length]
    const hit = final.get(block)
    if (!hit) return { block, win: null }
    const t = timeOf(hit)
    if (t >= w.openAt && t < w.endsAt) return { block, win: hit }
    if (t >= w.endsAt && now >= w.endsAt) return { block, win: null } // it outlasted the window
  }
  return null
}

/** Re-renders at the next window edge (and at least every 10 s, to follow clock corrections). */
function useWindowClock(): number {
  const [now, setNow] = useState(serverNow)
  useEffect(() => {
    const w = windowOf(now)
    const next = now < w.openAt ? w.openAt : now < w.endsAt ? w.endsAt : windowOf(now + SLOT_MS).openAt
    const t = window.setTimeout(() => setNow(serverNow()), Math.min(next - now + 30, 10_000))
    return () => clearTimeout(t)
  }, [now])
  return now
}

/**
 * The golden block right now (null outside a window, once it's won, or while it's down on this screen),
 * when the window closes, and the latest golden win since the last rewind (it stays until the next one).
 */
export function useGolden(
  events: CityEvent[],
  down: ReadonlySet<number>,
): { block: number | null; endsAt: number; won: GoldenWin | null } {
  const now = useWindowClock()
  const { current, win } = useMemo(() => {
    const final = finalHits(events)
    // Past wins: only a slot whose window holds a final hit can have one.
    let win: CityEvent | null = null
    for (const hit of final.values()) {
      const w = windowOf(timeOf(hit))
      if (!isOpen(w, timeOf(hit))) continue
      const g = judge(w, events, final, now)
      if (g?.win && (!win || g.win.id > win.id)) win = g.win
    }
    const w = windowOf(now)
    const current = isOpen(w, now) ? { w, g: judge(w, events, final, now) } : null
    return { current, win }
  }, [events, now])

  const won = useMemo<GoldenWin | null>(() => {
    if (!win || win.block === null) return null
    const mine = win.client_id === CLIENT_ID
    return { block: win.block, name: mine ? 'You' : win.name || 'Someone', mine }
  }, [win])

  const g = current?.g
  const block = g && !g.win && !down.has(g.block) ? g.block : null
  return { block, endsAt: current ? current.w.endsAt : 0, won }
}

// ---------- Drawing ----------

const LOTS = new Map(BLOCKS.map((b) => [b.id, b]))
const TOP_Y = Number(VIEWBOX.split(' ')[1]) // top edge of the city's viewBox
const RUBBLE_H = 6 // matches the rubble slab in Skyline.tsx
const SPARKS = [-0.55, 0.3, -0.15, 0.6, -0.4, 0.1]
const COINS = Array.from({ length: 16 }, (_, i) => {
  const r = rng(9000 + i)
  const a = (i / 16) * Math.PI * 2 + r() * 0.3
  return { dx: Math.cos(a) * (22 + r() * 26), up: 26 + r() * 34, delay: Math.round(r() * 120) }
})

/** Seconds left in the open window, ticking while a golden block shows. */
function useSecondsLeft(): number {
  const [now, setNow] = useState(serverNow)
  useEffect(() => {
    const t = window.setInterval(() => setNow(serverNow()), 250)
    return () => clearInterval(t)
  }, [])
  const w = windowOf(now)
  return isOpen(w, now) ? Math.ceil((w.endsAt - now) / 1000) : 0
}

function Column({ block }: { block: number }) {
  const b = LOTS.get(block)
  const art = ART.get(block)
  const left = useSecondsLeft()
  if (!b || !art) return null
  const f = footprint(b.col, b.row, 0.08)
  const h = Math.max(24, f.s[1] - art.top[1] + 4)
  const [n, e, s, w] = [up(f.n, h), up(f.e, h), up(f.s, h), up(f.w, h)]
  const outline = poly([f.w, f.s, f.e, e, n, w])
  const width = f.e[0] - f.w[0]
  const labelY = Math.max(TOP_Y + 10, n[1] - 10)
  return (
    <g className="golden-col">
      <polygon className="golden-glow" points={outline} />
      <polygon className="golden-edge" points={outline} />
      <path className="golden-edge golden-inner" d={`M${poly([f.s, s])}M${poly([w, s, e])}`} />
      <g className="golden-sparks">
        {SPARKS.map((dx, i) => (
          <path
            key={i}
            className="golden-spark"
            d={`M${f.c[0] + dx * width * 0.4},${f.c[1] - h * (0.15 + (i % 3) * 0.25)} m0,-4 l1.2,2.8 2.8,1.2 -2.8,1.2 -1.2,2.8 -1.2,-2.8 -2.8,-1.2 2.8,-1.2z`}
            style={{ animationDelay: `${i * 380}ms` }}
          />
        ))}
      </g>
      <g className="golden-label" transform={`translate(${f.c[0]} ${labelY})`}>
        <rect x={-24} y={-8} width={48} height={14} rx={7} />
        <text y={2.5} textAnchor="middle">GOLD 0:{String(left).padStart(2, '0')}</text>
      </g>
    </g>
  )
}

function GoldRubble({ block, burst }: { block: number; burst: boolean }) {
  const b = LOTS.get(block)
  if (!b) return null
  const f = footprint(b.col, b.row, 0.18)
  const slab = poly([f.w, f.s, f.e, up(f.e, RUBBLE_H), up(f.n, RUBBLE_H), up(f.w, RUBBLE_H)])
  const [x, y] = f.c
  return (
    <g className="golden-rubble">
      <polygon points={slab} className="golden-tint" />
      <circle className="golden-glint" cx={x - 4} cy={y - RUBBLE_H - 3} r={1.6} />
      <circle className="golden-glint" cx={x + 7} cy={y - RUBBLE_H} r={1.2} style={{ animationDelay: '900ms' }} />
      {burst && (
        <g className="golden-coins" transform={`translate(${x} ${y - RUBBLE_H})`}>
          {COINS.map((c, i) => (
            <g key={i} className="golden-coin" style={{ '--dx': `${c.dx}px`, '--up': `${-c.up}px`, animationDelay: `${c.delay}ms` } as CSSProperties}>
              <ellipse rx={3.4} ry={3.4} />
              <ellipse className="golden-coin-shine" rx={1.2} ry={2.2} />
            </g>
          ))}
        </g>
      )}
    </g>
  )
}

/** For City's top `overlay` slot (iso.ts coordinates): the golden block's column, and gold rubble after a win. */
export function GoldenLayer({ golden, wonBlock }: { golden: number | null; wonBlock: number | null }): JSX.Element {
  // Coins only burst when the block we were showing as golden is the one that fell, not for a win
  // that was already in history when the page loaded.
  const [lastGolden, setLastGolden] = useState(golden)
  const [burst, setBurst] = useState<number | null>(null)
  const [seenWon, setSeenWon] = useState(wonBlock)
  if (golden !== null && golden !== lastGolden) setLastGolden(golden)
  if (wonBlock !== seenWon) {
    setSeenWon(wonBlock)
    setBurst(wonBlock !== null && wonBlock === lastGolden ? wonBlock : null)
  }

  return (
    <g className="golden" pointerEvents="none" aria-hidden="true">
      {wonBlock !== null && <GoldRubble key={wonBlock} block={wonBlock} burst={burst === wonBlock} />}
      {golden !== null && <Column key={golden} block={golden} />}
    </g>
  )
}

/** A bright three-note chime (rising E–B–E with a soft octave shimmer). Silent when muted or locked. */
export function goldenChime(): void {
  const a = audio()
  if (!a) return
  try {
    const { ctx, out } = a
    const t0 = ctx.currentTime + 0.01
    ;[1318.5, 1975.5, 2637].forEach((hz, i) => {
      const t = t0 + i * 0.1
      const dur = i === 2 ? 1.1 : 0.45
      for (const [mult, type, peak] of [[1, 'triangle', 0.2], [2.003, 'sine', 0.05]] as const) {
        const osc = new OscillatorNode(ctx, { type, frequency: hz * mult })
        const g = new GainNode(ctx, { gain: 0.0001 })
        g.gain.setValueAtTime(0.0001, t)
        g.gain.exponentialRampToValueAtTime(peak, t + 0.006)
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
        osc.connect(g).connect(out)
        osc.start(t)
        osc.stop(t + dur + 0.05)
      }
    })
  } catch { /* no sound on this browser */ }
}
