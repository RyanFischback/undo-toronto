// A minimal QR Code encoder: byte mode, error correction level M, versions 1–5 (up to 84 bytes).
// Enough for the join URL on the big screen. Follows ISO/IEC 18004; no library.

/** Level M per version: error correction codewords per block, number of blocks, data codewords per block. */
const LEVEL_M: Record<number, [ec: number, blocks: number, data: number]> = {
  1: [10, 1, 16],
  2: [16, 1, 28],
  3: [26, 1, 44],
  4: [18, 2, 32],
  5: [24, 2, 43],
}
const EC_BITS_M = 0b00 // the two format bits that mean level M

// ---------- Reed–Solomon over GF(256), polynomial x^8 + x^4 + x^3 + x^2 + 1 ----------

function gfMul(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

/** Coefficients of (x - α^0)(x - α^1)…(x - α^(degree-1)), highest power first, leading 1 dropped. */
function rsGenerator(degree: number): number[] {
  const g = new Array<number>(degree).fill(0)
  g[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      g[j] = gfMul(g[j], root)
      if (j + 1 < degree) g[j] ^= g[j + 1]
    }
    root = gfMul(root, 2)
  }
  return g
}

function rsRemainder(data: number[], gen: number[]): number[] {
  const r = new Array<number>(gen.length).fill(0)
  for (const b of data) {
    const factor = b ^ r.shift()!
    r.push(0)
    gen.forEach((c, i) => { r[i] ^= gfMul(c, factor) })
  }
  return r
}

// ---------- Codewords ----------

function codewords(bytes: Uint8Array, version: number): number[] {
  const [ecLen, blocks, dataLen] = LEVEL_M[version]
  const capacity = blocks * dataLen * 8
  const bits: number[] = []
  const put = (value: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1) }
  put(0b0100, 4) // byte mode
  put(bytes.length, 8) // character count (8 bits for versions 1–9)
  bytes.forEach((b) => put(b, 8))
  put(0, Math.min(4, capacity - bits.length)) // terminator
  put(0, (8 - (bits.length % 8)) % 8)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))
  for (let pad = 0xec; data.length < blocks * dataLen; pad ^= 0xec ^ 0x11) data.push(pad)

  // Split into equal blocks (true for level M up to version 5), add EC, then interleave.
  const gen = rsGenerator(ecLen)
  const dataBlocks = Array.from({ length: blocks }, (_, i) => data.slice(i * dataLen, (i + 1) * dataLen))
  const ecBlocks = dataBlocks.map((d) => rsRemainder(d, gen))
  const out: number[] = []
  for (let i = 0; i < dataLen; i++) dataBlocks.forEach((d) => out.push(d[i]))
  for (let i = 0; i < ecLen; i++) ecBlocks.forEach((e) => out.push(e[i]))
  return out
}

// ---------- Matrix ----------

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

/** The 15 format bits for level M and a mask: BCH(15,5) with generator 0x537, XORed with 0x5412. */
function formatBits(mask: number): number {
  const data = (EC_BITS_M << 3) | mask
  let rem = data
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  return ((data << 10) | (rem & 0x3ff)) ^ 0x5412
}

type Grid = { size: number; dark: boolean[][]; fixed: boolean[][] }

function drawFormat(g: Grid, mask: number) {
  const bits = formatBits(mask)
  const bit = (i: number) => ((bits >>> i) & 1) === 1
  const set = (x: number, y: number, v: boolean) => { g.dark[y][x] = v; g.fixed[y][x] = true }
  const n = g.size
  // Copy 1, around the top-left finder.
  for (let i = 0; i <= 5; i++) set(8, i, bit(i))
  set(8, 7, bit(6))
  set(8, 8, bit(7))
  set(7, 8, bit(8))
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i))
  // Copy 2, split between the top-right and bottom-left finders.
  for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i))
  for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i))
  set(8, n - 8, true) // the dark module
}

function functionPatterns(version: number): Grid {
  const size = 17 + 4 * version
  const g: Grid = {
    size,
    dark: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
    fixed: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
  }
  const set = (x: number, y: number, v: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    g.dark[y][x] = v
    g.fixed[y][x] = true
  }
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0) } // timing
  // Finders with their light separators.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy))
      set(cx + dx, cy + dy, d !== 2 && d !== 4)
    }
  }
  // Versions 2–5 have one alignment pattern, centred 7 modules in from the bottom-right corner.
  if (version >= 2) {
    const c = size - 7
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(c + dx, c + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
  }
  drawFormat(g, 0) // reserves the format areas; redrawn for the chosen mask
  return g
}

/** Zigzag placement: two-column strips from the right, alternating up and down, skipping the timing column. */
function placeData(g: Grid, data: number[]) {
  let i = 0
  for (let right = g.size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    const upward = ((right + 1) & 2) === 0
    for (let vert = 0; vert < g.size; vert++) {
      const y = upward ? g.size - 1 - vert : vert
      for (let j = 0; j < 2; j++) {
        const x = right - j
        if (g.fixed[y][x]) continue
        if (i < data.length * 8) g.dark[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) === 1
        i++ // remainder bits stay light
      }
    }
  }
}

function penalty(m: boolean[][]): number {
  const n = m.length
  let score = 0
  const lines: boolean[][] = [...m, ...m.map((_, x) => m.map((row) => row[x]))]
  const FINDER_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0]
  const FINDER_B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]
  for (const line of lines) {
    // N1: runs of five or more of one colour.
    let run = 1
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) { run++; continue }
      if (run >= 5) score += 3 + (run - 5)
      run = 1
    }
    // N3: finder-like 1:1:3:1:1 with four light modules on one side.
    for (let i = 0; i + 11 <= n; i++) {
      for (const p of [FINDER_A, FINDER_B]) if (p.every((b, k) => line[i + k] === (b === 1))) score += 40
    }
  }
  // N2: 2×2 blocks of one colour.
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const c = m[y][x]
    if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3
  }
  // N4: how far the dark share is from 50%, in steps of 5%.
  const dark = m.reduce((a, row) => a + row.filter(Boolean).length, 0)
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10
  return score
}

/**
 * The QR code for `text` (UTF-8, byte mode, level M), smallest version 1–5 that fits. `true` is a dark
 * module. No quiet zone: leave at least 4 light modules around it. `mask` forces a mask pattern (for tests).
 */
export function qrMatrix(text: string, mask?: number): boolean[][] {
  const bytes = new TextEncoder().encode(text)
  const version = [1, 2, 3, 4, 5].find((v) => 12 + bytes.length * 8 <= LEVEL_M[v][1] * LEVEL_M[v][2] * 8)
  if (!version) throw new Error(`qrMatrix: ${bytes.length} bytes is too long (max 84)`)
  const base = functionPatterns(version)
  placeData(base, codewords(bytes, version))

  let best: boolean[][] | null = null
  let bestScore = Infinity
  for (const m of mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [mask]) {
    const g: Grid = { size: base.size, dark: base.dark.map((r) => [...r]), fixed: base.fixed.map((r) => [...r]) }
    for (let y = 0; y < g.size; y++) for (let x = 0; x < g.size; x++) {
      if (!g.fixed[y][x] && MASKS[m](x, y)) g.dark[y][x] = !g.dark[y][x]
    }
    drawFormat(g, m)
    const s = penalty(g.dark)
    if (s < bestScore) { bestScore = s; best = g.dark }
  }
  return best!
}
