import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { BLOCKS, CREDIT } from './city'
import { City } from './Skyline'
import { CityLife } from './CityLife'
import { GoldenLayer, useGolden } from './Golden'
import { Leaderboard } from './Leaderboard'
import { RewindOverlay } from './RewindOverlay'
import { Snow } from './Snow'
import { TurfTint, turfScore } from './Turf'
import { copy } from './copy'
import { qrMatrix } from './qr'
import { configError, type CityEvent } from './supabase'
import { HP, nameOf, useCity } from './useCity'
import './index.css'
import './bigscreen.css'

// The projector view (?screen): the shared city big, and a QR code so the room joins from their phones.
// Read-only: it never inserts anything, and nothing on it can be tapped.

const JOIN_URL = 'https://undo-toronto.vercel.app'
const QUIET = 4 // light modules around the code, as the QR spec asks
const IDLE_MS = 30_000
const BUILDINGS = BLOCKS.filter((b) => b.style !== 'lake').length

/** The join code as SVG: one rect per horizontal run of dark modules, on a white quiet zone. */
function JoinCode(): JSX.Element {
  const { size, runs } = useMemo(() => {
    const m = qrMatrix(JOIN_URL)
    const runs: { x: number; y: number; w: number }[] = []
    m.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) continue
        const start = x
        while (x + 1 < row.length && row[x + 1]) x++
        runs.push({ x: start + QUIET, y: y + QUIET, w: x - start + 1 })
      }
    })
    return { size: m.length + QUIET * 2, runs }
  }, [])
  return (
    <svg className="bs-qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label={`QR code for ${JOIN_URL}`}>
      <rect width={size} height={size} fill="#fff" />
      {runs.map((r) => <rect key={`${r.x},${r.y}`} x={r.x} y={r.y} width={r.w} height={1} fill="#000" />)}
    </svg>
  )
}

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })

/** Buildings falling (their last hit) and Rewinds, oldest first. Same rule as App's history. */
function moments(events: CityEvent[]): CityEvent[] {
  const hits = new Map<number, number>()
  const out: CityEvent[] = []
  for (const e of events) {
    if (e.kind === 'rewind') { hits.clear(); out.push(e); continue }
    if (e.kind !== 'demolish' || e.block === null || !HP.has(e.block)) continue
    const n = (hits.get(e.block) ?? 0) + 1
    hits.set(e.block, n)
    if (n === HP.get(e.block)) out.push(e)
  }
  return out
}

function History({ events, ready }: { events: CityEvent[]; ready: boolean }): JSX.Element {
  const items = moments(events).slice(-6).reverse()
  return (
    <section className="bs-history" aria-label="History">
      <div className="bs-label"><span>History</span><span className="live"><i aria-hidden />Live</span></div>
      <ol aria-live="polite">
        {ready && items.length === 0 && <li className="empty">The city is whole. Scan the code and topple the first block.</li>}
        {items.map((e) => {
          const who = e.name || 'Someone'
          return (
            <li key={e.id} className={`ev-${e.kind}`}>
              <time>{clock(e.created_at)}</time>
              <span>{e.kind === 'rewind' ? `${who} hit Rewind. Toronto rebuilt` : `${who} toppled ${nameOf(e.block)}`}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** The same slam headline as App: landmark falls and golden wins. */
function useHeadline() {
  const [h, setH] = useState<{ key: number; text: string; who: string } | null>(null)
  useEffect(() => {
    if (!h) return
    const t = setTimeout(() => setH(null), 1800)
    return () => clearTimeout(t)
  }, [h])
  const say = (text: string, who: string) => setH({ key: Date.now(), text, who })
  return { headline: h, say }
}

/** True once nothing has happened in the city for 30 s; `wake` marks activity. */
function useIdle() {
  const [lastActivity, setLastActivity] = useState(() => Date.now())
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setIdle(true), IDLE_MS)
    return () => clearTimeout(t)
  }, [lastActivity])
  const wake = () => { setLastActivity(Date.now()); setIdle(false) }
  return { idle, wake }
}

export function BigScreen(): JSX.Element {
  const { idle, wake } = useIdle()
  const city = useCity('', (rows) => { if (rows.length) wake() })
  const error = configError ?? city.error
  const { headline, say } = useHeadline()

  // Everyone on the big screen is someone else, so every landmark that falls gets its headline.
  useEffect(() => {
    const hit = city.othersHit
    if (!hit?.felled) return
    const text = copy.headline(nameOf(hit.block))
    if (text) say(text, `${hit.name} did that.`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city.othersHit])

  const golden = useGolden(city.events, city.shown)
  const goldenSeen = useRef<number | null>(null)
  useEffect(() => {
    if (golden.block !== null) goldenSeen.current = golden.block
    if (golden.won && golden.won.block === goldenSeen.current) {
      goldenSeen.current = null
      say('GOLDEN!', `${golden.won.name} toppled the gold building.`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [golden.block, golden.won])

  const down = city.shown.size
  // This screen is in the presence count too; the room is everyone else.
  const players = Math.max(0, city.people - 1)

  return (
    <main className="bs">
      {error && <div className="banner" role="alert">⚠ {error}</div>}
      <Snow intensity={down / BUILDINGS} reverse={city.rewinding} />
      <RewindOverlay active={city.rewinding && !city.countdownAt} startedAt={city.rewindRun?.at ?? 0} />

      <div className="stage bs-stage">
        <h1 className="bs-title">Undo Toronto</h1>
        {headline && (
          <div key={headline.key} className="headline" role="status">
            <strong>{headline.text}</strong>
            <span>{headline.who}</span>
          </div>
        )}
        <City
          demolished={city.shown}
          ping={city.othersHit}
          damage={city.damage}
          overlay={(
            <>
              <TurfTint owner={turfScore(city.events).owner} />
              <GoldenLayer golden={golden.block} wonBlock={golden.won?.block ?? null} />
              <CityLife rubble={city.shown} rewinding={city.rewinding} />
            </>
          )}
        />
        <footer>Live from Supabase · Map data {CREDIT}</footer>
      </div>

      <aside className="bs-side">
        <section className={`bs-join${idle ? ' idle' : ''}`} aria-label="Join">
          <JoinCode />
          <div className="bs-join-text">
            <strong>Scan to join</strong>
            <span className="bs-url">undo-toronto<wbr />.vercel.app</span>
            <span className="bs-people"><i aria-hidden />{players} {players === 1 ? 'person' : 'people'} here</span>
          </div>
        </section>
        <div className="bs-board"><Leaderboard events={city.events} me="" /></div>
        <History events={city.events} ready={city.ready} />
        <section className={`bs-progress${city.rewinding ? ' rewinding' : ''}`} aria-label="City demolished">
          <div className="bs-label">
            <span>{city.rewinding ? 'Rewinding…' : 'City demolished'}</span>
            <b>{down} / {BUILDINGS}</b>
          </div>
          <div className="bs-track"><i style={{ transform: `scaleX(${Math.min(1, down / BUILDINGS)})` }} /></div>
        </section>
      </aside>
    </main>
  )
}
