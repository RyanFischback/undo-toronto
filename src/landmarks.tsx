// The art for every block: Toronto's landmarks and a varied set of condo towers, drawn once at load.
// Each block is built from a few iso primitives (prisms, vaults, gables, cylinders) by a Sketch,
// which also records where windows and cracks go so damage can be shown without redrawing anything.
import { cloneElement, type ReactElement, type SVGProps } from 'react'
import { BLOCKS, COLS, ROWS, type Block } from './city'
import { MAX_H, chamfer, lerp, mix, poly, pt, quads, rect, rng, sawtooth, signedArea, up, type Pt, type UV } from './iso'

export type Pal = { top: string; left: string; right: string }
/** Lit windows on a wall: `per` columns per lot width, a row every `row` px, each `tall` px high and `wide` of its column. */
type Win = { lit: string; per: number; row: number; tall: number; wide: number; skip?: number; when?: (nu: number, nv: number) => boolean }

/** A block's drawing at each damage stage (0 = whole … 3 = about to fall), plus where its roof is. */
export type Art = { body: ReactElement[]; top: Pt; z: number }

const DARK_WIN = '#0b1220'
const AMBER = '#fbbf24'

class Sketch {
  private items: { stage: number; el: ReactElement }[] = []
  private seed: number
  top: Pt
  z = 0
  readonly b: Block

  constructor(b: Block) {
    this.b = b
    this.seed = b.id * 97 + 13
    this.top = this.at(0.5, 0.5)
    // The lot itself: part of the building, so its whole visible ground is a tap target too.
    this.shape(rect(0.07, 0.07, 0.93, 0.93).map(([u, v]) => this.at(u, v)), '#223047')
  }

  at = (u: number, v: number, z = 0): Pt => up(pt(this.b.col + u, this.b.row + v), z)

  add(el: ReactElement, stage = 0) {
    this.items.push({ stage, el: cloneElement(el, { key: this.items.length }) })
  }

  shape(pts: Pt[], fill: string, extra?: SVGProps<SVGPolygonElement>) {
    this.add(<polygon points={poly(pts)} fill={fill} {...extra} />)
  }

  /** Mark the highest roof so smoke and the attract-mode pulse know where to go. */
  roofAt(p: Pt, z: number) {
    if (z >= this.z) { this.z = z; this.top = p }
  }

  /** Lit windows in three flicker groups, plus the subset that goes dark once the block is badly hit. */
  windows(shapes: Pt[][], lit: string) {
    if (!shapes.length) return
    const groups: Pt[][][] = [[], [], []]
    shapes.forEach((q, i) => groups[(i * 7 + this.b.id) % 3].push(q))
    groups.forEach((g, k) => g.length && this.add(
      <path className="win" d={quads(g)} fill={lit} style={{ animationDelay: `${k * 110 + (this.b.id % 5) * 40}ms` }} />,
    ))
    const dark = shapes.filter((_, i) => (i * 5 + this.b.id) % 3 === 0)
    if (dark.length) this.add(<path d={quads(dark)} fill={DARK_WIN} />, 2)
  }

  /** Cracks on a wall whose base runs a → b, h px tall: a hairline at stage 1, more at 2, heavy at 3. */
  cracks(a: Pt, b: Pt, h: number, ink: string) {
    const r = rng(this.seed++)
    const line = (steps: number) => {
      let t = 0.2 + r() * 0.6, z = h * (0.7 + r() * 0.28)
      const P = () => up(lerp(a, b, t), z)
      let d = `M${poly([P()])}`
      for (let i = 0; i < steps && z > 2; i++) {
        t = Math.min(0.92, Math.max(0.08, t + (r() - 0.5) * 0.22))
        z -= h * (0.08 + r() * 0.1)
        d += `L${poly([P()])}`
      }
      return d
    }
    const stroke = { fill: 'none', stroke: ink, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
    this.add(<path className="crack" d={line(3)} strokeWidth={1} {...stroke} />, 1)
    this.add(<path className="crack" d={line(4) + line(3)} strokeWidth={1.1} {...stroke} />, 2)
    this.add(<path className="crack" d={line(6) + line(5) + line(4)} strokeWidth={1.6} {...stroke} />, 3)
  }

  /** An extruded plan: only the walls that face the viewer (south and east), then the roof. */
  prism(plan: UV[], z0: number, h: number, pal: Pal, win?: Win, opts: { noTop?: boolean; noCracks?: boolean } = {}) {
    const z1 = z0 + h
    const sign = signedArea(plan) > 0 ? 1 : -1
    const walls = plan
      .map((p, i) => {
        const q = plan[(i + 1) % plan.length]
        const du = q[0] - p[0], dv = q[1] - p[1], len = Math.hypot(du, dv)
        return { p, q, len, nu: (sign * dv) / len, nv: (-sign * du) / len, depth: p[0] + p[1] + q[0] + q[1] }
      })
      .filter((w) => w.nu + w.nv > 0.01)
      .sort((x, y) => x.depth - y.depth)
    for (const w of walls) {
      const t = Math.min(1, Math.max(0, w.nv / (Math.abs(w.nu) + Math.abs(w.nv))))
      this.shape([this.at(...w.p, z0), this.at(...w.q, z0), this.at(...w.q, z1), this.at(...w.p, z1)], mix(pal.right, pal.left, t))
    }
    if (!opts.noTop) this.shape(plan.map((p) => this.at(...p, z1)), pal.top)
    if (win) {
      const out: Pt[][] = []
      const r = rng(this.seed++)
      for (const w of walls) {
        if (win.when && !win.when(w.nu, w.nv)) continue
        const a = this.at(...w.p), b = this.at(...w.q)
        const n = Math.max(1, Math.round(w.len * win.per))
        for (let z = z0 + win.row * 0.7; z + win.tall <= z1 - 2; z += win.row) {
          for (let k = 0; k < n; k++) {
            if (r() < (win.skip ?? 0.2)) continue
            const t0 = (k + (1 - win.wide) / 2) / n, t1 = t0 + win.wide / n
            out.push([up(lerp(a, b, t0), z), up(lerp(a, b, t1), z), up(lerp(a, b, t1), z + win.tall), up(lerp(a, b, t0), z + win.tall)])
          }
        }
      }
      this.windows(out, win.lit)
    }
    if (!opts.noCracks && h >= 8) {
      const ink = luminance(pal.left) > 0.45 ? '#1e293b' : '#e2e8f0'
      walls.filter((w) => w.len > 0.16).sort((x, y) => y.len - x.len).slice(0, 2)
        .forEach((w) => this.cracks(this.at(...w.p, z0), this.at(...w.q, z0), h, ink))
    }
    const c = plan.reduce<UV>((s, p) => [s[0] + p[0] / plan.length, s[1] + p[1] / plan.length], [0, 0])
    this.roofAt(this.at(...c, z1), z1)
  }

  /**
   * A roof running along one axis over a rectangle: a barrel vault (curved) or a gable (pitched).
   * The far slope, the near slope, then the visible end, then optional ribs across it.
   */
  roof(along: 'u' | 'v', r: [number, number, number, number], z: number, rise: number, curved: boolean,
    pal: { far: string; near: string; end: string }, ribs?: { ink: string; n: number }) {
    const [u0, v0, u1, v1] = r
    const [a0, a1, s0, s1] = along === 'u' ? [u0, u1, v0, v1] : [v0, v1, u0, u1]
    const point = (a: number, k: number) => {
      const s = s0 + (s1 - s0) * k
      const lift = rise * (curved ? Math.sin(Math.PI * k) : 1 - Math.abs(2 * k - 1))
      return along === 'u' ? this.at(a, s, z + lift) : this.at(s, a, z + lift)
    }
    const ks = curved ? [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] : [0, 0.5, 1]
    const half = (from: number, to: number) => ks.filter((k) => k >= Math.min(from, to) && k <= Math.max(from, to))
    const arc = (a: number, from: number, to: number) => {
      const k = half(from, to)
      return (from > to ? k.reverse() : k).map((x) => point(a, x))
    }
    this.shape([...arc(a1, 0, 0.5), ...arc(a0, 0.5, 0)], pal.far)
    this.shape([...arc(a1, 1, 0.5), ...arc(a0, 0.5, 1)], pal.near)
    this.shape(arc(a1, 0, 1), pal.end)
    if (ribs) {
      const d = Array.from({ length: ribs.n }, (_, i) => a0 + ((a1 - a0) * (i + 1)) / (ribs.n + 1))
        .map((a) => `M${poly(arc(a, 0, 1)).replaceAll(' ', 'L')}`).join('')
      this.add(<path d={d} fill="none" stroke={ribs.ink} strokeWidth={0.7} />)
    }
    this.roofAt(point((a0 + a1) / 2, 0.5), z + rise)
  }

  /** An upright cylinder (Rogers Centre's base, the Distillery chimney): wall, then the lid. */
  cylinder(c: Pt, rx: number, z0: number, h: number, wall: string, lid?: string) {
    const ry = rx / 2, [x, y] = c
    const b = y - z0, t = y - z0 - h
    this.add(<path d={`M${x - rx},${t}L${x - rx},${b}A${rx},${ry} 0 0 0 ${x + rx},${b}L${x + rx},${t}A${rx},${ry} 0 0 1 ${x - rx},${t}Z`} fill={wall} />)
    if (lid) this.add(<ellipse cx={x} cy={t} rx={rx} ry={ry} fill={lid} />)
    this.roofAt([x, t], z0 + h)
  }

  done(): Art {
    const body = [0, 1, 2, 3].map((s) => <>{this.items.filter((i) => i.stage <= s).map((i) => i.el)}</>)
    return { body, top: this.top, z: this.z }
  }
}

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}

// ---------- Palettes and window patterns ----------

const CONCRETE: Pal = { top: '#64748b', left: '#334155', right: '#1e293b' }
const PALE: Pal = { top: '#94a3b8', left: '#475569', right: '#334155' }
const GLASS: Pal = { top: '#3d6189', left: '#1e3a5f', right: '#122743' }
const TEAL: Pal = { top: '#2f7a74', left: '#155e58', right: '#0c3f3b' }
const BRICK: Pal = { top: '#a8432a', left: '#9a3412', right: '#6b2410' }

const PUNCHED: Win = { lit: AMBER, per: 4, row: 5.5, tall: 2.6, wide: 0.45 }
const FLOORS: Win = { lit: '#fcd34d', per: 3, row: 4.5, tall: 1.3, wide: 0.9, skip: 0.45 }

// ---------- Landmarks ----------

function cnTower(s: Sketch) {
  const [x, y] = s.at(0.5, 0.5)
  const H = MAX_H
  s.prism(rect(0.28, 0.28, 0.72, 0.72), 0, 5, PALE, undefined, { noCracks: true })
  const by = y - 5
  // Tapering concrete shaft: lit west half, shaded east half.
  s.shape([[x - 8, by], [x, by + 2], [x, by - H * 0.6], [x - 3.2, by - H * 0.6]], '#e2e8f0')
  s.shape([[x, by + 2], [x + 8, by], [x + 3.2, by - H * 0.6], [x, by - H * 0.6]], '#94a3b8')
  s.shape([[x - 0.6, by], [x + 0.6, by], [x + 0.4, by - H * 0.6], [x - 0.4, by - H * 0.6]], '#cbd5e1')
  s.cracks([x - 4, by], [x + 4, by], H * 0.5, '#334155')
  // Main pod: a flared underside, a glowing red ring, a pale cap.
  const py = by - H * 0.6
  s.shape([[x - 3.2, py + 4], [x + 3.2, py + 4], [x + 13, py - 3], [x - 13, py - 3]], '#94a3b8')
  s.add(<rect x={x - 13} y={py - 9} width={26} height={7} rx={2.5} fill="#334155" />)
  s.add(<rect className="win" x={x - 12} y={py - 7} width={24} height={3} rx={1} fill="#ef4444" />)
  s.add(<ellipse cx={x} cy={py - 9} rx={13} ry={4} fill="#e2e8f0" />)
  s.add(<ellipse cx={x} cy={py - 12} rx={6} ry={3} fill="#cbd5e1" />)
  // Upper shaft, SkyPod, antenna with its warning light.
  s.shape([[x - 2.6, py - 10], [x + 2.6, py - 10], [x + 2, by - H * 0.8], [x - 2, by - H * 0.8]], '#cbd5e1')
  s.add(<rect x={x - 4} y={by - H * 0.8 - 4} width={8} height={5} rx={2} fill="#94a3b8" />)
  s.add(<rect className="win" x={x - 3} y={by - H * 0.8 - 2.5} width={6} height={1.4} fill="#fca5a5" />)
  s.shape([[x - 1.3, by - H * 0.8 - 4], [x + 1.3, by - H * 0.8 - 4], [x + 0.5, by - H + 5], [x - 0.5, by - H + 5]], '#e2e8f0')
  s.add(<circle className="win" cx={x} cy={by - H + 5} r={2} fill="#ef4444" />)
  s.top = [x, py - 6]
  s.z = H * 0.6
}

function rogersCentre(s: Sketch) {
  const [x, y] = s.at(0.5, 0.5)
  const R = 0.56, rx = R * 42.43, ry = rx / 2, base = 10, H = 20
  s.cylinder([x, y], rx, 0, base, '#64748b')
  s.add(<path className="win" d={`M${x - rx},${y - base / 2}A${rx},${ry} 0 0 0 ${x + rx},${y - base / 2}`} fill="none" stroke={AMBER} strokeWidth={2} strokeDasharray="3 2.4" />)
  // White segmented dome: silhouette, a shaded east side, then the panel seams.
  const top = Math.hypot(ry, H), by = y - base
  s.add(<path d={`M${x - rx},${by}A${rx},${top} 0 0 1 ${x + rx},${by}A${rx},${ry} 0 0 1 ${x - rx},${by}Z`} fill="url(#ut-dome)" />)
  const seams: string[] = []
  for (const k of [-0.62, -0.22, 0.2, 0.6]) {
    const sv = k * R, half = Math.sqrt(R * R - sv * sv)
    const pts: Pt[] = []
    for (let i = 0; i <= 10; i++) {
      const du = -half + (2 * half * i) / 10
      const z = H * Math.sqrt(Math.max(0, 1 - (du * du + sv * sv) / (R * R)))
      if (du / (R * R) + sv / (R * R) + (30 * z) / (H * H) > 0) pts.push(s.at(0.5 + du, 0.5 + sv, base + z))
    }
    if (pts.length > 1) seams.push(`M${poly(pts).replaceAll(' ', 'L')}`)
  }
  s.add(<path d={seams.join('')} fill="none" stroke="#94a3b8" strokeWidth={0.9} />)
  s.cracks([x - rx * 0.5, y], [x + rx * 0.5, y], base + H * 0.6, '#1e293b')
  s.top = [x, by - top * 0.8]
  s.z = base + H
}

function cityHall(s: Sketch) {
  // Nathan Phillips Square out front with its reflecting pool.
  s.shape(rect(0.14, 0.66, 0.86, 0.9).map(([u, v]) => s.at(u, v, 0.5)), '#64748b')
  s.shape(rect(0.3, 0.72, 0.7, 0.84).map(([u, v]) => s.at(u, v, 0.6)), '#38bdf8')
  s.prism(rect(0.08, 0.1, 0.92, 0.6), 0, 4, PALE, undefined, { noCracks: true })
  const crescent = (uc: number, dir: 1 | -1, v0: number, v1: number): UV[] => {
    const n = 6, outer: UV[] = [], inner: UV[] = []
    for (let i = 0; i <= n; i++) {
      const t = i / n, bend = 0.09 * Math.sin(Math.PI * t), v = v0 + (v1 - v0) * t
      outer.push([uc - dir * bend, v])
      inner.unshift([uc + dir * 0.11 - dir * bend, v])
    }
    return [...outer, ...inner]
  }
  const shell: Pal = { top: '#e2e8f0', left: '#cbd5e1', right: '#94a3b8' }
  // West tower (shorter): its curved glass face looks east at the council chamber.
  s.prism(crescent(0.18, 1, 0.06, 0.62), 4, 34, shell, { ...PUNCHED, lit: '#fde68a', per: 7, row: 4, tall: 2, wide: 0.6, when: (nu) => nu > 0.3 })
  // The council chamber: a white saucer on a short stem between the towers.
  const [x, y] = s.at(0.52, 0.36, 4)
  s.add(<rect x={x - 2} y={y - 6} width={4} height={6} fill="#94a3b8" />)
  s.add(<path d={`M${x - 11},${y - 7}A11,5.5 0 0 1 ${x + 11},${y - 7}A11,3.4 0 0 1 ${x - 11},${y - 7}Z`} fill="#f8fafc" />)
  s.add(<path d={`M${x - 11},${y - 7}A11,3.4 0 0 0 ${x + 11},${y - 7}A11,4.6 0 0 1 ${x - 11},${y - 7}Z`} fill="#cbd5e1" />)
  // East tower (taller): we see its curved concrete back.
  s.prism(crescent(0.84, -1, 0.04, 0.6), 4, 44, shell, { ...PUNCHED, lit: '#fde68a', per: 7, row: 4, tall: 2, wide: 0.6, when: (nu) => nu < -0.3 })
}

function tdCentre(s: Sketch) {
  const black: Pal = { top: '#3f3f46', left: '#18181b', right: '#09090b' }
  const mies: Win = { lit: '#e2b04a', per: 11, row: 3, tall: 1.5, wide: 0.55, skip: 0.3 }
  // Tall tower to the north-east, shorter one to the south-west, the one-storey banking pavilion between.
  s.prism(rect(0.54, 0.1, 0.9, 0.46), 0, 56, black, mies)
  s.prism(rect(0.1, 0.54, 0.46, 0.9), 0, 36, black, mies)
  s.prism(rect(0.58, 0.6, 0.9, 0.9), 0, 5, black, { ...mies, row: 5, tall: 3, wide: 0.8, skip: 0 })
}

function royalBankPlaza(s: Sketch) {
  const gold: Pal = { top: '#fcd34d', left: '#f59e0b', right: '#a16207' }
  const bands: Win = { lit: '#fef3c7', per: 8, row: 5, tall: 0.8, wide: 0.9, skip: 0.35 }
  s.prism(sawtooth([[0.08, 0.08], [0.66, 0.08], [0.08, 0.66]], 2, 0.08), 0, 50, gold, bands)
  s.prism(rect(0.42, 0.42, 0.62, 0.62), 0, 12, { top: '#fde68a', left: '#fbbf24', right: '#b45309' })
  s.prism(sawtooth([[0.92, 0.4], [0.92, 0.92], [0.4, 0.92]], 2, 0.08), 0, 34, gold, bands)
}

function firstCanadianPlace(s: Sketch) {
  const white: Pal = { top: '#f8fafc', left: '#e2e8f0', right: '#94a3b8' }
  s.prism(chamfer(0.22, 0.22, 0.78, 0.78, 0.08), 0, 62, white, { lit: '#fef9c3', per: 8, row: 4.2, tall: 3, wide: 0.32, skip: 0.25 })
  const [x, y] = s.top
  s.add(<rect x={x - 0.6} y={y - 8} width={1.2} height={8} fill="#cbd5e1" />)
  s.add(<circle className="win" cx={x} cy={y - 8} r={1.4} fill="#ef4444" />)
}

function commerceCourtWest(s: Sketch) {
  const steel: Pal = { top: '#9ca3af', left: '#6b7280', right: '#4b5563' }
  s.prism(rect(0.26, 0.26, 0.74, 0.74), 0, 46, steel, { lit: '#e0f2fe', per: 9, row: 3.4, tall: 1.8, wide: 0.6, skip: 0.35 })
}

function unionStation(s: Sketch) {
  const stone: Pal = { top: '#57534e', left: '#d6d3d1', right: '#a8a29e' }
  const [u0, v0, u1, v1] = [0.03, 0.3, 0.97, 0.8]
  s.prism(rect(u0, v0, u1, v1), 0, 11, stone, { lit: AMBER, per: 6, row: 4, tall: 2, wide: 0.5, when: (nu) => nu > 0.5 })
  // The colonnade along Front Street: a warm glow behind a row of stone columns.
  const a = s.at(u0, v1), b = s.at(u1, v1)
  const band = (t0: number, t1: number, z0: number, z1: number): Pt[] => [up(lerp(a, b, t0), z0), up(lerp(a, b, t1), z0), up(lerp(a, b, t1), z1), up(lerp(a, b, t0), z1)]
  s.windows([band(0.06, 0.94, 2, 8.5)], AMBER)
  const cols = Array.from({ length: 16 }, (_, i) => 0.07 + (i * 0.86) / 15).map((t) => band(t - 0.011, t + 0.011, 1.5, 9))
  s.add(<path d={quads(cols)} fill="#f5f5f4" />)
  s.shape(band(0, 1, 9, 11), '#e7e5e4')
  s.prism(rect(0.34, 0.36, 0.66, 0.72), 11, 5, { top: '#44403c', left: '#d6d3d1', right: '#a8a29e' }, undefined, { noCracks: true })
}

function scotiabankArena(s: Sketch) {
  const r: [number, number, number, number] = [0.06, 0.12, 0.94, 0.88]
  s.prism(rect(...r), 0, 10, { top: '#334155', left: '#334155', right: '#1e293b' }, undefined, { noTop: true })
  const a = s.at(r[0], r[3]), b = s.at(r[2], r[3])
  const pane = (t0: number, t1: number, z0: number, z1: number): Pt[] => [up(lerp(a, b, t0), z0), up(lerp(a, b, t1), z0), up(lerp(a, b, t1), z1), up(lerp(a, b, t0), z1)]
  s.windows([pane(0.34, 0.86, 1, 8)], '#fde68a')
  s.add(<path className="win" d={quads([pane(0.08, 0.27, 3, 8.5)])} fill="#38bdf8" />)
  s.roof('u', r, 10, 7, true, { far: '#94a3b8', near: '#cbd5e1', end: '#64748b' }, { ink: '#94a3b8', n: 4 })
}

function eatonCentre(s: Sketch) {
  const r: [number, number, number, number] = [0.24, 0.04, 0.76, 0.96]
  s.prism(rect(...r), 0, 14, { top: '#44403c', left: '#57534e', right: '#3f3a36' }, { lit: AMBER, per: 6, row: 4, tall: 2.4, wide: 0.7, skip: 0.15 }, { noTop: true })
  s.roof('v', r, 14, 10, true, { far: '#8fb8cc', near: '#cfe6ef', end: '#e0f2fe' }, { ink: '#334155', n: 7 })
}

function stLawrenceMarket(s: Sketch) {
  const r: [number, number, number, number] = [0.08, 0.2, 0.92, 0.8]
  s.prism(rect(...r), 0, 12, BRICK, { lit: '#fdba74', per: 8, row: 12, tall: 6, wide: 0.4, skip: 0 }, { noTop: true })
  s.roof('u', r, 12, 9, false, { far: '#3f3f46', near: '#52525b', end: BRICK.right })
}

function distillery(s: Sketch) {
  const small: Win = { lit: '#fdba74', per: 5, row: 4.5, tall: 2.4, wide: 0.4, skip: 0.3 }
  s.prism(rect(0.1, 0.12, 0.52, 0.88), 0, 12, BRICK, small, { noTop: true })
  s.roof('v', [0.1, 0.12, 0.52, 0.88], 12, 5, false, { far: '#3f3f46', near: '#57534e', end: BRICK.left })
  s.prism(rect(0.56, 0.46, 0.9, 0.88), 0, 9, BRICK, small, { noTop: true })
  s.roof('u', [0.56, 0.46, 0.9, 0.88], 9, 4, false, { far: '#3f3f46', near: '#57534e', end: BRICK.right })
  // The tall brick chimney.
  s.cylinder(s.at(0.3, 0.3, 0), 2.8, 12, 34, '#9a3412', '#431407')
  s.add(<rect x={s.top[0] - 2.8} y={s.top[1] + 1} width={5.6} height={1.6} fill="#c2410c" />)
}

function kensington(s: Sketch) {
  // A row of small, brightly painted houses.
  const colours = ['#db2777', '#ca8a04', '#0d9488', '#7c3aed']
  colours.forEach((c, i) => {
    const u0 = 0.1 + i * 0.205, h = [17, 20, 16, 19][i], v0 = [0.1, 0.06, 0.12, 0.08][i]
    const r: [number, number, number, number] = [u0, v0, u0 + 0.19, v0 + 0.6]
    s.prism(rect(...r), 0, h, { top: c, left: c, right: mix(c, '#000000', 0.4) }, { lit: '#fde68a', per: 6, row: 5, tall: 2.4, wide: 0.5, skip: 0.25 }, { noTop: true })
    s.roof('v', r, h, 5, false, { far: '#1e293b', near: '#334155', end: c })
  })
}

function queensQuay(s: Sketch) {
  s.prism(rect(0.08, 0.2, 0.92, 0.8), 0, 12, { top: '#57534e', left: '#a8a29e', right: '#78716c' }, PUNCHED)
  // Its little clock tower.
  s.prism(rect(0.44, 0.42, 0.56, 0.54), 12, 8, { top: '#a8a29e', left: '#d6d3d1', right: '#a8a29e' }, undefined, { noTop: true })
  s.roof('v', [0.44, 0.42, 0.56, 0.54], 20, 5, false, { far: '#065f46', near: '#047857', end: '#047857' })
}

// ---------- Condos and office towers: varied so the skyline isn't a field of identical boxes ----------

/** `c` moves the tower off the lot's centre, so it doesn't hide the block behind it. */
type Tower = { h: number; inset: number; pal: Pal; win: Win; setback?: number; roof?: 'mech' | 'crane' | 'spire'; long?: boolean; c?: UV }

const TOWERS: Record<string, Tower> = {
  'Air Miles Tower': { h: 46, inset: 0.32, pal: CONCRETE, win: PUNCHED, roof: 'mech' },
  'Pantages Tower': { h: 50, inset: 0.32, pal: TEAL, win: FLOORS, setback: 0.7 },
  'Pembroke Mews': { h: 26, inset: 0.2, pal: PALE, win: PUNCHED },
  'Moss Park Apartments': { h: 34, inset: 0.2, pal: CONCRETE, win: PUNCHED, long: true },
  'Chinatown Centre': { h: 26, inset: 0.16, pal: PALE, win: { ...PUNCHED, per: 5 }, roof: 'mech' },
  'RCMI Tower': { h: 58, inset: 0.32, pal: CONCRETE, win: PUNCHED, setback: 0.75, roof: 'spire', c: [0.68, 0.27] },
  'Massey Tower': { h: 42, inset: 0.32, pal: GLASS, win: FLOORS, roof: 'mech', c: [0.7, 0.3] },
  'The Modern': { h: 32, inset: 0.28, pal: GLASS, win: FLOORS, roof: 'crane' },
  'Globe and Mail': { h: 36, inset: 0.26, pal: TEAL, win: FLOORS, setback: 0.55 },
  'Queen Richmond Centre West': { h: 28, inset: 0.2, pal: PALE, win: FLOORS },
  'Theatre Park': { h: 50, inset: 0.34, pal: GLASS, win: FLOORS, setback: 0.8, c: [0.36, 0.58] },
  'The Hudson': { h: 36, inset: 0.3, c: [0.3, 0.64], pal: CONCRETE, win: PUNCHED, roof: 'mech' },
  'The Ritz-Carlton Hotel': { h: 46, inset: 0.3, pal: PALE, win: PUNCHED, setback: 0.78, roof: 'spire' },
  'Daniels Waterfront': { h: 32, inset: 0.26, pal: TEAL, win: FLOORS, roof: 'crane' },
  Monde: { h: 28, inset: 0.28, pal: { top: '#cbd5e1', left: '#94a3b8', right: '#64748b' }, win: FLOORS, setback: 0.5 },
  Quartz: { h: 30, inset: 0.3, pal: GLASS, win: FLOORS },
  'Maple Leaf Quay': { h: 24, inset: 0.3, pal: CONCRETE, win: PUNCHED, roof: 'mech' },
}

function tower(s: Sketch, t: Tower) {
  const [cu, cv] = t.c ?? [0.5, 0.5]
  const square = (half: number) => rect(cu - half, cv - half, cu + half, cv + half)
  const half = 0.5 - t.inset
  const plan = t.long ? rect(0.1, t.inset + 0.06, 0.9, 1 - t.inset - 0.06) : square(half)
  if (t.setback) {
    const low = Math.round(t.h * t.setback)
    s.prism(plan, 0, low, t.pal, t.win)
    s.prism(square(half - 0.08), low, t.h - low, t.pal, t.win)
  } else {
    s.prism(plan, 0, t.h, t.pal, t.win)
  }
  const [x, y] = s.top
  if (t.roof === 'mech') s.prism(square(0.08), t.h, 4, PALE, undefined, { noCracks: true })
  if (t.roof === 'spire') {
    s.shape([[x - 2.5, y], [x + 2.5, y], [x, y - 12]], '#cbd5e1')
    s.add(<circle className="win" cx={x} cy={y - 12} r={1.3} fill="#ef4444" />)
  }
  if (t.roof === 'crane') {
    // Toronto's skyline is never finished: a tower crane on the roof.
    s.add(
      <g className="crane">
        <path d={`M${x},${y}V${y - 26}M${x - 24},${y - 24}H${x + 9}M${x},${y - 30}L${x - 18},${y - 24}M${x},${y - 30}L${x + 8},${y - 24}M${x - 16},${y - 24}V${y - 14}`}
          stroke="#facc15" strokeWidth={1.2} fill="none" />
        <rect x={x + 5} y={y - 25} width={4} height={3} fill="#a16207" />
        <circle className="win" cx={x} cy={y - 30} r={1.2} fill="#ef4444" />
      </g>,
    )
  }
}

const LANDMARKS: Record<string, (s: Sketch) => void> = {
  'CN Tower': cnTower,
  'Rogers Centre': rogersCentre,
  'City Hall': cityHall,
  'TD Centre': tdCentre,
  'Royal Bank Plaza': royalBankPlaza,
  'First Canadian Place': firstCanadianPlace,
  'Commerce Court West': commerceCourtWest,
  'Union Station': unionStation,
  'Scotiabank Arena': scotiabankArena,
  'Eaton Centre': eatonCentre,
  'St. Lawrence Market': stLawrenceMarket,
  'Distillery District': distillery,
  'Kensington Market': kensington,
  "Queen's Quay Terminal": queensQuay,
}

function draw(b: Block): Art {
  const s = new Sketch(b)
  const landmark = LANDMARKS[b.name]
  if (landmark) landmark(s)
  else tower(s, TOWERS[b.name] ?? { h: Math.round(16 + b.height * 50), inset: 0.26, pal: CONCRETE, win: PUNCHED })
  return s.done()
}

/** Every block's drawing, computed once. */
export const ART: ReadonlyMap<number, Art> = new Map(BLOCKS.filter((b) => b.style !== 'lake').map((b) => [b.id, draw(b)]))

// ---------- The lake: Toronto Islands and a ferry ----------

export const LAKE_ROWS = 2

const g = (col: number, row: number) => pt(col, row)

export function Defs() {
  return (
    <defs>
      <linearGradient id="ut-dome" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stopColor="#f8fafc" />
        <stop offset="0.55" stopColor="#e2e8f0" />
        <stop offset="1" stopColor="#94a3b8" />
      </linearGradient>
    </defs>
  )
}

const ISLAND: Pt[] = ([
  [1.2, 6.75], [1.9, 6.55], [2.8, 6.6], [3.5, 6.5], [4.4, 6.45], [5.2, 6.55], [5.85, 6.5], [5.9, 6.75],
  [5.2, 6.95], [4.4, 6.88], [3.6, 7.05], [2.7, 7.05], [1.9, 7.12], [1.3, 7.0],
] as UV[]).map(([c, r]) => g(c, r))

const TREES = (() => {
  const r = rng(7)
  return Array.from({ length: 16 }, () => {
    const c = 1.6 + r() * 4, row = 6.68 + r() * 0.24
    const [x, y] = g(c, row)
    const s = 2 + r() * 1.8
    return `M${(x - s).toFixed(1)},${y.toFixed(1)}a${s},${(s * 0.6).toFixed(1)} 0 1 0 ${(2 * s).toFixed(1)},0a${s},${(s * 0.6).toFixed(1)} 0 1 0 ${(-2 * s).toFixed(1)},0`
  }).join('')
})()

const SHIMMER = (() => {
  const r = rng(3)
  return Array.from({ length: 14 }, () => {
    const c = r() * COLS, row = ROWS - 0.3 + r() * (LAKE_ROWS + 0.2)
    if (c < row - 5.8 || (c > 2.8 && row < ROWS && c < 3 + (row - 4))) return ''
    const [x, y] = g(c, row)
    return `M${x.toFixed(1)},${y.toFixed(1)}h${(5 + r() * 8).toFixed(1)}`
  }).join('')
})()

/** Lake Ontario with the Toronto Islands and a ferry. Scenery only: never tappable. */
export function Lake() {
  const lake: Pt[] = [g(0, 0), g(COLS, 0), g(COLS, ROWS + LAKE_ROWS), g(0, ROWS + LAKE_ROWS)]
  const [fx, fy] = g(3.7, 6.15)
  return (
    <g className="scenery" aria-hidden>
      <polygon points={poly(lake)} fill="#0c2a4a" />
      <path d={SHIMMER} stroke="#1d4f80" strokeWidth={1} strokeLinecap="round" />
      <polygon points={poly(ISLAND)} fill="#166534" stroke="#a3a37a" strokeWidth={1} strokeLinejoin="round" />
      <path d={TREES} fill="#14532d" />
      <g className="ferry">
        <polygon points={poly([[fx - 9, fy], [fx + 7, fy], [fx + 10, fy - 3], [fx - 11, fy - 3]])} fill="#f8fafc" />
        <polygon points={poly([[fx - 6, fy - 3], [fx + 5, fy - 3], [fx + 5, fy - 6.5], [fx - 6, fy - 6.5]])} fill="#e2e8f0" />
        <path className="win" d={quads([0, 1, 2, 3].map((i): Pt[] => [[fx - 5 + i * 2.7, fy - 5.6], [fx - 3.6 + i * 2.7, fy - 5.6], [fx - 3.6 + i * 2.7, fy - 4], [fx - 5 + i * 2.7, fy - 4]]))} fill={AMBER} />
        <rect x={fx - 2} y={fy - 9} width={1.6} height={2.6} fill="#ef4444" />
      </g>
    </g>
  )
}
