import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { JSX, MouseEvent } from 'react'
import { BLOCKS, COLS, ROWS } from './city'
import { MAX_H, pt, quads, type Pt } from './iso'
import { audio } from './fx'
import './eggs.css'

// Small local surprises for people who poke at the scenery. Nothing here writes to the database.
// Drawn in iso.ts coordinates, in City's overlay slot. Only transform and opacity animate.

const TOAST_MS = 2200

// ---------- The lake ----------

const LAKE_ROWS = 2 // the open-water strip in front of the city; matches landmarks.tsx
const SHORE_GAP = 0.1 // keep this far (in lots) off any land lot, so a leaning or wobbling block never sits under the water

const LAND = new Set(BLOCKS.filter((b) => b.style !== 'lake').map((b) => `${b.col},${b.row}`))
const isLand = (col: number, row: number) => LAND.has(`${col},${row}`)

/** Every water cell (lake lots + the strip), pulled back from the sides that touch land. */
const WATER: Pt[][] = [
  ...BLOCKS.filter((b) => b.style === 'lake').map((b): [number, number] => [b.col, b.row]),
  ...Array.from({ length: COLS * LAKE_ROWS }, (_, i): [number, number] => [i % COLS, ROWS + Math.floor(i / COLS)]),
].map(([col, row]) => {
  const c0 = col + (isLand(col - 1, row) ? SHORE_GAP : 0)
  const c1 = col + 1 - (isLand(col + 1, row) ? SHORE_GAP : 0)
  const r0 = row + (isLand(col, row - 1) ? SHORE_GAP : 0)
  const r1 = row + 1 - (isLand(col, row + 1) ? SHORE_GAP : 0)
  return [pt(c0, r0), pt(c1, r0), pt(c1, r1), pt(c0, r1)]
})
const WATER_PATH = quads(WATER)

const LAKE_LINES = [
  'Lake Ontario is not a block. The geese checked.',
  "You can't demolish water. Believe us, we tried.",
  'The ferry to the Islands runs every 15 minutes.',
  "That's the lake. It's cold.",
]

type Ripple = { id: number; x: number; y: number }

/** Transparent tap areas over the water only. A tap leaves a ripple and a toast line. */
export function LakeEggs({ onToast }: { onToast: (text: string) => void }): JSX.Element {
  const [ripples, setRipples] = useState<Ripple[]>([])
  const seq = useRef(0)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const tap = (e: MouseEvent<SVGPathElement>) => {
    e.stopPropagation()
    const m = e.currentTarget.ownerSVGElement?.getScreenCTM()
    if (!m) return
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    const id = ++seq.current
    setRipples((r) => [...r.slice(-3), { id, x: p.x, y: p.y }])
    timers.current.push(window.setTimeout(() => setRipples((r) => r.filter((x) => x.id !== id)), 1100))
    onToast(LAKE_LINES[(id - 1) % LAKE_LINES.length])
  }

  return (
    <g className="eggs-lake">
      <path className="egg-water" d={WATER_PATH} role="button" aria-label="Lake Ontario" onClick={tap} />
      {ripples.map((r) => (
        <g key={r.id} className="egg-ripple" transform={`translate(${r.x.toFixed(1)},${r.y.toFixed(1)})`} aria-hidden>
          <ellipse rx={12} ry={6} />
          <ellipse rx={12} ry={6} style={{ animationDelay: '180ms' }} />
        </g>
      ))}
    </g>
  )
}

// ---------- The raccoon ----------

/** Two quick rising chirps, quiet. Silent when muted or before audio is unlocked. */
function chirp() {
  const a = audio()
  if (!a) return
  try {
    const { ctx, out } = a
    const t = ctx.currentTime + 0.02
    ;[[1500, 2600], [1800, 3100]].forEach(([from, to], i) => {
      const at = t + i * 0.11
      const osc = new OscillatorNode(ctx, { type: 'sine', frequency: from })
      osc.frequency.setValueAtTime(from, at)
      osc.frequency.exponentialRampToValueAtTime(to, at + 0.07)
      const g = new GainNode(ctx, { gain: 0.0001 })
      g.gain.setValueAtTime(0.0001, at)
      g.gain.exponentialRampToValueAtTime(0.1, at + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.08)
      osc.connect(g).connect(out)
      osc.start(at)
      osc.stop(at + 0.1)
    })
  } catch { /* no audio */ }
}

/** Counts raccoon shoos; the 5th one in a session gets a toast and a chirp. */
export function useRaccoonEgg(onToast: (text: string) => void): { onShoo: () => void } {
  const toast = useRef(onToast)
  useLayoutEffect(() => { toast.current = onToast })
  const count = useRef(0)
  const onShoo = useCallback(() => {
    count.current += 1
    if (count.current !== 5) return
    toast.current('Raccoon 1, Toronto 0. 🦝')
    chirp()
  }, [])
  return { onShoo }
}

// ---------- CN Tower EdgeWalk ----------

const CN = BLOCKS.find((b) => b.style === 'cn')
const WALK_MS = 4000
const RUSH_MS = 1500
const RUSH_HITS = 3

/** 3 of my hits on the CN Tower within 1.5 s: someone walks the pod rim for 4 s. */
export function useEdgeWalk(onToast: (text: string) => void): { onHit: (block: number) => void; active: boolean } {
  const toast = useRef(onToast)
  useLayoutEffect(() => { toast.current = onToast })
  const hits = useRef<number[]>([])
  const until = useRef(0)
  const [active, setActive] = useState(false)

  useEffect(() => {
    if (!active) return
    const t = window.setTimeout(() => setActive(false), WALK_MS)
    return () => clearTimeout(t)
  }, [active])

  const onHit = useCallback((block: number) => {
    if (!CN || block !== CN.id) return
    const now = performance.now()
    hits.current = [...hits.current.filter((t) => now - t < RUSH_MS), now]
    if (hits.current.length < RUSH_HITS || now < until.current) return
    hits.current = []
    until.current = now + WALK_MS
    setActive(true)
    toast.current("Someone's doing the EdgeWalk. Please stop.")
  }, [])

  return { onHit, active }
}

// The rim of the main pod's roof, as drawn by cnTower() in landmarks.tsx.
const POD: Pt | null = CN
  ? (() => {
      const [x, y] = pt(CN.col + 0.5, CN.row + 0.5)
      return [x, y - 5 - MAX_H * 0.6 - 9]
    })()
  : null

/** A tiny walker in an orange suit, tethered to an overhead rail, circling the pod rim once. */
export function EdgeWalk({ active }: { active: boolean }): JSX.Element | null {
  if (!active || !POD) return null
  return (
    <g className="edgewalk" transform={`translate(${POD[0].toFixed(1)},${POD[1].toFixed(1)})`} aria-hidden>
      <ellipse className="ew-rail" cx={0} cy={-10} rx={12} ry={3.6} />
      <g className="ew-x">
        <g className="ew-y">
          <g className="ew-step">
            <line x1={0} y1={-4.6} x2={0} y2={-10} stroke="#e2e8f0" strokeWidth={0.35} />
            <path d="M-0.6,0L-0.3,-2.2M0.6,0L0.3,-2.2" stroke="#7c2d12" strokeWidth={0.7} strokeLinecap="round" />
            <rect x={-0.95} y={-4.9} width={1.9} height={3} rx={0.6} fill="#f97316" />
            <circle cx={0} cy={-5.7} r={0.85} fill="#fde68a" />
          </g>
        </g>
      </g>
    </g>
  )
}

// ---------- The shared toast ----------

/** One line at a time for every egg. A new `id` restarts it, even with the same text. */
export function EggToast({ text, id }: { text: string | null; id: number }): JSX.Element | null {
  const [doneId, setDoneId] = useState<number | null>(null)
  useEffect(() => {
    if (text === null) return
    const t = window.setTimeout(() => setDoneId(id), TOAST_MS)
    return () => clearTimeout(t)
  }, [text, id])
  // The live region stays mounted so screen readers announce each new line.
  return (
    <div className="egg-toast" role="status">
      {text !== null && doneId !== id && (
        <span key={id} className="egg-toast-line">
          {text}
        </span>
      )}
    </div>
  )
}
