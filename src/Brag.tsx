import { useEffect, useMemo, useState, type JSX } from 'react'
import { BLOCKS, COLS } from './city'
import { HP } from './useCity'
import type { CityEvent } from './supabase'
import './brag.css'

// Names that read better with "the" in front: "I toppled the CN Tower".
const WITH_THE = new Set(['CN Tower', 'Rogers Centre', 'Eaton Centre', 'TD Centre', 'Distillery District', 'Globe and Mail'])
const called = (name: string) => (WITH_THE.has(name) ? `the ${name}` : name)

/** Since the last rewind: each building that is down, and who landed the hit that brought it down. */
function felledBy(events: CityEvent[]): Map<number, string | null> {
  const sorted = [...events].sort((a, b) => a.id - b.id)
  let start = 0
  for (let i = sorted.length - 1; i >= 0; i--) if (sorted[i].kind === 'rewind') { start = i + 1; break }
  const hits = new Map<number, number>()
  const felled = new Map<number, string | null>()
  for (const e of sorted.slice(start)) {
    if (e.kind !== 'demolish' || e.block === null || !HP.has(e.block) || felled.has(e.block)) continue
    const n = (hits.get(e.block) ?? 0) + 1
    hits.set(e.block, n)
    if (n >= HP.get(e.block)!) felled.set(e.block, e.client_id)
  }
  return felled
}

const mineOf = (felled: Map<number, string | null>, me: string) =>
  BLOCKS.filter((b) => felled.get(b.id) === me)

/** Pure, exported for testing. */
export function bragText(events: CityEvent[], me: string, url: string): string {
  const felled = felledBy(events)
  const mine = mineOf(felled, me)
  const tallest = mine.reduce((t, b) => (b.height > t.height ? b : t), mine[0])
  const headline = !tallest
    ? 'I helped demolish Undo Toronto 🏗️💥'
    : mine.length === 1
    ? `I toppled ${called(tallest.name)} in Undo Toronto 🏗️💥`
    : `I toppled ${mine.length} buildings in Undo Toronto, incl. ${called(tallest.name)} 🏗️💥`
  const rows: string[] = []
  for (let i = 0; i < BLOCKS.length; i += COLS) {
    rows.push(BLOCKS.slice(i, i + COLS).map((b) =>
      b.style === 'lake' ? '🟦' : felled.get(b.id) === me ? '⭐' : felled.has(b.id) ? '💥' : '🏢').join(''))
  }
  return [headline, `${felled.size}/${HP.size} of the city is down`, ...rows, url].join('\n')
}

/** Shows a small "Share your wreckage" button once I've toppled at least one building (landed the final hit) since the last rewind. Tap → navigator.share({ text }) if available, else clipboard + a 1.5 s "Copied!" state. Nothing rendered otherwise. */
export function Brag({ events, me }: { events: CityEvent[]; me: string }): JSX.Element | null {
  const canBrag = useMemo(() => mineOf(felledBy(events), me).length > 0, [events, me])
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])

  if (!canBrag) return null

  const share = async () => {
    const text = bragText(events, me, window.location.origin)
    if (navigator.share) {
      try {
        await navigator.share({ text })
        return
      } catch (err) {
        if ((err as Error).name === 'AbortError') return // they closed the share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      // No clipboard either (e.g. insecure context): nothing more we can do.
    }
  }

  return (
    <button type="button" className="brag" onClick={share} aria-live="polite">
      {copied ? 'Copied!' : 'Share your wreckage'}
    </button>
  )
}
