import { useEffect, useRef, useState } from 'react'
import { BLOCKS, CREDIT } from './city'
import { City } from './Skyline'
import { CityLife } from './CityLife'
import { TurfTint, turfScore } from './Turf'
import { Progress } from './Progress'
import { RewindOverlay } from './RewindOverlay'
import { comboChime, hit, isMuted, playBatch, rewindSound, setMuted, topple, unlockAudio } from './fx'
import { ComboBadge, useCombo } from './Combo'
import { ReactionBar, ReactionLayer } from './Reactions'
import { Finale } from './Finale'
import { Snow } from './Snow'
import { Lightshow } from './Lightshow'
import { Achievements } from './Achievements'
import { ambientRewind, setDestruction, startAmbient } from './ambient'
import { GoldenLayer, goldenChime, useGolden } from './Golden'
import { TurfBar } from './Turf'
import { FirstWinToast, StarterGlow, useStarterBlock } from './FirstWin'
import { configError } from './supabase'
import { CLIENT_ID, HP, nameOf, useCity, type Cooldown as CooldownState } from './useCity'
import { NameChip, NamePrompt, useName, useNameChosen } from './Names'
import { Brag } from './Brag'
import { LastHit } from './LastHit'
import { Leaderboard } from './Leaderboard'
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

/** Empty when idle, so the dock's single message slot falls back to the caption. */
function Cooldown({ state }: { state: CooldownState | null }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  const left = state ? Math.ceil((state.until - now) / 1000) : 0
  return (
    <div className="cooldown" role="status">
      {left > 0 && (state?.what === 'rewind' ? `Rewind is cooling down: ${left}s` : `Easy there. You can demolish again in ${left}s`)}
    </div>
  )
}

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

/** The moments that matter: a building falling (the last hit) and Rewinds. */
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

const whoOf = (e: CityEvent) => (e.client_id === CLIENT_ID ? 'You' : e.name || 'Someone')

/** The latest history, read from Postgres on load and kept live by Realtime. */
function History({ events, ready }: { events: CityEvent[]; ready: boolean }) {
  const items = moments(events).slice(-5).reverse()
  return (
    <section className="history" aria-label="History">
      <div className="history-head">
        <span>History</span>
        <span className="live"><i aria-hidden />Live</span>
      </div>
      <ol aria-live="polite">
        {ready && items.length === 0 && <li className="empty">The city is whole. Be the first to topple a block.</li>}
        {items.map((e) => {
          const who = whoOf(e)
          return (
            <li key={e.id} className={`ev-${e.kind}`}>
              <time>{clock(e.created_at)}</time>
              <span>
                {e.kind === 'rewind' ? `${who} hit Rewind. Toronto rebuilt` : `${who} toppled ${nameOf(e.block)}`}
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
  const announce = (block: number, who: string) => {
    const text = HEADLINE[nameOf(block)]
    if (text) setH({ key: Date.now(), text, who: `${who} did that.` })
  }
  const say = (text: string, who: string) => setH({ key: Date.now(), text, who })
  return { headline: h, announce, say }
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
  const [name, setName] = useName()
  const nameChosen = useNameChosen()
  const city = useCity(name)
  const demo = useAttract()
  const error = configError ?? city.error
  const { kick, shake } = useShake()
  const { headline, announce, say } = useHeadline()
  const combo = useCombo()

  // Sound for what other people do, and for every Rewind.
  useEffect(() => {
    if (!city.othersHit) return
    if (city.othersHit.felled) announce(city.othersHit.block, city.othersHit.name)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city.othersHit])
  useEffect(() => { if (city.rewindRun) { rewindSound(city.rewindRun.ms); ambientRewind(city.rewindRun.ms) } }, [city.rewindRun])
  useEffect(() => { if (city.othersBatch) playBatch(city.othersBatch.blocks) }, [city.othersBatch])

  const downCount = demo.on ? demo.down.size : city.shown.size
  useEffect(() => { setDestruction(downCount / BUILDINGS) }, [downCount])

  // Golden Block: the same rare gold building on every phone; a headline when it falls while we watch.
  const golden = useGolden(city.events, city.shown)
  const goldenSeen = useRef<number | null>(null)
  useEffect(() => {
    if (golden.block !== null) goldenSeen.current = golden.block
    if (golden.won && golden.won.block === goldenSeen.current) {
      goldenSeen.current = null
      goldenChime()
      say('GOLDEN!', `${golden.won.mine ? 'You' : golden.won.name} toppled the gold building.`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [golden.block, golden.won])

  // First visit: a glowing starter building that falls in a couple of taps.
  const [myTaps, setMyTaps] = useState(0)
  const starter = useStarterBlock(city.hits, myTaps)
  const [firstWin, setFirstWin] = useState(false)
  const tap = (id: number) => {
    const r = city.demolish(id)
    if (!r.sent) return
    setMyTaps((t) => t + 1)
    if (r.fells && id === starter) setFirstWin(true)
    const n = combo.register()
    hit(Math.min(12, n - 1))
    if (n % 5 === 0) comboChime(n)
    shake()
    if (r.fells) { topple(); announce(id, 'You') }
  }

  // The finale plays only when this screen saw the city go from standing to fully down.
  const fallen = !demo.on && city.ready && downCount === BUILDINGS && !city.rewinding
  const [sawStanding, setSawStanding] = useState(false)
  useEffect(() => { if (city.ready && !demo.on && downCount < BUILDINGS) setSawStanding(true) }, [city.ready, demo.on, downCount])

  const caption = demo.on
    ? demo.caption === 'rewind'
      ? 'Hit Rewind and Toronto rebuilds itself, live for everyone'
      : 'Tap any block to demolish it'
    : city.rewinding
      ? 'Rewinding Toronto…'
      : 'Tap a building until it falls. Big ones take a crew.'

  return (
    <main className="app" onPointerDown={() => { unlockAudio(); startAmbient(); if (demo.on) demo.stop() }}>
      {error && <div className="banner" role="alert">⚠ {error}</div>}
      <Snow intensity={downCount / BUILDINGS} reverse={city.rewinding} />
      <ReactionLayer reaction={city.reaction} />
      <Achievements events={city.events} me={CLIENT_ID} combo={combo.count} />
      <Finale active={fallen && sawStanding} />
      <Lightshow
        phase={demo.on ? null : city.countdownAt ? 'countdown' : city.rewindRun && city.rewinding ? 'pulse' : null}
        startedAt={city.countdownAt ?? city.rewindRun?.at ?? 0}
      />
      <RewindOverlay active={city.rewinding && !city.countdownAt && !demo.on} startedAt={city.rewindRun?.at ?? 0} />
      <header className="topbar">
        <h1>Undo Toronto</h1>
        <div className="topbar-right">
          {nameChosen && <NameChip name={name} onChange={setName} />}
          <MuteButton />
        </div>
      </header>

      <div className={kick ? `stage shake${kick % 2}` : 'stage'}>
        <ComboBadge count={combo.count} />
        {!demo.on && <LastHit hits={city.hits} />}
        <FirstWinToast show={firstWin} />
        {headline && (
          <div key={headline.key} className="headline" role="status">
            <strong>{headline.text}</strong>
            <span>{headline.who}</span>
          </div>
        )}
        <City
          demolished={demo.on ? demo.down : city.shown}
          onTap={demo.on ? undefined : (b) => tap(b.id)}
          pulse={demo.on ? demo.pulse : null}
          ping={demo.on ? null : city.othersHit}
          damage={demo.on ? undefined : city.damage}
          overlay={demo.on ? undefined : (
            <>
              <TurfTint owner={turfScore(city.events).owner} />
              <GoldenLayer golden={golden.block} wonBlock={golden.won?.block ?? null} />
              <StarterGlow block={starter} hitsOnIt={city.hits.get(starter ?? -1) ?? 0} />
              <CityLife rubble={city.shown} rewinding={city.rewinding} />
            </>
          )}
        />
      </div>

      <aside className="side">
        <div className="meter">
          <span className="people"><i aria-hidden />{city.people} {city.people === 1 ? 'person' : 'people'} here</span>
          <Progress down={downCount} total={BUILDINGS} rewinding={city.rewinding} />
        </div>
        <div className="dock">
          {!demo.on && <TurfBar events={city.events} me={CLIENT_ID} />}
          <div className="dock-msg">
            <p className={`caption ${demo.on ? 'demo' : ''}`}>{caption}</p>
            <Cooldown state={city.cooldown} />
            <Brag events={city.events} me={CLIENT_ID} />
          </div>
          <div className="dock-controls">
            <button
              className={`rewind ${demo.on && demo.caption === 'rewind' ? 'hint' : ''}`}
              onClick={city.rewind}
              disabled={demo.on || city.rewinding || city.sendingRewind || (city.shown.size === 0 && city.damage.size === 0)}
            >
              ⏪ Rewind
            </button>
            <ReactionBar onReact={city.react} />
          </div>
          {!nameChosen && <NamePrompt suggested={name} onChange={setName} />}
        </div>
        <div className="feed">
          <Leaderboard events={city.events} me={CLIENT_ID} />
          <History events={city.events} ready={city.ready} />
        </div>
        <footer>Saved in Supabase, live for everyone · Map data {CREDIT}</footer>
      </aside>
    </main>
  )
}
