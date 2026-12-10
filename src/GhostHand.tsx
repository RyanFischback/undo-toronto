import type { JSX } from 'react'
import { ART } from './landmarks'
import './ghosthand.css'

/**
 * A soft white pointing finger for City's overlay slot (iso coordinates), hovering over a block's roof.
 * Each new `pressKey` presses it down once with a ripple at the touch point. `loop` makes it tap slowly
 * on its own (the idle hint). Nothing is drawn without a block, e.g. while the demo points at Rewind.
 */
export function GhostHand({ block, pressKey, loop = false }: { block: number | null; pressKey: number; loop?: boolean }): JSX.Element | null {
  const roof = block === null ? undefined : ART.get(block)?.top
  if (!roof) return null
  return (
    <g className={loop ? 'ghost-hand loop' : 'ghost-hand'} style={{ transform: `translate(${roof[0]}px, ${roof[1]}px)` }} aria-hidden>
      {(pressKey > 0 || loop) && <ellipse key={`r${pressKey}`} className="gh-ring" rx={11} ry={5.5} />}
      <g className="gh-hand" transform="translate(0 -7)">
        <g key={`p${pressKey}`} className="gh-press">
          {/* Fingertip at (0, 0), the hand above it, tipped as if reaching in from the upper right. */}
          <g transform="rotate(24) scale(1.5)">
            <path d="M-3.4,-1.5 Q-3.4,1.6 0,1.6 Q3.4,1.6 3.4,-1.5 V-16 H-3.4 Z" />
            <path d="M-5,-15 Q-5.5,-29 2,-30 H8.5 Q13,-30 13,-24 V-17 Q13,-12 7,-12 H-1 Q-5,-12 -5,-15 Z" />
            <path className="gh-crease" d="M3.4,-16.5 V-27 M8,-16.5 V-27" />
          </g>
        </g>
      </g>
    </g>
  )
}
