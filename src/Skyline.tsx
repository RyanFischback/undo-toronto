import { memo, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { BLOCKS, COLS, ROWS, type Block } from './city'
import { MAX_H, TILE_H, TILE_W, footprint, poly, up } from './iso'
import { ART, Defs, LAKE_ROWS, Lake } from './landmarks'
import './skyline.css'

const PAD = 6
const CN = BLOCKS.find((b) => b.style === 'cn')
const minX = -ROWS * (TILE_W / 2) - PAD
const maxX = COLS * (TILE_W / 2) + PAD
const minY = (CN ? footprint(CN.col, CN.row).c[1] : 0) - MAX_H - PAD
const maxY = ((ROWS + LAKE_ROWS + COLS) * TILE_H) / 2 + PAD
export const VIEWBOX = `${minX} ${minY} ${maxX - minX} ${maxY - minY}`

// Painter's order: back (north-west) first so nearer blocks overlap correctly.
const ORDER = BLOCKS.filter((b) => b.style !== 'lake').sort((a, b) => a.row + a.col - (b.row + b.col) || a.col - b.col)

/** 0 = whole, 1 = hairline cracks, 2 = more cracks and dark windows, 3 = heavy cracks, leaning, smoking. */
const stageOf = (d: number) => (d <= 0 ? 0 : d < 0.4 ? 1 : d < 0.75 ? 2 : 3)

function Rubble({ b }: { b: Block }) {
  const f = footprint(b.col, b.row, 0.18)
  const h = 6
  const [x, y] = f.c
  return (
    <g className="rubble">
      <polygon points={poly([f.w, f.s, up(f.s, h), up(f.w, h)])} fill="#57534e" />
      <polygon points={poly([f.s, f.e, up(f.e, h), up(f.s, h)])} fill="#44403c" />
      <polygon points={poly([up(f.n, h), up(f.e, h), up(f.s, h), up(f.w, h)])} fill="#78716c" />
      <polygon points={poly([[x - 9, y - h], [x - 2, y - h - 7], [x + 3, y - h]])} fill="#a8a29e" />
      <polygon points={poly([[x + 2, y - h + 2], [x + 8, y - h - 5], [x + 12, y - h + 1]])} fill="#8a8580" />
    </g>
  )
}

function Dust({ b }: { b: Block }) {
  const [x, y] = footprint(b.col, b.row).c
  return (
    <g className="dust" aria-hidden>
      {[-14, 0, 14].map((dx, i) => (
        <circle key={i} cx={x + dx} cy={y - 8 - (i % 2) * 6} r={10} style={{ animationDelay: `${i * 70}ms` }} />
      ))}
    </g>
  )
}

/** A wisp of smoke from the roof of a block that's about to fall. */
function Smoke({ x, y }: { x: number; y: number }) {
  return (
    <g className="smoke" aria-hidden>
      {[0, 1, 2].map((i) => (
        <circle key={i} cx={x + i * 2 - 2} cy={y - i * 4} r={3 + i} style={{ animationDelay: `${i * 700}ms` }} />
      ))}
    </g>
  )
}

/** Someone else's hit, drawn above every building so it shows even behind towers. */
function Ping({ block }: { block: number }) {
  const b = BLOCKS.find((x) => x.id === block)
  if (!b) return null
  const [x, y] = footprint(b.col, b.row).c
  return (
    <g className="ping" aria-hidden>
      <rect className="beam" x={x - 2} y={y - MAX_H * 0.8} width={4} height={MAX_H * 0.8} rx={2} />
      <ellipse cx={x} cy={y} rx={TILE_W * 0.45} ry={TILE_H * 0.45} />
      <ellipse cx={x} cy={y} rx={TILE_W * 0.45} ry={TILE_H * 0.45} style={{ animationDelay: '180ms' }} />
    </g>
  )
}

type LotProps = { b: Block; down: boolean; d: number; tap: (b: Block) => void }

const Lot = memo(function Lot({ b, down, d, tap }: LotProps) {
  const art = ART.get(b.id)!
  const stage = down ? 0 : stageOf(d)
  // Count increases in damage: each one restarts the wobble by swapping between two identical animations.
  const [seen, setSeen] = useState(d)
  const [hits, setHits] = useState(0)
  if (d !== seen) {
    setSeen(d)
    if (d > seen) setHits(hits + 1)
  }
  const lean = b.id % 2 ? -1 : 1
  // The lean pivots on the lot's front corner, so the roof moves sideways by about its height × sin(3°).
  const rise = footprint(b.col, b.row, 0).s[1] - art.top[1]
  return (
    <g
      className="lot"
      role="button"
      aria-label={down ? `${b.name}, demolished` : `Demolish ${b.name}`}
      onClick={down ? undefined : () => tap(b)}
    >
      <Rubble b={b} />
      <g className={down ? 'bldg down' : 'bldg'}>
        <g className={stage === 3 ? `lean ${lean > 0 ? 'lean-r' : 'lean-l'}` : 'lean'}>
          <g className={hits ? `wob wob${hits % 2}` : 'wob'}>{art.body[stage]}</g>
        </g>
      </g>
      {stage === 3 && <Smoke x={art.top[0] + lean * rise * 0.052} y={art.top[1] - 4} />}
      {down && <Dust key={`dust-${b.id}`} b={b} />}
    </g>
  )
})

type Props = {
  demolished: ReadonlySet<number>
  onTap?: (block: Block) => void
  pulse?: number | null // block id showing a fake tap (attract mode)
  ping?: { id: number; block: number } | null // someone else just demolished this block
  damage?: ReadonlyMap<number, number> // block id → fraction of its hits taken, 0..1 (absent = 0)
  overlay?: ReactNode // drawn above everything, in iso.ts coordinates (pt, footprint)
}

function CityView({ demolished, onTap, pulse, ping, damage, overlay }: Props) {
  // A stable tap handler so each block only re-renders when its own state changes.
  const onTapRef = useRef(onTap)
  useLayoutEffect(() => { onTapRef.current = onTap })
  const tap = useCallback((b: Block) => onTapRef.current?.(b), [])
  const pulseAt = pulse == null ? null : ART.get(pulse)?.top

  return (
    <svg className="city" viewBox={VIEWBOX} role="img" aria-label="A miniature Toronto. Tap a block to demolish it.">
      <Defs />
      <Lake />
      {ORDER.map((b) => {
        const f = footprint(b.col, b.row, 0)
        return <polygon key={b.id} className="ground" points={poly([f.n, f.e, f.s, f.w])} fill="#1e293b" stroke="#1e293b" strokeWidth={1} />
      })}
      {ORDER.map((b) => (
        <Lot key={b.id} b={b} down={demolished.has(b.id)} d={damage?.get(b.id) ?? 0} tap={tap} />
      ))}
      {pulseAt && <circle className="pulse" cx={pulseAt[0]} cy={pulseAt[1]} r={14} />}
      {ping && <Ping key={ping.id} block={ping.block} />}
      {overlay && <g className="overlay">{overlay}</g>}
    </svg>
  )
}

export const City = memo(CityView)
