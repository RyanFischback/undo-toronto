import { useEffect, useState, type CSSProperties, type JSX, type MouseEvent } from 'react'
import { BLOCKS } from './city'
import { TILE_H, TILE_W, footprint, poly, pt, quads, up, type Pt } from './iso'
import './citylife.css'

// Small moving life in the city: a streetcar on the lakeshore, geese on the lake, and a raccoon in the rubble.
// Drawn in iso.ts coordinates. Only transform and opacity animate.

const SLOT_MS = 20_000 // the raccoon moves to another lot this often, on the same clock for every screen
const RUN_MS = 700 // scurry + "!" after a tap
const SHOO_MS = 10_000 // how long a shooed raccoon stays away

/** Integer hash, so every screen picks the same lot for the same 20 s slot without talking to each other. */
function hash(n: number) {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** Screen offset for moving `cols` along the west → east iso axis. */
const alongCol = (cols: number) => ({ x: (cols * TILE_W) / 2, y: (cols * TILE_H) / 2 })

// The lakeshore: the front-most row that still has land, along the land lots in it (Queens Quay).
const SHORE = Math.max(...BLOCKS.filter((b) => b.style !== 'lake').map((b) => b.row))
const SHORE_COLS = BLOCKS.filter((b) => b.row === SHORE && b.style !== 'lake').map((b) => b.col)
const TRACK_FROM = Math.min(...SHORE_COLS) + 0.1
const TRACK_TO = Math.max(...SHORE_COLS) + 1 - 0.1
const CAR = 0.72 // streetcar length, in lots
const R0 = SHORE + 0.85 // north side of the car: the street in front of the shore lots
const R1 = SHORE + 0.98

const tramRun = alongCol(TRACK_TO - TRACK_FROM - CAR)

function Streetcar({ rewinding }: { rewinding: boolean }) {
  const a = TRACK_FROM, b = TRACK_FROM + CAR, h = 7
  const sw = pt(a, R1), se = pt(b, R1), ne = pt(b, R0), nw = pt(a, R0)
  // Points on the long south face: t along the car (0..1), z height above the street.
  const side = (t: number, z: number): Pt => up([sw[0] + (se[0] - sw[0]) * t, sw[1] + (se[1] - sw[1]) * t], z)
  const windows = Array.from({ length: 6 }, (_, i): Pt[] => {
    const t0 = 0.08 + i * 0.145, t1 = t0 + 0.1
    return [side(t0, 5.8), side(t1, 5.8), side(t1, 3.9), side(t0, 3.9)]
  })
  const roof = [up(nw, h), up(ne, h), up(se, h), up(sw, h)]
  const mid = up(pt(a + CAR / 2, (R0 + R1) / 2), h)
  const rail = (r: number) => poly([pt(TRACK_FROM - 0.05, r), pt(TRACK_TO + 0.05, r)])
  const style = { '--tram-x': `${tramRun.x}px`, '--tram-y': `${tramRun.y}px` } as CSSProperties
  return (
    <g aria-hidden>
      <polyline points={rail(R0 + 0.03)} stroke="#475569" strokeWidth={0.6} fill="none" />
      <polyline points={rail(R1 - 0.03)} stroke="#475569" strokeWidth={0.6} fill="none" />
      <g className={rewinding ? 'cl-tram rev' : 'cl-tram'} style={style}>
        <polygon points={poly([sw, se, up(se, h), up(sw, h)])} fill="#da291c" />
        <polygon points={poly([side(0, 3), side(1, 3), side(1, 2), side(0, 2)])} fill="#f8fafc" />
        <path d={quads(windows)} fill="#fde68a" />
        <polygon points={poly([se, ne, up(ne, h), up(se, h)])} fill="#9f1d14" />
        <polygon points={poly([up(se, 5.8), up(ne, 5.8), up(ne, 3.6), up(se, 3.6)])} fill="#fbbf24" />
        <polygon points={poly(roof)} fill="#7f1d1d" />
        <polyline points={poly([mid, up(mid, 4), [mid[0] + 3, mid[1] - 5.5]])} stroke="#cbd5e1" strokeWidth={0.6} fill="none" />
      </g>
    </g>
  )
}

/** A Canada goose on the water, facing right at the origin (waterline). */
function GooseArt() {
  return (
    <>
      <path d="M-5.5,-2.4 L-7.4,-3.4 L-6.6,-1.4Z" fill="#1c1917" />
      <ellipse cx={0} cy={-2} rx={5.4} ry={2.4} fill="#8a7a66" />
      <path d="M-4,-1 Q0,0.4 4.4,-1.2" stroke="#e7e5e4" strokeWidth={0.8} fill="none" />
      <path d="M3.4,-3 Q4.6,-5.5 4.8,-8.2" stroke="#0c0a09" strokeWidth={1.7} strokeLinecap="round" fill="none" />
      <ellipse cx={5.6} cy={-8.6} rx={1.9} ry={1.15} fill="#0c0a09" />
      <path d="M7.3,-8.8 L8.8,-8.3 L7.3,-8.1Z" fill="#0c0a09" />
      <ellipse cx={5.1} cy={-8} rx={0.95} ry={0.6} fill="#ffffff" />
    </>
  )
}

// Two geese on the harbour lots, and one who honks across the lake now and then.
const GEESE: { at: Pt; flip: boolean; delay: number }[] = [
  { at: pt(4.45, 4.5), flip: true, delay: -0.6 },
  { at: pt(5.45, 4.35), flip: false, delay: -1.7 },
]
const HONK_FROM = pt(3.35, 5.5)
const honkRun = alongCol(1.85)

function Geese() {
  const honkStyle = { '--honk-x': `${honkRun.x}px`, '--honk-y': `${honkRun.y}px` } as CSSProperties
  return (
    <g aria-hidden>
      {GEESE.map(({ at, flip, delay }, i) => (
        <g key={i} transform={`translate(${at[0]},${at[1]})${flip ? ' scale(-1,1)' : ''}`}>
          <ellipse cx={0} cy={0.3} rx={6.5} ry={1.2} fill="#1d4f80" />
          <g className="cl-bob" style={{ animationDelay: `${delay}s` }}>
            <GooseArt />
          </g>
        </g>
      ))}
      <g transform={`translate(${HONK_FROM[0]},${HONK_FROM[1]})`}>
        <g className="cl-honker" style={honkStyle}>
          <ellipse cx={0} cy={0.3} rx={6.5} ry={1.2} fill="#1d4f80" />
          <g className="cl-bob" style={{ animationDelay: '-1.1s' }}>
            <GooseArt />
          </g>
          <text className="cl-honk" x={10} y={-12} fontSize={6.5} fontWeight={800} fill="#fef3c7">
            HONK
          </text>
        </g>
      </g>
    </g>
  )
}

/** A raccoon sitting up on the rubble, feet at the origin: masked face, ringed tail, eyeshine. */
function RaccoonArt({ brick }: { brick: boolean }) {
  return (
    <g className={brick ? 'rc-pace' : undefined}>
      {brick && <rect x={-11} y={-3} width={5.5} height={2.8} rx={0.4} fill="#c2410c" stroke="#431407" strokeWidth={0.6} />}
      <path d="M3.5,-3 C9.5,-2.5 12,-8 9.5,-13" stroke="#8a8d93" strokeWidth={4.4} strokeLinecap="round" fill="none" />
      <path d="M3.5,-3 C9.5,-2.5 12,-8 9.5,-13" stroke="#111827" strokeWidth={4.4} strokeDasharray="2 2.1" strokeDashoffset={-1} fill="none" />
      <ellipse cx={0} cy={-5} rx={5} ry={5.4} fill="#8a8d93" stroke="#0b1120" strokeWidth={0.8} />
      <ellipse cx={0} cy={-4.4} rx={2.9} ry={3.4} fill="#c4c7cc" />
      <ellipse cx={-2.6} cy={-0.7} rx={1.7} ry={1} fill="#1f2937" />
      <ellipse cx={2.6} cy={-0.7} rx={1.7} ry={1} fill="#1f2937" />
      <g className="rc-head">
        <polygon points="-5.3,-14.2 -4.2,-19.4 -1.5,-15.6" fill="#4b5563" stroke="#e5e7eb" strokeWidth={0.7} strokeLinejoin="round" />
        <polygon points="5.3,-14.2 4.2,-19.4 1.5,-15.6" fill="#4b5563" stroke="#e5e7eb" strokeWidth={0.7} strokeLinejoin="round" />
        <ellipse cx={0} cy={-12.6} rx={6} ry={4.6} fill="#9ca3af" stroke="#0b1120" strokeWidth={0.8} />
        <ellipse cx={0} cy={-14.3} rx={4.4} ry={2} fill="#f3f4f6" />
        <path d="M-6,-12.8 Q-3.2,-15 0,-12.6 Q3.2,-15 6,-12.8 Q4.8,-10.4 2.2,-10.9 Q0,-11.5 -2.2,-10.9 Q-4.8,-10.4 -6,-12.8Z" fill="#0b1120" />
        <circle cx={-2.7} cy={-12.5} r={0.85} fill="#fef08a" />
        <circle cx={2.7} cy={-12.5} r={0.85} fill="#fef08a" />
        <ellipse cx={0} cy={-9.9} rx={2.3} ry={1.6} fill="#f3f4f6" />
        <circle cx={0} cy={-10.6} r={0.8} fill="#0b1120" />
      </g>
    </g>
  )
}

type Props = { rubble: ReadonlySet<number>; rewinding: boolean; onShoo?: () => void }

/** An SVG <g> drawn in the city's coordinate space (the orchestrator puts it in City's top `overlay` slot). */
export function CityLife({ rubble, rewinding, onShoo }: Props): JSX.Element {
  const [now, setNow] = useState(() => Date.now())
  const [shoo, setShoo] = useState<{ lot: number; at: number } | null>(null)

  // Wake up at the next 20 s slot, and when a scurry or a shoo cooldown ends.
  useEffect(() => {
    const wakes = [Math.floor(now / SLOT_MS + 1) * SLOT_MS]
    if (shoo) wakes.push(shoo.at + RUN_MS, shoo.at + SHOO_MS)
    const next = Math.min(...wakes.filter((t) => t > now))
    const id = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()) + 30)
    return () => clearTimeout(id)
  }, [now, shoo])

  const slot = Math.floor(now / SLOT_MS)
  const lots = [...rubble].sort((a, b) => a - b)
  const picked = lots.length >= 3 ? lots[hash(slot) % lots.length] : undefined
  const running = shoo !== null && now < shoo.at + RUN_MS
  const away = shoo !== null && now < shoo.at + SHOO_MS
  const lot = rewinding ? undefined : shoo && running ? shoo.lot : away ? undefined : picked
  const block = lot === undefined ? undefined : BLOCKS[lot]

  const tap = (e: MouseEvent) => {
    e.stopPropagation()
    if (lot === undefined || running) return
    const at = Date.now()
    setShoo({ lot, at })
    setNow(at)
    onShoo?.()
  }

  let raccoon: JSX.Element | null = null
  if (block) {
    const [x, y] = footprint(block.col, block.row).c
    raccoon = (
      <g key={lot} transform={`translate(${x.toFixed(1)},${(y - 5).toFixed(1)})`}>
        <g className={running ? 'rc rc-out' : 'rc rc-in'}>
          <RaccoonArt brick={(hash(slot) >>> 9) % 2 === 1} />
        </g>
        {running ? (
          <text className="rc-bang" x={0} y={-22} textAnchor="middle" fontSize={11} fontWeight={900} fill="#fde047" stroke="#0b1120" strokeWidth={0.8}>
            !
          </text>
        ) : (
          <rect className="rc-hit" x={-16} y={-26} width={36} height={36} fill="transparent" role="button" aria-label="Shoo the raccoon" onClick={tap} />
        )}
      </g>
    )
  }

  return (
    <g className="citylife">
      <Geese />
      <Streetcar rewinding={rewinding} />
      {raccoon}
    </g>
  )
}
