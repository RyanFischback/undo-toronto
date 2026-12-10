// Builds src/city.ts from OpenStreetMap data (© OpenStreetMap contributors, ODbL).
// Input: data/toronto-downtown.json (Overpass JSON, `out tags center`).
// Run: node scripts/build-city.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const ROWS = 6
const COLS = 6
const BBOX = { south: 43.636, west: -79.4, north: 43.658, east: -79.36 }
const CN_TOWER_M = 553
const MIN_HEIGHT = 0.12
const MAX_NAME = 28

// Curated landmarks, highest priority first. Each claims one block.
// `match` picks OSM buildings; `at` hand-adds a place OSM lacks; `metres` overrides a wrong OSM height.
const LANDMARKS = [
  { name: 'CN Tower', style: 'cn', match: /^CN Tower$/ },
  { name: 'City Hall', style: 'civic', match: /^Toronto City Hall$/, metres: 99 },
  { name: 'First Canadian Place', style: 'tower', match: /^First Canadian Place$/ },
  { name: 'Commerce Court West', style: 'tower', match: /^Commerce Court West$/ },
  { name: 'Royal Bank Plaza', style: 'gold', match: /^Royal Bank Plaza (North|South) Tower$/ },
  { name: 'TD Centre', style: 'black', match: /^(Toronto Dominion Bank Tower|TD (North|South|West) Tower)$/ },
  { name: 'Scotia Plaza', style: 'tower', match: /^Scotia Plaza$/ },
  { name: 'Rogers Centre', style: 'dome', match: /^Rogers Centre$/ },
  { name: 'Union Station', style: 'civic', at: { lat: 43.6453, lon: -79.3806 }, metres: 30 },
  { name: 'Scotiabank Arena', style: 'civic', match: /^Scotiabank Arena$/ },
  { name: 'Eaton Centre', style: 'civic', match: /Eaton Centre/, at: { lat: 43.6544, lon: -79.3807 }, metres: 35 },
  { name: 'St. Lawrence Market', style: 'brick', match: /^St\. Lawrence Market/ },
  { name: 'Distillery District', style: 'brick', match: /^(Pure Spirit|The Cooperage)$|Distillery|Gooderham & Worts/ },
  { name: 'Gooderham Building', style: 'brick', match: /^Gooderham Building$/ },
  { name: 'Kensington Market', style: 'brick', match: /Kensington Market/, at: { lat: 43.6545, lon: -79.3995 }, metres: 10 },
]

// Recognisable names that beat a taller, obscure building in the same cell (if at least 70% as tall).
const WELL_KNOWN = new Set([
  'Canada Life', 'Globe and Mail', 'Pantages Tower', 'Massey Tower', 'Shangri-La', 'The Ritz-Carlton Hotel',
  'Simpson Tower', 'Bay Adelaide Centre West Tower', 'Theatre Park', 'Festival Tower', 'One Yonge Street',
  'Chinatown Centre', 'Air Miles Tower', 'Moss Park Armoury', "Queen's Quay Terminal", 'Corus Quay',
])
const SHORT_NAMES = {
  'Royal Canadian Military Institute': 'RCMI Tower',
  'Ted Rogers School of Management': 'Ted Rogers School',
  'Southcore Financial Centre Delta Hotel': 'Delta Hotel',
  'Scotiabank Tower at Bay Adelaide Centre': 'Bay Adelaide Centre',
  'Bay Adelaide Centre West Tower': 'Bay Adelaide Centre',
}

const osm = JSON.parse(readFileSync(new URL('../data/toronto-downtown.json', import.meta.url), 'utf8'))

function metresOf(tags) {
  const h = parseFloat(tags.height)
  if (h > 0) return h
  const levels = parseFloat(tags['building:levels'])
  return levels > 0 ? levels * 3.5 : 0
}

function cellOf(lat, lon) {
  const clamp = (n) => Math.min(ROWS - 1, Math.max(0, n))
  const row = clamp(Math.floor(((BBOX.north - lat) / (BBOX.north - BBOX.south)) * ROWS))
  const col = clamp(Math.floor(((lon - BBOX.west) / (BBOX.east - BBOX.west)) * COLS))
  return { row, col }
}

function cleanName(raw) {
  let name = raw.trim().replace(/\s+(Condos|Condominiums)$/i, '')
  name = SHORT_NAMES[name] ?? name
  if (name.length <= MAX_NAME) return name
  const cut = name.slice(0, MAX_NAME + 1)
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,&-]+$/, '')
}

const buildings = osm.elements
  .filter((e) => e.tags?.name)
  .map((e) => {
    const lat = e.lat ?? e.center?.lat
    const lon = e.lon ?? e.center?.lon
    return { name: e.tags.name.trim(), metres: metresOf(e.tags), lat, lon, ...cellOf(lat, lon) }
  })
  .filter((b) => b.lat != null && b.lon != null)

const key = (row, col) => row * COLS + col
const inCell = (row, col) => buildings.filter((b) => b.row === row && b.col === col)

// 1. Place landmarks. A landmark takes the free cell of its tallest member; if every member's cell is
//    already claimed, it shifts one cell away from the claimer along the axis it is mostly offset on.
const placed = new Map() // cell key -> { name, style, metres, lat, lon }
const missing = []
const shifted = []
for (const lm of LANDMARKS) {
  const members = lm.match ? buildings.filter((b) => lm.match.test(b.name)).sort((a, b) => b.metres - a.metres) : []
  const spots = members.length ? members : lm.at ? [{ ...lm.at, metres: 0, ...cellOf(lm.at.lat, lm.at.lon) }] : []
  if (!spots.length) {
    missing.push(lm.name)
    continue
  }
  const metres = lm.metres ?? Math.max(...spots.map((s) => s.metres))
  const block = { name: lm.name, style: lm.style, metres }
  const free = spots.find((s) => !placed.has(key(s.row, s.col)))
  if (free) {
    placed.set(key(free.row, free.col), { ...block, lat: free.lat, lon: free.lon })
    continue
  }
  const s = spots[0]
  const owner = placed.get(key(s.row, s.col))
  const dy = (owner.lat - s.lat) * 111 // km; positive = south of owner
  const dx = (s.lon - owner.lon) * 80 // km; positive = east of owner
  const [row, col] = Math.abs(dy) > Math.abs(dx) ? [s.row + Math.sign(dy), s.col] : [s.row, s.col + Math.sign(dx)]
  const ok = row >= 0 && row < ROWS && col >= 0 && col < COLS && !placed.has(key(row, col)) && inCell(row, col).length
  if (ok) {
    placed.set(key(row, col), { ...block, lat: s.lat, lon: s.lon })
    shifted.push(`${lm.name} (${s.row},${s.col}) -> (${row},${col})`)
  } else {
    missing.push(`${lm.name} (cell taken by ${owner.name})`)
  }
}

// 2. Fill the rest: tallest named building, unless a well-known one is at least 70% as tall. Empty = lake.
const height = (m) => Math.min(1, Math.max(MIN_HEIGHT, Math.sqrt(m / CN_TOWER_M)))
const round = (n) => Math.round(n * 1000) / 1000
const blocks = []
for (let row = 0; row < ROWS; row++) {
  for (let col = 0; col < COLS; col++) {
    const id = key(row, col)
    const lm = placed.get(id)
    if (lm) {
      blocks.push({ id, row, col, name: lm.name, height: lm.style === 'cn' ? 1 : round(height(lm.metres)), style: lm.style })
      continue
    }
    const here = inCell(row, col).sort((a, b) => b.metres - a.metres)
    if (!here.length) {
      blocks.push({ id, row, col, name: 'Lake Ontario', height: 0, style: 'lake' })
      continue
    }
    const known = here.find((b) => WELL_KNOWN.has(b.name) && b.metres >= 0.7 * here[0].metres)
    const pick = known ?? here[0]
    blocks.push({ id, row, col, name: cleanName(pick.name), height: round(height(pick.metres)), style: 'tower' })
  }
}

const lines = blocks.map(
  (b) =>
    `  { id: ${b.id}, row: ${b.row}, col: ${b.col}, name: ${JSON.stringify(b.name)}, height: ${b.height}, style: '${b.style}' },`,
)
const out = `// Generated by scripts/build-city.mjs from OpenStreetMap data. Do not edit by hand.
// © OpenStreetMap contributors, ODbL: https://www.openstreetmap.org/copyright

export type BlockStyle = 'tower' | 'cn' | 'dome' | 'gold' | 'black' | 'brick' | 'civic' | 'lake'
export type Block = {
  id: number // row * COLS + col
  row: number // 0 = north (back), ROWS-1 = south (front, by the lake)
  col: number // 0 = west, COLS-1 = east
  name: string // real place name shown in the UI, e.g. "Union Station"
  height: number // 0..1, CN Tower = 1, lake = 0
  style: BlockStyle
}

export const ROWS = ${ROWS}
export const COLS = ${COLS}
export const CREDIT = '© OpenStreetMap contributors'

export const BLOCKS: Block[] = [
${lines.join('\n')}
]
`
writeFileSync(new URL('../src/city.ts', import.meta.url), out)

for (let row = 0; row < ROWS; row++) console.log(blocks.slice(row * COLS, row * COLS + COLS).map((b) => b.name).join(' | '))
console.log('shifted:', shifted.join('; ') || 'none')
console.log('not placed:', missing.join('; ') || 'none')
