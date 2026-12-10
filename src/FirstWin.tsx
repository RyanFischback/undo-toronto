import { useEffect, useState, type JSX } from 'react'
import { BLOCKS } from './city'
import { footprint, poly } from './iso'
import { ART } from './landmarks'
import { VIEWBOX } from './Skyline'
import { HP } from './useCity'
import './firstwin.css'

// A newcomer's first tap should bring something down. On a first visit one low block glows and says
// "Tap me", so the first demolition takes two taps instead of a dozen on a tower.

const KEY = 'undo-toronto-firstwin'
const MAX_TAPS = 6
const PREFERRED = ['Kensington Market', 'Distillery District']
const TOAST_MS = 2200

/**
 * Starter candidates, best first: fewest hits to fall (HP 2, then HP 3 so there's still a starter
 * once Kensington Market is down), Kensington Market and Distillery District first, then by id.
 * Only plain towers and brick: landmarks have their own "hits left" banner.
 */
const CANDIDATES = BLOCKS
  .filter((b) => (b.style === 'tower' || b.style === 'brick') && (HP.get(b.id) ?? 0) >= 2 && (HP.get(b.id) ?? 0) <= 3)
  .map((b) => ({ id: b.id, hp: HP.get(b.id) ?? 2, rank: PREFERRED.includes(b.name) ? 0 : 1 }))
  .sort((a, b) => a.hp - b.hp || a.rank - b.rank || a.id - b.id)
  .map((c) => c.id)

function alreadyDone(): boolean {
  try {
    return localStorage.getItem(KEY) !== null
  } catch {
    return false // no storage: offer it this visit
  }
}

const standing = (block: number, hits: ReadonlyMap<number, number>) => (hits.get(block) ?? 0) < (HP.get(block) ?? 1)

/** First visit only (localStorage 'undo-toronto-firstwin' unset): pick a standing low block with HP 2 (prefer Kensington Market or Distillery District if standing, else any HP-2 block), sorted for stability. Returns its id, or null when done or not applicable. Marks done once that block falls or after the player's 6th tap anywhere. */
export function useStarterBlock(hits: ReadonlyMap<number, number>, myTaps: number): number | null {
  const [done, setDone] = useState(alreadyDone)
  const [block, setBlock] = useState<number | null>(null)

  // Until the player's first tap the pick follows the city (it may load, or someone may fell it first).
  // After that it stays put, so the tap that fells it counts as theirs.
  const following = !done && (myTaps === 0 || block === null)
  const next = following ? (CANDIDATES.find((id) => standing(id, hits)) ?? null) : block
  if (next !== block) setBlock(next)

  const fell = block !== null && myTaps > 0 && !standing(block, hits)
  const finished = done || fell || myTaps >= MAX_TAPS
  useEffect(() => {
    if (!finished || done) return
    try {
      localStorage.setItem(KEY, 'done')
    } catch { /* remembered for this visit only */ }
    setDone(true)
  }, [finished, done])

  return finished ? null : block
}

const LOTS = new Map(BLOCKS.map((b) => [b.id, b]))
const TOP_Y = Number(VIEWBOX.split(' ')[1]) // top edge of the city's viewBox

/** SVG <g> for City's overlay slot: soft amber glow ring pulsing on that block's footprint plus a small floating label above its roof: "Tap me" → "1 more!" after the first hit. pointer-events none. */
export function StarterGlow({ block, hitsOnIt }: { block: number | null; hitsOnIt: number }): JSX.Element | null {
  const b = block === null ? undefined : LOTS.get(block)
  const art = block === null ? undefined : ART.get(block)
  if (!b || !art || block === null) return null
  const left = Math.max(1, (HP.get(block) ?? 1) - hitsOnIt)
  const text = hitsOnIt > 0 ? `${left} more!` : 'Tap me'
  const f = footprint(b.col, b.row, 0.02)
  const labelY = Math.max(TOP_Y + 14, art.top[1] - 10)
  const width = text.length * 5 + 14

  return (
    <g className="starter" pointerEvents="none" aria-hidden="true">
      <g className="starter-ring">
        <polygon className="starter-spill" points={poly([f.n, f.e, f.s, f.w])} />
        <path className="starter-edge starter-back" d={`M${poly([f.w, f.n, f.e]).replaceAll(' ', 'L')}`} />
        <path className="starter-edge" d={`M${poly([f.w, f.s, f.e]).replaceAll(' ', 'L')}`} />
      </g>
      <g transform={`translate(${art.top[0]} ${labelY})`}>
        <g className="starter-bob">
          <g key={text} className="starter-label">
            <rect x={-width / 2} y={-9} width={width} height={14} rx={7} />
            <path d="M-3,5 L0,8.5 L3,5Z" />
            <text y={1.6} textAnchor="middle">{text}</text>
          </g>
        </g>
      </g>
    </g>
  )
}

/** HTML toast (position absolute in .stage, top ~40%, centered, pointer-events none, role=status) shown 2.2 s when the starter block falls: "Your first demolition. Toronto noticed." */
export function FirstWinToast({ show }: { show: boolean }): JSX.Element | null {
  const [seen, setSeen] = useState(false)
  const [visible, setVisible] = useState(false)
  if (show !== seen) {
    setSeen(show)
    if (show) setVisible(true)
  }
  useEffect(() => {
    if (!visible) return
    const t = window.setTimeout(() => setVisible(false), TOAST_MS)
    return () => clearTimeout(t)
  }, [visible])

  // The live region stays mounted so screen readers announce the message when it appears.
  return (
    <div className="firstwin" role="status" aria-live="polite">
      {visible && (
        <p className="firstwin-toast">
          <span className="firstwin-title">Your first demolition.</span>
          <span className="firstwin-line">Toronto noticed.</span>
        </p>
      )}
    </div>
  )
}
