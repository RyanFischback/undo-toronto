import { useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import './lightshow.css'

const NUMBERS = [3, 2, 1]
const STEP_MS = 500 // each number gets 500 ms; "REBUILD!" lands at 1500 ms

/** phase 'countdown': big centered 3·2·1 over 1500 ms (500 ms each, number slams in with scale) with caption "Hold your phone up!" and a final "REBUILD!" flash at the end.
 *  phase 'pulse': full-screen amber (#fbbf24) ↔ lake-blue (#38bdf8) glow pulsing at 2 Hz for the duration, low opacity (max 0.35) so the city stays visible.
 *  null: nothing. startedAt = Date.now() when the phase began (restart animations when it changes). Fixed full-screen, pointer-events none, aria-hidden except the countdown text (role=status), z-index 19. */
export function Lightshow({ phase, startedAt }: { phase: 'countdown' | 'pulse' | null; startedAt: number }): JSX.Element | null {
  const root = useRef<HTMLDivElement>(null)
  // Remember when the last countdown began, so "REBUILD!" can finish even if the parent switches to 'pulse' at 1500 ms.
  const [countdownAt, setCountdownAt] = useState(0)
  if (phase === 'countdown' && countdownAt !== startedAt) setCountdownAt(startedAt)

  // Animations are timed from the shared start time (negative delays), so a phone that joins late lands
  // on the same number and the same pulse beat as everyone else in the room.
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const now = Date.now()
    el.style.setProperty('--ls-ago', `${startedAt - now}ms`)
    el.style.setProperty('--ls-cd', `${countdownAt - now}ms`)
  }, [phase, startedAt, countdownAt])

  if (!phase) return null
  return (
    <div className="ls" ref={root}>
      {phase === 'countdown' ? (
        <div key={`c${startedAt}`} className="ls-countdown">
          <div className="ls-ambient" aria-hidden="true" />
          <div className="ls-stage">
            <div className="ls-nums" aria-hidden="true">
              {NUMBERS.map((n, i) => (
                <span key={n} className="ls-num" style={{ '--ls-at': `${i * STEP_MS}ms` } as CSSProperties}>{n}</span>
              ))}
            </div>
            <p className="ls-caption" aria-hidden="true">Hold your phone up!</p>
            <p className="ls-sr" role="status">Rewind in 3, 2, 1. Hold your phone up!</p>
          </div>
        </div>
      ) : (
        <div key={`p${startedAt}`} className="ls-pulse" aria-hidden="true">
          <div className="ls-glow ls-amber" />
          <div className="ls-glow ls-blue" />
        </div>
      )}
      {countdownAt > 0 && (
        <div key={`r${countdownAt}`} className="ls-stage" aria-hidden="true">
          <span className="ls-rebuild">REBUILD!</span>
        </div>
      )}
    </div>
  )
}
