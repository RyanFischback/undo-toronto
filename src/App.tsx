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
import { RewindCrane, RewindToast, pickCraneBlock } from './RewindEnd'
import { copy } from './copy'
import { useAttract, useIdleHint } from './attract'
import { GhostHand } from './GhostHand'
import { RushHourLayer, useRushHour } from './RushHour'
import { TallyRibbon, useTally } from './Tally'
import { EdgeWalk, EggToast, LakeEggs, useEdgeWalk, useRaccoonEgg } from './EasterEggs'
import { configError } from './supabase'
import { CLIENT_ID, HP, nameOf, useCity, type Cooldown as CooldownState } from './useCity'
import { NameChip, NamePrompt, useName, useNameChosen } from './Names'
import { Brag } from './Brag'
import { LastHit } from './LastHit'
import { Leaderboard } from './Leaderboard'
import type { CityEvent } from './supabase'
import './index.css'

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
      {left > 0 && (state?.what === 'rewind' ? copy.cooldownRewind(left) : copy.cooldownTap(left))}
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

function useHeadline() {
  const [h, setH] = useState<{ key: number; text: string; who: string } | null>(null)
  useEffect(() => {
    if (!h) return
    const t = setTimeout(() => setH(null), 1800)
    return () => clearTimeout(t)
  }, [h])
  const announce = (block: number, who: string) => {
    const text = copy.headline(nameOf(block))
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
  // Rush Hour needs every row as it arrives; it is fed through a ref because it's created after the city.
  const feedRush = useRef<(rows: CityEvent[]) => void>(() => {})
  const city = useCity(name, (rows) => feedRush.current(rows))
  const rush = useRushHour(city.people)
  const tally = useTally()
  useEffect(() => { feedRush.current = (rows) => { rush.feed(rows); tally.feed(rows) } }, [rush.feed, tally.feed])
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

  // Every 1,000th hit of the day gets a headline.
  useEffect(() => {
    const m = tally.milestone
    if (m) say(`HIT #${m.n.toLocaleString('en-CA')} TODAY`, `${m.mine ? 'You' : m.name} landed it.`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tally.milestone?.n])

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
  // Easter eggs on the scenery: the lake, the raccoon, the CN Tower EdgeWalk.
  const [eggToast, setEggToast] = useState<{ text: string | null; id: number }>({ text: null, id: 0 })
  const onEggToast = (text: string) => setEggToast((t) => ({ text, id: t.id + 1 }))
  const raccoon = useRaccoonEgg(onEggToast)
  const edge = useEdgeWalk(onEggToast)
  // Nobody tapping for a while: the ghost hand points at an easy building again.
  const [lastTapAt, setLastTapAt] = useState(() => Date.now())
  const idleHint = useIdleHint(!demo.on && city.ready && !city.rewinding, lastTapAt, city.shown)
  const starter = useStarterBlock(city.hits, myTaps)
  const [firstWin, setFirstWin] = useState(false)
  const tap = (id: number) => {
    const r = city.demolish(id)
    if (!r.sent) return
    setLastTapAt(Date.now())
    edge.onHit(id)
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

  const DEMO_CAPTION = { tap: 'Tap a building until it falls', crew: 'Big ones take a crew', rewind: 'Rewind rebuilds it for everyone' } as const
  const caption = demo.on
    ? DEMO_CAPTION[demo.caption ?? 'tap']
    : city.rewinding
      ? 'Rewinding Toronto…'
      : 'Tap a building until it falls. Big ones take a crew.'

  return (
    <main className="app" onPointerDown={() => { unlockAudio(); startAmbient(); if (demo.on) demo.stop() }}>
      {error && <div className="banner" role="alert">⚠ {error}</div>}
      <Snow intensity={downCount / BUILDINGS} reverse={city.rewinding} />
      <ReactionLayer reaction={city.reaction} />
      {!demo.on && <RushHourLayer rush={rush} />}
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
        <EggToast {...eggToast} />
        {!demo.on && <RewindToast rewinding={city.rewinding} />}
        {headline && (
          <div key={headline.key} className="headline" role="status">
            <strong>{headline.text}</strong>
            <span>{headline.who}</span>
          </div>
        )}
        <City
          demolished={demo.on ? demo.down : city.shown}
          onTap={demo.on ? undefined : (b) => tap(b.id)}
          pulse={null}
          ping={demo.on ? null : city.othersHit}
          damage={demo.on ? demo.damage : city.damage}
          overlay={demo.on ? (demo.hand && <GhostHand block={demo.hand.block} pressKey={demo.hand.pressKey} />) : (
            <>
              <TurfTint owner={turfScore(city.events).owner} />
              <GoldenLayer golden={golden.block} wonBlock={golden.won?.block ?? null} />
              <StarterGlow block={starter} hitsOnIt={city.hits.get(starter ?? -1) ?? 0} />
              <LakeEggs onToast={onEggToast} />
              <CityLife rubble={city.shown} rewinding={city.rewinding} onShoo={raccoon.onShoo} />
              <EdgeWalk active={edge.active && !city.shown.has(25)} />
              {idleHint !== null && <GhostHand block={idleHint} pressKey={0} loop />}
              <RewindCrane rewinding={city.rewinding} craneBlock={pickCraneBlock(city.rewindRun?.at ?? 0)} />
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
              className={`rewind ${demo.on && demo.hand?.rewind ? 'hint' : ''}`}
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
        <footer><TallyRibbon tally={tally} />Saved in Supabase, live for everyone · Map data {CREDIT}</footer>
      </aside>
    </main>
  )
}
