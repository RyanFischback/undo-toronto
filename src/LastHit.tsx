import type { JSX } from 'react'
import { BLOCKS } from './city'
import { HP } from './useCity'
import './lasthit.css'

/** Landmarks in priority order: when several are close, the first one wins the banner. */
const LANDMARK_NAMES = [
  'CN Tower',
  'Rogers Centre',
  'First Canadian Place',
  'City Hall',
  'Union Station',
  'Scotiabank Arena',
  'Royal Bank Plaza',
  'TD Centre',
  'Eaton Centre',
] as const

const LANDMARKS: { id: number; name: string }[] = LANDMARK_NAMES.flatMap((name) => {
  const block = BLOCKS.find((b) => b.name === name)
  return block ? [{ id: block.id, name: block.name }] : []
})

/** Turn useCity's `damage` (fraction of HP, 0..1, standing blocks only) back into hits landed. */
export function hitsFromDamage(damage: ReadonlyMap<number, number>): Map<number, number> {
  const hits = new Map<number, number>()
  for (const [block, fraction] of damage) {
    const hp = HP.get(block) ?? 1
    hits.set(block, Math.round(fraction * hp))
  }
  return hits
}

/** First landmark (by priority) that is exactly `left` hits from coming down. Untouched blocks never count. */
function closest(hits: ReadonlyMap<number, number>, left: number) {
  for (const l of LANDMARKS) {
    const n = hits.get(l.id) ?? 0
    const hp = HP.get(l.id) ?? 1
    if (n > 0 && n < hp && hp - n === left) return l
  }
  return null
}

/** hits = Map<block, hits landed since last rewind> for standing buildings. Shows a slim banner at the top of the city (position absolute inside .stage, which is position: relative; pointer-events none) for the most important landmark that has exactly 1 hit left: "CN TOWER · 1 HIT LEFT" in amber mono with a heartbeat pulse (scale 1→1.06, ~1.2 Hz), and a small "2 HITS LEFT" calmer variant if none is at 1 but a landmark is at 2. Landmarks (priority order): CN Tower, Rogers Centre, First Canadian Place, City Hall, Union Station, Scotiabank Arena, Royal Bank Plaza, TD Centre, Eaton Centre — match names from BLOCKS (check the exact spellings in src/city.ts). Hidden otherwise. role=status, aria-live polite. */
export function LastHit({ hits }: { hits: ReadonlyMap<number, number> }): JSX.Element | null {
  const one = closest(hits, 1)
  const two = one ? null : closest(hits, 2)
  const target = one ?? two
  const left = one ? 1 : 2

  // The live region stays mounted so screen readers announce when a landmark gets close.
  return (
    <div className="lasthit" role="status" aria-live="polite">
      {target && (
        <p key={`${target.id}-${left}`} className={one ? 'lasthit-pill lasthit-one' : 'lasthit-pill lasthit-two'}>
          <span className="lasthit-name">{target.name}</span>
          <span className="lasthit-dot" aria-hidden="true">·</span>
          <span>{left === 1 ? '1 hit left' : '2 hits left'}</span>
        </p>
      )}
    </div>
  )
}
