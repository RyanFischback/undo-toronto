import { useEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import './reactions.css'

export const EMOJI = ['🦝', '😱', '🔥', '🏗️'] as const // index = what's stored (0..3)
const LABELS = ['Raccoon', 'Shocked', 'Fire', 'Crane']

const TAPS_PER_SEC = 3
const MAX_ON_SCREEN = 40
const LIFE_MS = 2300 // longest rise (2000 ms) + longest burst delay (260 ms), with a little slack

// Where the last accepted tap was, so your own reactions rise out of the button you pressed.
let lastTap: { x: number; y: number } | null = null

const rand = (a: number, b: number) => a + Math.random() * (b - a)

/** Row of 4 big round buttons; tapping calls onReact(i). Local throttle: max 3 taps/s (extra taps do a tiny shake on the button, send nothing). */
export function ReactionBar({ onReact }: { onReact: (emoji: number) => void }): JSX.Element {
  const taps = useRef<number[]>([])

  const tap = (i: number, el: HTMLButtonElement) => {
    const now = performance.now()
    taps.current = taps.current.filter((t) => now - t < 1000)
    if (taps.current.length >= TAPS_PER_SEC) {
      // Restart the shake even if it's mid-animation.
      el.classList.remove('rx-shake')
      void el.offsetWidth
      el.classList.add('rx-shake')
      return
    }
    taps.current.push(now)
    const r = el.getBoundingClientRect()
    lastTap = { x: r.left + r.width / 2, y: r.top }
    onReact(i)
  }

  return (
    <div className="rx-bar" role="group" aria-label="Reactions">
      {EMOJI.map((e, i) => (
        <button
          key={e}
          type="button"
          className="rx-btn"
          aria-label={LABELS[i]}
          onClick={(ev) => tap(i, ev.currentTarget)}
          onAnimationEnd={(ev) => ev.currentTarget.classList.remove('rx-shake')}
        >
          <span aria-hidden="true">{e}</span>
        </button>
      ))}
    </div>
  )
}

type Reaction = { id: number; emoji: number; mine: boolean }
type Particle = { key: number; emoji: number; mine: boolean; style: CSSProperties }

let seq = 0

function burst(r: Reaction): Particle[] {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const vw = window.innerWidth
  const vh = window.innerHeight
  const x = r.mine ? (lastTap?.x ?? vw / 2) : rand(0.08, 0.92) * vw
  const bottom = r.mine ? (lastTap ? vh - lastTap.y : 96) : -8
  const n = still ? 1 : 3 + Math.floor(Math.random() * 3)
  return Array.from({ length: n }, (_, i) => ({
    key: seq++,
    emoji: r.emoji,
    mine: r.mine,
    style: {
      left: x + (i ? rand(-28, 28) : 0),
      bottom: bottom + (still ? 24 : 0),
      '--rise': `${-rand(52, 66)}vh`,
      '--sway': `${rand(8, 20) * (Math.random() < 0.5 ? -1 : 1)}px`,
      '--sway-ms': `${Math.round(rand(520, 780))}ms`,
      '--scale': (i ? rand(0.75, 1.05) : 1.1).toFixed(2),
      '--dur': `${Math.round(rand(1600, 2000))}ms`,
      '--delay': `${i ? Math.round(rand(40, 260)) : 0}ms`,
    } as CSSProperties,
  }))
}

/** Full-screen overlay (position fixed, pointer-events none, aria-hidden, z-index 15) that floats emoji up from the bottom whenever `reaction` changes (new id). Yours start near the bar; others' start at a random x. Each rises ~60% of the viewport with a wiggle, grows then fades over ~1.8 s. Burst: each reaction spawns 3-5 copies with slight spread. Cap 40 on screen (drop oldest). */
export function ReactionLayer({ reaction }: { reaction: Reaction | null }): JSX.Element {
  const [parts, setParts] = useState<Particle[]>([])
  const lastId = useRef<number | null>(null)
  const timers = useRef(new Set<number>())

  useEffect(() => {
    const t = timers.current
    return () => t.forEach(clearTimeout)
  }, [])

  useEffect(() => {
    if (!reaction || reaction.id === lastId.current) return
    lastId.current = reaction.id
    const added = burst(reaction)
    const keys = new Set(added.map((p) => p.key))
    setParts((p) => [...p, ...added].slice(-MAX_ON_SCREEN))
    const t = window.setTimeout(() => {
      timers.current.delete(t)
      setParts((p) => p.filter((q) => !keys.has(q.key)))
    }, LIFE_MS)
    timers.current.add(t)
  }, [reaction])

  return (
    <div className="rx-layer" aria-hidden="true">
      {parts.map((p) => (
        <span key={p.key} className={p.mine ? 'rx-p rx-mine' : 'rx-p'} style={p.style}>
          <span className="rx-sway">
            <span className="rx-pop">{EMOJI[p.emoji] ?? EMOJI[0]}</span>
          </span>
        </span>
      ))}
    </div>
  )
}
