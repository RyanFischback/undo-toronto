// Isometric projection helpers for the city. Pure geometry, no React.
export const TILE_W = 60
export const TILE_H = 30
export const MAX_H = 230 // pixel height of a block with height 1 (the CN Tower)

export type Pt = [number, number]

export const pt = (col: number, row: number): Pt => [((col - row) * TILE_W) / 2, ((col + row) * TILE_H) / 2]

export const poly = (pts: Pt[]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

export const up = ([x, y]: Pt, h: number): Pt => [x, y - h]

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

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

/** Window quads on a vertical face whose bottom edge runs a → b. */
export function windows(a: Pt, b: Pt, h: number, seed: number): Pt[][] {
  const out: Pt[][] = []
  const rows = Math.floor((h - 8) / 10)
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < 3; k++) {
      if ((seed * 31 + i * 7 + k * 13) % 5 === 0) continue // some lights off
      const t0 = 0.16 + k * 0.26
      const y0 = 7 + i * 10
      const p = lerp(a, b, t0)
      const q = lerp(a, b, t0 + 0.14)
      out.push([up(p, y0), up(q, y0), up(q, y0 + 5), up(p, y0 + 5)])
    }
  }
  return out
}
