import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, JSX } from 'react'
import './snow.css'

const FLAKES = 24
const MIN_VISIBLE = 6
const FADE_MS = 180 // matches .snow opacity transition

type Flake = { style: CSSProperties }

// Deterministic pseudo-random numbers (mulberry32), so the snow is identical on every render and reload.
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// The first flakes are gentle white snow; later ones (shown only as the city falls) are faster and greyer, like dust.
// Speed and tint are baked per flake so changing intensity never restarts a running animation.
function makeFlakes(): Flake[] {
  const r = random(1210)
  return Array.from({ length: FLAKES }, (_, i) => {
    const dust = i < MIN_VISIBLE ? 0 : (i - MIN_VISIBLE + 1) / (FLAKES - MIN_VISIBLE)
    const dur = 16 - dust * 6 - r() * 2 // 8–16 s
    const style = {
      '--x': `${(r() * 100).toFixed(2)}vw`,
      '--size': `${(2 + r() * 2).toFixed(1)}px`,
      '--o': (0.35 + r() * 0.45).toFixed(2),
      '--dur': `${dur.toFixed(2)}s`,
      '--delay': `${(-r() * dur).toFixed(2)}s`,
      '--sway': `${(6 + r() * 12).toFixed(0)}px`,
      '--sway-dur': `${(2.5 + r() * 2.5).toFixed(2)}s`,
      '--tint': dust > 0.5 ? '#a8a29e' : dust > 0 ? '#d6d3d1' : '#f8fafc',
    } as CSSProperties
    return { style }
  })
}

const reducedMotionQuery = '(prefers-reduced-motion: reduce)'
function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia(reducedMotionQuery)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
const getReducedMotion = () => window.matchMedia(reducedMotionQuery).matches

/** Fixed full-screen layer behind the UI text but over the page background: pointer-events none, aria-hidden, z-index 1 (the app's content sits above it).
 *  intensity 0..1: how many of the 24 flakes are visible (min 6 at 0, all 24 at 1) and slightly faster + greyer (dust) at high intensity.
 *  reverse: true while Rewind plays → every flake's animation runs in reverse (animation-direction: reverse), so the snow rises. Switching must not reset positions jarringly. */
export function Snow({ intensity, reverse }: { intensity: number; reverse: boolean }): JSX.Element {
  const flakes = useMemo(makeFlakes, [])
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false)

  // Flipping animation-direction mirrors each flake's position, so fade the layer out, flip, then fade back in.
  const [shownReverse, setShownReverse] = useState(reverse)
  const swapping = shownReverse !== reverse
  useEffect(() => {
    if (!swapping) return
    const t = setTimeout(() => setShownReverse(reverse), FADE_MS)
    return () => clearTimeout(t)
  }, [swapping, reverse])

  if (reducedMotion) return <></>

  const level = Math.min(1, Math.max(0, intensity || 0))
  const visible = Math.round(MIN_VISIBLE + level * (FLAKES - MIN_VISIBLE))
  const cls = `snow${shownReverse ? ' reverse' : ''}${swapping ? ' swap' : ''}`

  return (
    <div className={cls} aria-hidden="true">
      {flakes.map((f, i) => (
        <div key={i} className={i < visible ? 'snow-fall' : 'snow-fall off'} style={f.style}>
          <div className="snow-flake" />
        </div>
      ))}
    </div>
  )
}
