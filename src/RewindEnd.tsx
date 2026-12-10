import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { BLOCKS } from './city'
import { ART } from './landmarks'
import { audio } from './fx'
import { copy } from './copy'
import './rewindend.css'

// The joke at the end of every Rewind: Toronto is rebuilt, and a crane has already landed on a roof.

const DELAY_MS = 400 // after the Rewind finishes
const CRANE_MS = 8600 // 700 ms drop, ~7.3 s on the roof, 600 ms fade (timed in rewindend.css)
const LAND_S = 0.42 // the bell rings as the crane touches the roof
const TOAST_MS = 2600

// Towers whose roofs already carry a crane or a spire (see TOWERS in landmarks.tsx).
const ROOF_TAKEN = new Set(['The Modern', 'Daniels Waterfront', 'RCMI Tower', 'The Ritz-Carlton Hotel'])
const CANDIDATES = BLOCKS.filter((b) => b.style === 'tower' && copy.headline(b.name) === null && !ROOF_TAKEN.has(b.name))

/** Integer hash, so every screen picks the same roof from the same seed. */
function hash(n: number) {
  let h = Math.imul(Math.trunc(n) ^ 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** A standing, non-landmark tower for the crane, the same on every screen for the same seed (e.g. the Rewind's start time). */
export function pickCraneBlock(seed: number): number {
  return CANDIDATES[hash(Number.isFinite(seed) ? seed : 0) % CANDIDATES.length].id
}

/** A run id `DELAY_MS` after `rewinding` goes true → false, cleared after `ms`. */
function useRewindEnd(rewinding: boolean, ms: number): number | null {
  const was = useRef(rewinding)
  const [run, setRun] = useState<number | null>(null)
  useEffect(() => {
    const ended = was.current && !rewinding
    was.current = rewinding
    if (!ended) return
    const t = setTimeout(() => setRun(Date.now()), DELAY_MS)
    return () => clearTimeout(t)
  }, [rewinding])
  useEffect(() => {
    if (run === null) return
    const t = setTimeout(() => setRun(null), ms)
    return () => clearTimeout(t)
  }, [run, ms])
  return run
}

/** Streetcar bell: two short bright pings, `at` seconds from now. Never throws. */
function dingDing(at: number) {
  try {
    const a = audio()
    if (!a) return
    const { ctx, out } = a
    ;[0, 0.17].forEach((offset, i) => {
      const t = ctx.currentTime + at + offset
      const peak = i ? 0.11 : 0.14
      // A bell is a bright fundamental plus an inharmonic partial that dies faster.
      for (const [type, hz, level, dur] of [['triangle', 1320, 1, 0.45], ['sine', 1320 * 2.76, 0.3, 0.18]] as const) {
        const g = new GainNode(ctx, { gain: 0.0001 })
        g.gain.setValueAtTime(0.0001, t)
        g.gain.exponentialRampToValueAtTime(peak * level, t + 0.004)
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
        const osc = new OscillatorNode(ctx, { type, frequency: hz })
        osc.connect(g).connect(out)
        osc.start(t)
        osc.stop(t + dur + 0.05)
      }
    })
  } catch { /* no sound */ }
}

/** A tower crane, drawn with its foot at the origin. Jib to the west, counterweight to the east. */
function CraneArt() {
  const lattice = Array.from({ length: 7 }, (_, i) => `${i % 2 ? -1.6 : 1.6},${-4 - i * 4}`).join(' ')
  const jib = Array.from({ length: 9 }, (_, i) => `${-24 + i * 3},${i % 2 ? -33.5 : -31}`).join(' ')
  return (
    <>
      <rect x={-3.2} y={-2} width={6.4} height={2} fill="#a16207" />
      <g stroke="#facc15" fill="none" strokeLinejoin="round">
        <path d="M-1.6,0V-31M1.6,0V-31" strokeWidth={0.9} />
        <polyline points={`-1.6,0 ${lattice}`} strokeWidth={0.5} />
        <path d="M-26,-31H11M-24,-33.5H0M0,-31V-38M0,-38L-24,-33.5M0,-38L10,-31" strokeWidth={0.8} />
        <polyline points={jib} strokeWidth={0.5} />
      </g>
      <rect x={1.8} y={-30.5} width={3.6} height={3} rx={0.4} fill="#f8fafc" />
      <rect x={2.4} y={-30} width={2.4} height={1.3} fill="#38bdf8" />
      <rect x={5.5} y={-31} width={5} height={3.4} fill="#78716c" />
      <rect x={-18.6} y={-31.6} width={3.2} height={1.6} fill="#a16207" />
      <g className="crane-hook">
        <path d="M-17,-30V-20" stroke="#cbd5e1" strokeWidth={0.4} />
        <rect x={-22} y={-20} width={10} height={1.8} fill="#94a3b8" />
        <rect x={-22} y={-20} width={10} height={0.6} fill="#cbd5e1" />
      </g>
      <circle className="crane-light" cx={0} cy={-38.6} r={1.2} fill="#ef4444" />
    </>
  )
}

/** Watches `rewinding` going true→false. 400 ms later: a small original construction crane (SVG <g> for City's overlay slot, iso coords) drops onto the roof of `craneBlock` with a little bounce, stays ~8 s, then fades. Plus a streetcar-bell "ding ding" via audio() (two short bright sine/triangle pings). */
export function RewindCrane({ rewinding, craneBlock }: { rewinding: boolean; craneBlock: number }): JSX.Element | null {
  const run = useRewindEnd(rewinding, CRANE_MS)
  useEffect(() => {
    if (run === null) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    dingDing(reduced ? 0 : LAND_S)
  }, [run])

  const roof = ART.get(craneBlock)?.top
  if (run === null || rewinding || !roof) return null
  return (
    <g key={run} className="rewind-crane" transform={`translate(${roof[0].toFixed(1)} ${roof[1].toFixed(1)})`} aria-hidden>
      <g className="crane-life">
        <g className="crane-puff">
          <ellipse cx={-6} cy={-1} rx={4} ry={2} />
          <ellipse cx={6} cy={-1} rx={4} ry={2} />
        </g>
        <g className="crane-drop">
          <CraneArt />
        </g>
      </g>
    </g>
  )
}

/** HTML toast for the same moment (position absolute in .stage, bottom ~12%, centered, role=status, pointer-events none, 2.6 s): a random line from copy.rewindDone(). */
export function RewindToast({ rewinding }: { rewinding: boolean }): JSX.Element | null {
  const run = useRewindEnd(rewinding, TOAST_MS)
  const line = useMemo(() => (run === null ? '' : copy.rewindDone()), [run])

  // The live region stays mounted so screen readers announce the line when it appears.
  return (
    <div className="rw-toast-live" role="status">
      {run !== null && !rewinding && <p key={run} className="rw-toast">{line}</p>}
    </div>
  )
}
