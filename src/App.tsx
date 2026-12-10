import { useEffect, useState } from 'react'
import { BLOCKS, CREDIT } from './city'
import { City } from './Skyline'
import { configError } from './supabase'
import { useCity } from './useCity'
import './index.css'

// Attract mode: a local-only demo on first load. It never writes to the database.
const DEMO = [...BLOCKS]
  .filter((b) => b.style !== 'lake')
  .sort((a, b) => b.height - a.height)
  .slice(0, 4)
  .map((b) => b.id)

type Caption = 'tap' | 'rewind' | null

function useAttract() {
  const [on, setOn] = useState(true)
  const [down, setDown] = useState<Set<number>>(new Set())
  const [pulse, setPulse] = useState<number | null>(null)
  const [caption, setCaption] = useState<Caption>('tap')

  useEffect(() => {
    if (!on) return
    const t: number[] = []
    const at = (ms: number, fn: () => void) => t.push(window.setTimeout(fn, ms))
    DEMO.forEach((id, i) => {
      at(500 + i * 550, () => setPulse(id))
      at(750 + i * 550, () => setDown((s) => new Set(s).add(id)))
    })
    const rewindAt = 750 + DEMO.length * 550 + 500
    at(rewindAt - 300, () => { setPulse(null); setCaption('rewind') })
    ;[...DEMO].reverse().forEach((id, i) =>
      at(rewindAt + i * 320, () => setDown((s) => { const n = new Set(s); n.delete(id); return n })),
    )
    at(rewindAt + DEMO.length * 320 + 900, () => setOn(false))
    return () => t.forEach(clearTimeout)
  }, [on])

  return { on, down, pulse, caption, stop: () => setOn(false) }
}

function Cooldown({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  const left = Math.ceil((until - now) / 1000)
  if (left <= 0) return null
  return <div className="cooldown" role="status">Easy there. You can demolish again in {left}s</div>
}

export default function App() {
  const city = useCity()
  const demo = useAttract()
  const error = configError ?? city.error

  const caption = demo.on
    ? demo.caption === 'rewind'
      ? 'Hit Rewind and Toronto rebuilds itself, live for everyone'
      : 'Tap any block to demolish it'
    : city.rewinding
      ? 'Rewinding Toronto…'
      : 'Tap a block to demolish it'

  return (
    <main className="app" onPointerDown={demo.on ? demo.stop : undefined}>
      {error && <div className="banner" role="alert">⚠ {error}</div>}
      <header>
        <h1>Undo Toronto</h1>
        <p className="tagline">One shared city. Tap to demolish it. Rewind to undo it.</p>
        <p className="sub">
          {city.people} {city.people === 1 ? 'person' : 'people'} here · {city.shown.size} blocks demolished
        </p>
      </header>

      <City demolished={demo.on ? demo.down : city.shown} onTap={demo.on ? undefined : (b) => city.demolish(b.id)} pulse={demo.on ? demo.pulse : null} />

      <p className={`caption ${demo.on ? 'demo' : ''}`}>{caption}</p>
      <Cooldown until={city.cooldownUntil} />
      <ul className="feed" aria-live="polite">
        {city.feed.map((f) => (
          <li key={f.id}>{f.text}</li>
        ))}
      </ul>
      <button
        className={`rewind ${demo.on && demo.caption === 'rewind' ? 'hint' : ''}`}
        onClick={city.rewind}
        disabled={demo.on || city.rewinding || city.shown.size === 0}
      >
        ⏪ Rewind
      </button>
      <footer>
        Every tap is saved in Supabase and replayed live for everyone. Map data {CREDIT}.
      </footer>
    </main>
  )
}
