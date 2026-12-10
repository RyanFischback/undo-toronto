// Isometric projection helpers for the city. Pure geometry, no React.
export const TILE_W = 60
export const TILE_H = 30
export const MAX_H = 200 // pixel height of the CN Tower; every other block is far shorter, like the real skyline

export type Pt = [number, number]
/** Plan position inside a lot: u runs west → east, v north → south, both 0..1. */
export type UV = [number, number]

export const pt = (col: number, row: number): Pt => [((col - row) * TILE_W) / 2, ((col + row) * TILE_H) / 2]

export const poly = (pts: Pt[]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

/** Several closed outlines as one SVG path, so a whole face of windows is a single element. */
export const quads = (shapes: Pt[][]) => shapes.map((q) => `M${poly(q).replaceAll(' ', 'L')}Z`).join('')

export const up = ([x, y]: Pt, h: number): Pt => [x, y - h]

export const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** Footprint corners of a lot, shrunk toward its centre so streets show between blocks. */
export function footprint(col: number, row: number, inset = 0.14) {
  const c = pt(col + 0.5, row + 0.5)
  const shrink = (p: Pt) => lerp(p, c, inset)
  return {
    n: shrink(pt(col, row)),
    e: shrink(pt(col + 1, row)),
    s: shrink(pt(col + 1, row + 1)),
    w: shrink(pt(col, row + 1)),
    c,
  }
}

/** A rectangle in lot plan coordinates, listed clockwise on screen. */
export const rect = (u0: number, v0: number, u1: number, v1: number): UV[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]

/** A rectangle with its corners cut off (First Canadian Place's chamfered corners). */
export const chamfer = (u0: number, v0: number, u1: number, v1: number, c: number): UV[] => [
  [u0 + c, v0], [u1 - c, v0], [u1, v0 + c], [u1, v1 - c], [u1 - c, v1], [u0 + c, v1], [u0, v1 - c], [u0, v0 + c],
]

/** Replace every edge with a zigzag of triangular teeth pointing outward (Royal Bank Plaza's saw-tooth walls). */
export function sawtooth(plan: UV[], teeth: number, depth: number): UV[] {
  const out: UV[] = []
  const sign = signedArea(plan) > 0 ? 1 : -1
  plan.forEach((p, i) => {
    const q = plan[(i + 1) % plan.length]
    const du = q[0] - p[0], dv = q[1] - p[1]
    const len = Math.hypot(du, dv)
    const nu = (sign * dv) / len, nv = (-sign * du) / len
    for (let k = 0; k < teeth; k++) {
      out.push([p[0] + (du * k) / teeth, p[1] + (dv * k) / teeth])
      out.push([p[0] + (du * (k + 0.5)) / teeth + nu * depth, p[1] + (dv * (k + 0.5)) / teeth + nv * depth])
    }
  })
  return out
}

export function signedArea(plan: UV[]) {
  let a = 0
  plan.forEach((p, i) => {
    const q = plan[(i + 1) % plan.length]
    a += p[0] * q[1] - q[0] * p[1]
  })
  return a / 2
}

/** Blend two #rrggbb colours: t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16)
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t)
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`
}

/** Small deterministic random numbers, so every screen draws the same city. */
export function rng(seed: number) {
  let s = seed * 2654435761 + 1013904223
  return () => {
    s |= 0
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
