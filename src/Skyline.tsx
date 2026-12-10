import { memo } from 'react'
import { BLOCKS, COLS, ROWS, type Block, type BlockStyle } from './city'
import { MAX_H, TILE_H, TILE_W, footprint, poly, pt, up, windows, type Pt } from './iso'


type Palette = { top: string; left: string; right: string; lit: string }

const PALETTE: Record<Exclude<BlockStyle, 'lake'>, Palette> = {
  tower: { top: '#64748b', left: '#334155', right: '#1e293b', lit: '#fbbf24' },
  black: { top: '#374151', left: '#1f2937', right: '#111827', lit: '#fde68a' },
  gold: { top: '#d97706', left: '#b45309', right: '#78350f', lit: '#fde047' },
  brick: { top: '#b45309', left: '#9a3412', right: '#7c2d12', lit: '#fdba74' },
  civic: { top: '#cbd5e1', left: '#64748b', right: '#475569', lit: '#fef3c7' },
  dome: { top: '#e2e8f0', left: '#94a3b8', right: '#64748b', lit: '#fef3c7' },
  cn: { top: '#cbd5e1', left: '#94a3b8', right: '#64748b', lit: '#ef4444' },
}

// Lake extends this many rows past the south edge of the city.
const LAKE_ROWS = 2
const PAD = 16
const minX = -ROWS * (TILE_W / 2) - PAD
const maxX = COLS * (TILE_W / 2) + PAD
const minY = -MAX_H - PAD
const maxY = ((ROWS + LAKE_ROWS + COLS) * TILE_H) / 2 + PAD
export const VIEWBOX = `${minX} ${minY} ${maxX - minX} ${maxY - minY}`

function Box({ b, h, pal }: { b: Block; h: number; pal: Palette }) {
  const f = footprint(b.col, b.row)
  return (
    <>
      <polygon points={poly([f.w, f.s, up(f.s, h), up(f.w, h)])} fill={pal.left} />
      <polygon points={poly([f.s, f.e, up(f.e, h), up(f.s, h)])} fill={pal.right} />
      <polygon points={poly([up(f.n, h), up(f.e, h), up(f.s, h), up(f.w, h)])} fill={pal.top} />
      {[...windows(f.w, f.s, h, b.id), ...windows(f.s, f.e, h, b.id + 3)].map((q, i) => (
        <polygon key={i} className="win" points={poly(q)} fill={pal.lit} style={{ animationDelay: `${(i % 7) * 60}ms` }} />
      ))}
    </>
  )
}

function CnTower({ b }: { b: Block }) {
  const [x, y] = footprint(b.col, b.row).c
  const h = MAX_H
  return (
    <>
      <polygon points={poly([[x - 9, y], [x + 9, y], [x + 2.5, y - h * 0.9], [x - 2.5, y - h * 0.9]])} fill="#cbd5e1" />
      <polygon points={poly([[x, y], [x + 9, y], [x + 2.5, y - h * 0.9], [x, y - h * 0.9]])} fill="#94a3b8" />
      <ellipse cx={x} cy={y - h * 0.62} rx={13} ry={6} fill="#e2e8f0" />
      <rect x={x - 12} y={y - h * 0.62} width={24} height={8} rx={3} fill="#475569" />
      <rect className="win" x={x - 10} y={y - h * 0.62 + 2} width={20} height={3} fill="#ef4444" />
      <rect x={x - 1} y={y - h} width={2} height={h * 0.12} fill="#e2e8f0" />
      <circle className="win" cx={x} cy={y - h} r={2.2} fill="#ef4444" />
    </>
  )
}

function Dome({ b, h, pal }: { b: Block; h: number; pal: Palette }) {
  const f = footprint(b.col, b.row, 0.06)
  const base = Math.max(10, h * 0.5)
  const [x, y] = f.c
  return (
    <>
      <polygon points={poly([f.w, f.s, up(f.s, base), up(f.w, base)])} fill={pal.left} />
      <polygon points={poly([f.s, f.e, up(f.e, base), up(f.s, base)])} fill={pal.right} />
      <ellipse cx={x} cy={y - base} rx={TILE_W * 0.42} ry={TILE_H * 0.42} fill="#94a3b8" />
      <path d={`M ${x - TILE_W * 0.42} ${y - base} A ${TILE_W * 0.42} ${TILE_W * 0.3} 0 0 1 ${x + TILE_W * 0.42} ${y - base}`} fill={pal.top} />
      <rect className="win" x={x - 14} y={y - base + 3} width={28} height={3} fill={pal.lit} />
    </>
  )
}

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

type Props = {
  demolished: ReadonlySet<number>
  onTap?: (block: Block) => void
  pulse?: number | null // block id showing a fake tap (attract mode)
  ping?: { id: number; block: number } | null // someone else just demolished this block
}

function CityView({ demolished, onTap, pulse, ping }: Props) {
  // Painter's order: back (north-west) first so nearer blocks overlap correctly.
  const order = [...BLOCKS].sort((a, b) => a.row + a.col - (b.row + b.col) || a.col - b.col)
  const lake: Pt[] = [pt(0, 0), pt(COLS, 0), pt(COLS, ROWS + LAKE_ROWS), pt(0, ROWS + LAKE_ROWS)]

  return (
    <svg className="city" viewBox={VIEWBOX} role="img" aria-label="A miniature Toronto. Tap a block to demolish it.">
      <polygon points={poly(lake)} fill="#0c2a4a" />
      {BLOCKS.filter((b) => b.style !== 'lake').map((b) => {
        const f = footprint(b.col, b.row, 0)
        return <polygon key={b.id} points={poly([f.n, f.e, f.s, f.w])} fill="#1e293b" stroke="#1e293b" strokeWidth={1} />
      })}
      {order.map((b) => {
        if (b.style === 'lake') return null
        const down = demolished.has(b.id)
        const h = Math.max(14, b.height * MAX_H)
        const pal = PALETTE[b.style]
        return (
          <g
            key={b.id}
            className="lot"
            role="button"
            aria-label={down ? `${b.name}, demolished` : `Demolish ${b.name}`}
            onClick={down || !onTap ? undefined : () => onTap(b)}
          >
            <Rubble b={b} />
            <g className={down ? 'bldg down' : 'bldg'}>
              {b.style === 'cn' ? <CnTower b={b} /> : b.style === 'dome' ? <Dome b={b} h={h} pal={pal} /> : <Box b={b} h={h} pal={pal} />}
            </g>
            {down && <Dust key={`dust-${b.id}`} b={b} />}
            {pulse === b.id && <circle className="pulse" cx={footprint(b.col, b.row).c[0]} cy={footprint(b.col, b.row).c[1] - 10} r={14} />}
          </g>
        )
      })}
      {ping && <Ping key={ping.id} block={ping.block} />}
    </svg>
  )
}

export const City = memo(CityView)
