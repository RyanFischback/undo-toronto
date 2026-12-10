// Attract mode: a short local demo on first load, taught by doing. It never touches the database.
// A ghost finger cracks a building with three taps until it falls, fells the next easiest one, then hits Rewind
// and both rise again. The CN Tower stays standing throughout, so the preview always reads as Toronto.
import { useEffect, useState } from 'react'
import { BLOCKS, ROWS, type Block } from './city'
import { HP } from './useCity'

export type Caption = 'tap' | 'crew' | 'rewind' | null
export type Hand = { block: number | null; rewind: boolean; pressKey: number }
type Frame = { down: Set<number>; damage: Map<number, number>; hand: Hand | null; caption: Caption }

/** Nearest the lake first (row + col), then closest to the centre line, so the demo plays where it's seen. */
const frontFirst = (a: Block, b: Block) =>
  b.row + b.col - (a.row + a.col) || Math.abs(a.col - a.row) - Math.abs(b.col - b.row)
const pick = (ok: (b: Block) => boolean) => BLOCKS.filter((b) => HP.has(b.id) && ok(b)).sort(frontFirst)[0]?.id ?? null
/** The front half of the city, where nothing taller stands between the block and the viewer. */
const front = (b: Block) => b.row + b.col >= ROWS

/** A plain tower (not a landmark) that takes 3 hits: Queen's Quay Terminal, front row by the lake. */
const MID = pick((b) => b.style === 'tower' && HP.get(b.id) === 3)
/**
 * The easiest block you can see, other than MID: Scotiabank Arena (3 hits), front centre. The only 2-hit
 * block, Kensington Market, sits at the back behind taller towers, so its fall wouldn't show.
 */
const easiest = Math.min(...BLOCKS.filter((b) => front(b) && b.id !== MID).map((b) => HP.get(b.id) ?? Infinity))
const SMALL = pick((b) => front(b) && b.id !== MID && HP.get(b.id) === easiest)

const TAP_GAP = 350

/** The whole demo as a list of timed frames, built once from the real hit points. */
const FRAMES: { at: number; f: Frame }[] = (() => {
  const out: { at: number; f: Frame }[] = []
  let f: Frame = { down: new Set(), damage: new Map(), hand: null, caption: 'tap' } // whole and lit
  let presses = 0
  const set = (at: number, change: Partial<Frame>) => { f = { ...f, ...change }; out.push({ at, f }) }
  /** Hover over a block, then tap it until it falls. Returns when it fell. */
  const fell = (block: number, from: number) => {
    set(from, { hand: { block, rewind: false, pressKey: presses } })
    const hp = HP.get(block) ?? 1
    let t = from + 500
    for (let n = 1; n <= hp; n++, t += TAP_GAP) {
      const damage = new Map(f.damage)
      const down = new Set(f.down)
      if (n < hp) damage.set(block, n / hp)
      else { damage.delete(block); down.add(block) }
      set(t, { damage, down, hand: { block, rewind: false, pressKey: ++presses } })
    }
    return t - TAP_GAP
  }

  const felled: number[] = []
  let t = 400
  if (MID !== null) { t = fell(MID, t) + 700; felled.push(MID) }
  if (SMALL !== null) {
    set(t, { caption: 'crew' })
    t = fell(SMALL, t) + 650
    felled.push(SMALL)
  }
  set(t, { caption: 'rewind', hand: { block: null, rewind: true, pressKey: presses } })
  t += 600
  set(t, { hand: { block: null, rewind: true, pressKey: ++presses } })
  // Like the real Rewind: most recently felled first.
  for (const block of felled.reverse()) {
    t += 320
    const down = new Set(f.down)
    down.delete(block)
    set(t, { down })
  }
  set(t + 700, { hand: null })
  return out
})()

const END_MS = 7000
const WHOLE: Frame = { down: new Set(), damage: new Map(), hand: null, caption: 'tap' }
const OFF: Frame = { ...WHOLE, caption: null }

export function useAttract() {
  const [on, setOn] = useState(true)
  const [i, setI] = useState(-1)

  useEffect(() => {
    if (!on) return
    const timers = FRAMES.map(({ at }, k) => window.setTimeout(() => setI(k), at))
    timers.push(window.setTimeout(() => setOn(false), END_MS))
    return () => timers.forEach(clearTimeout)
  }, [on])

  const live = on ? (FRAMES[i]?.f ?? WHOLE) : OFF
  // The ghost hand draws its own ripple; City's amber pulse ring isn't used by this demo.
  return { on, down: live.down, damage: live.damage, pulse: null as number | null, hand: live.hand, caption: live.caption, stop: () => setOn(false) }
}

export const IDLE_HINT_MS = 6000

/**
 * After IDLE_HINT_MS without a tap, the easiest visible block (SMALL) to point the ghost hand at; otherwise null.
 * `lastTapAt` is the time (Date.now()) of the latest tap, 0 if none. Pass `down` to skip it once it has fallen.
 */
export function useIdleHint(active: boolean, lastTapAt: number, down?: ReadonlySet<number>): number | null {
  const [idleSince, setIdleSince] = useState<number | null>(null) // the lastTapAt that went quiet
  useEffect(() => {
    if (!active) return
    const t = window.setTimeout(() => setIdleSince(lastTapAt), IDLE_HINT_MS)
    return () => clearTimeout(t)
  }, [active, lastTapAt])
  if (!active || idleSince !== lastTapAt || SMALL === null || down?.has(SMALL)) return null
  return SMALL
}
