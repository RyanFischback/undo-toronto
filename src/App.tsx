import { useEffect, useState } from 'react'
import { BLOCKS, CREDIT } from './city'
import { City } from './Skyline'
import { Progress } from './Progress'
import { RewindOverlay } from './RewindOverlay'
import { crunch, distant, isMuted, rewindSound, setMuted, unlockAudio } from './fx'
import { configError } from './supabase'
import { CLIENT_ID, nameOf, useCity } from './useCity'
import type { CityEvent } from './supabase'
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

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

/** The latest history, read from Postgres on load and kept live by Realtime. */
function History({ events }: { events: CityEvent[] }) {
  const items = events.filter((e) => e.kind !== 'ping').slice(-5).reverse()
  return (
    <section className="history" aria-label="History">
      <div className="history-head">
        <span>History</span>
        <span className="live"><i aria-hidden />Live</span>
      </div>
      <ol aria-live="polite">
        {items.length === 0 && <li className="empty">The city is whole. Be the first to demolish a block.</li>}
        {items.map((e) => {
          const who = e.client_id === CLIENT_ID ? 'You' : 'Someone'
          return (
            <li key={e.id} className={`ev-${e.kind}`}>
              <time>{clock(e.created_at)}</time>
              <span>
                {e.kind === 'rewind' ? `${who} hit Rewind. Toronto rebuilt` : `${who} demolished ${nameOf(e.block)}`}
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Shakes the city briefly. Alternating two identical animations restarts it without remounting the city. */
function useShake() {
  const [kick, setKick] = useState(0)
  return { kick, shake: () => setKick((k) => k + 1) }
}

// Landmarks get a headline when they fall.
const HEADLINE: Record<string, string> = {
  'CN Tower': 'THE CN TOWER IS DOWN',
  'Rogers Centre': 'THE DOME HAS FALLEN',
  'Union Station': 'UNION STATION IS GONE',
  'Scotiabank Arena': 'NO MORE LEAFS GAMES',
  'City Hall': 'CITY HALL IS RUBBLE',
  'Eaton Centre': 'THE EATON CENTRE IS CLOSED',
  'TD Centre': 'TD CENTRE IS DOWN',
  'Royal Bank Plaza': 'THE GOLD TOWER FELL',
}

function useHeadline() {
  const [h, setH] = useState<{ key: number; text: string; who: string } | null>(null)
  useEffect(() => {
    if (!h) return
    const t = setTimeout(() => setH(null), 1800)
    return () => clearTimeout(t)
  }, [h])
  const announce = (block: number, mine: boolean) => {
    const text = HEADLINE[nameOf(block)]
    if (text) setH({ key: Date.now(), text, who: mine ? 'You did that.' : 'Someone did that.' })
  }
  return { headline: h, announce }
}

const BUILDINGS = BLOCKS.filter((b) => b.style !== 'lake').length

function MuteButton() {
  const [muted, setM] = useState(isMuted)
  return (
    <button className="mute" aria-label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => { setMuted(!muted); setM(!muted) }}>
      {muted ? '🔇' : '🔊'}
    </button>
  )
}

export default function App() {
  const city = useCity()
  const demo = useAttract()
  const error = configError ?? city.error
  const { kick, shake } = useShake()
  const { headline, announce } = useHeadline()

  // Sound for what other people do, and for every Rewind.
  useEffect(() => {
    if (!city.othersHit) return
    distant()
    announce(city.othersHit.block, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city.othersHit])
  useEffect(() => { if (city.rewindRun) rewindSound(city.rewindRun.ms) }, [city.rewindRun])

  const caption = demo.on
    ? demo.caption === 'rewind'
      ? 'Hit Rewind and Toronto rebuilds itself, live for everyone'
      : 'Tap any block to demolish it'
    : city.rewinding
      ? 'Rewinding Toronto…'
      : 'Tap a block to demolish it'

  return (
    <main className="app" onPointerDown={() => { unlockAudio(); if (demo.on) demo.stop() }}>
      {error && <div className="banner" role="alert">⚠ {error}</div>}
      <RewindOverlay active={city.rewinding} startedAt={city.rewindRun?.at ?? 0} />
      <MuteButton />
      <header>
        <p className="eyebrow">A shared city · Toronto</p>
        <h1>Undo Toronto</h1>
        <p className="tagline">One shared city. Tap to demolish it. Rewind to undo it.</p>
        <p className="sub">
          {city.people} {city.people === 1 ? 'person' : 'people'} here · {city.shown.size} {city.shown.size === 1 ? 'block' : 'blocks'} demolished
        </p>
      </header>

      <div className={kick ? `stage shake${kick % 2}` : 'stage'}>
        {headline && (
          <div key={headline.key} className="headline" role="status">
            <strong>{headline.text}</strong>
            <span>{headline.who}</span>
          </div>
        )}
        <City
          demolished={demo.on ? demo.down : city.shown}
          onTap={demo.on ? undefined : (b) => { crunch(); shake(); announce(b.id, true); city.demolish(b.id) }}
          pulse={demo.on ? demo.pulse : null}
          ping={demo.on ? null : city.othersHit}
        />
      </div>

      <Progress down={demo.on ? demo.down.size : city.shown.size} total={BUILDINGS} rewinding={city.rewinding} />
      <p className={`caption ${demo.on ? 'demo' : ''}`}>{caption}</p>
      <Cooldown until={city.cooldownUntil} />
      <button
        className={`rewind ${demo.on && demo.caption === 'rewind' ? 'hint' : ''}`}
        onClick={city.rewind}
        disabled={demo.on || city.rewinding || city.shown.size === 0}
      >
        ⏪ Rewind
      </button>
      <History events={city.events} />
      <footer>
        Every tap is saved in Supabase and replayed live for everyone. Map data {CREDIT}.
      </footer>
    </main>
  )
}
