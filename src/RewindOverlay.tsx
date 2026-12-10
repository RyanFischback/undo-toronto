import { useEffect, useRef, useState, type JSX } from 'react'
import './rewind.css'

const SPEED = 60 // tape counter runs backward at 60x real time
const FADE_MS = 250

const pad = (n: number) => String(n).padStart(2, '0')
const hms = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** Full-screen VHS rewind effect while `active`. Purely visual: position fixed, pointer-events none, aria-hidden, sits above the page (z-index 20) but must not hide the city — keep it translucent. */
export function RewindOverlay({ active, startedAt }: { active: boolean; startedAt: number }): JSX.Element | null {
  const [shown, setShown] = useState(active)
  const counter = useRef<HTMLSpanElement>(null)
  if (active && !shown) setShown(true)

  // Keep the overlay mounted for the fade-out after `active` turns false.
  useEffect(() => {
    if (active) return
    const t = setTimeout(() => setShown(false), FADE_MS)
    return () => clearTimeout(t)
  }, [active])

  // Tape counter: written straight to the DOM each frame, so React doesn't re-render at 60 fps.
  useEffect(() => {
    const el = counter.current
    if (!active || !el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    const tick = () => {
      el.textContent = hms(startedAt - (Date.now() - startedAt) * SPEED)
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [active, startedAt])

  if (!shown && !active) return null
  return (
    <div key={startedAt} className={`rw ${active ? '' : 'rw-off'}`} aria-hidden="true">
      <div className="rw-lines" />
      <div className="rw-band" />
      <div className="rw-band rw-band-thin" />
      <div className="rw-osd">{"\u25C0\uFE0E\u25C0\uFE0E"} REWIND</div>
      <span className="rw-counter" ref={counter} />
    </div>
  )
}
