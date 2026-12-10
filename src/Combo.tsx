import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import './combo.css'

const COMBO_GAP_MS = 1200 // a hit within this long of your last one keeps the combo going
const FADE_MS = 400 // matches .combo.out in combo.css
const MIN_SHOWN = 3

/** Combo state: call register() on each of YOUR sent hits. Combo continues while hits are < 1200 ms apart; resets otherwise. */
export function useCombo(): { count: number; register: () => number } {
  const [count, setCount] = useState(0)
  const combo = useRef({ count: 0, last: -Infinity, timer: 0 })

  useEffect(() => () => clearTimeout(combo.current.timer), [])

  const register = useCallback(() => {
    const c = combo.current
    const now = performance.now()
    c.count = now - c.last < COMBO_GAP_MS ? c.count + 1 : 1
    c.last = now
    clearTimeout(c.timer)
    // The combo ends once the gap passes with no new hit.
    c.timer = window.setTimeout(() => { c.count = 0; setCount(0) }, COMBO_GAP_MS)
    setCount(c.count)
    return c.count
  }, [])

  return { count, register }
}

/** Small badge near the top of the city: "x7 COMBO". Pops on each increment, fades out when the combo ends; hidden below x3. */
export function ComboBadge({ count }: { count: number }): JSX.Element | null {
  // The number on screen: holds the last combo while it fades out after `count` drops to 0.
  const [shown, setShown] = useState(0)
  const live = count >= MIN_SHOWN
  if (live && count !== shown) setShown(count)

  useEffect(() => {
    if (live || shown === 0) return
    const id = setTimeout(() => setShown(0), FADE_MS)
    return () => clearTimeout(id)
  }, [live, shown])

  if (shown === 0) return null
  const heat = shown >= 20 ? 'blaze' : shown >= 10 ? 'hot' : ''
  return (
    <div className={`combo ${heat} ${live ? '' : 'out'}`} aria-hidden="true">
      {/* Re-keyed on every increment so the pop animation replays. */}
      <span key={shown} className="combo-pop">
        <b>x{shown}</b> COMBO
      </span>
    </div>
  )
}
