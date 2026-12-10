// The city's voice: affectionate about Toronto, never about a person. Teaching captions stay plain.
// Every line fits a 360 px phone (52 characters or fewer).

type Line = (s: number) => string

/** Picks a new variant only when a new countdown starts (s goes up), so the text holds still while it ticks. */
function steady(lines: Line[]): Line {
  let prev = -1
  let pick = 0
  return (s) => {
    if (s > prev) pick = Math.floor(Math.random() * lines.length)
    prev = s
    return lines[pick](s)
  }
}

const REWIND_DONE = [
  'Toronto is back. Somehow there are more cranes.',
  'Rebuilt. The Gardiner is still under construction.',
  'Rebuilt on time and on budget. A Toronto first.',
  'The city is back. The raccoons never left.',
  'Back in service. Thank you for your patience.',
  'Rebuilt. Somewhere, a new condo got approved.',
]
let lastDone = -1

// One headline per landmark in city.ts. Keys must match the block names exactly.
const HEADLINE: Record<string, string> = {
  'CN Tower': 'THE CN TOWER IS DOWN. EDGEWALK CLOSED',
  'Rogers Centre': 'THE DOME IS OPEN. PERMANENTLY.',
  'Union Station': 'UNION STATION IS GONE. GO TRAINS DELAYED',
  'Scotiabank Arena': 'NO MORE LEAFS GAMES',
  'City Hall': 'CITY HALL IS RUBBLE. COUNCIL WILL DEBATE IT',
  'Eaton Centre': 'THE EATON CENTRE IS CLOSED',
  'TD Centre': 'LESS IS MORE: TD CENTRE IS GONE',
  'Royal Bank Plaza': 'THE GOLD TOWER FELL. YES, THE GOLD WAS REAL',
  'First Canadian Place': 'FIRST CANADIAN PLACE IS NOW LAST',
  'Commerce Court West': 'COMMERCE COURT WEST: CASE CLOSED',
  'St. Lawrence Market': 'ST. LAWRENCE MARKET IS DOWN. SAVE THE PEAMEAL',
  'Distillery District': 'THE DISTILLERY IS DOWN. LAST CALL',
  'Kensington Market': 'KENSINGTON IS CLOSED (THE CAFÉS WILL BE FINE)',
  "Queen's Quay Terminal": "QUEEN'S QUAY TERMINAL HAS TERMINATED",
}

export const copy = {
  cooldownTap: steady([
    (s) => `Brief delay at your thumb. Back in ${s}s.`,
    (s) => `Signal problems at your thumb. Back in ${s}s.`,
    (s) => `Shuttle buses are running. Demolish in ${s}s.`,
  ]),
  cooldownRewind: steady([
    (s) => `Rewind is short-turning. Back in ${s}s.`,
    (s) => `Rewind is held at Union. Back in ${s}s.`,
    (s) => `Rewind is on a weekend closure. Back in ${s}s.`,
  ]),
  /** A random line, never the same one twice in a row. */
  rewindDone(): string {
    let i = Math.floor(Math.random() * REWIND_DONE.length)
    if (i === lastDone) i = (i + 1) % REWIND_DONE.length
    lastDone = i
    return REWIND_DONE[i]
  },
  /** The headline for a landmark falling, or null for an ordinary block. */
  headline(name: string): string | null {
    return HEADLINE[name] ?? null
  },
  firstVisitCaption: 'Tap any block to demolish it',
}
