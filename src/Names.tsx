import { useRef, useState, useSyncExternalStore } from 'react'
import type { JSX } from 'react'
import './names.css'

const KEY = 'undo-toronto-name'
const MAX = 20

/** Toronto-flavoured default names, each with the emoji the chip shows. */
const NOUNS: [noun: string, emoji: string][] = [
  ['Raccoon', '🦝'], ['Streetcar', '🚋'], ['Condo Crane', '🏗️'], ['Leafs Fan', '🏒'], ['Pigeon', '🕊️'],
  ['Goose', '🪿'], ['Gardiner', '🛣️'], ['Poutine', '🍟'], ['Ferry', '⛴️'], ['Kaiju', '🦖'],
  ['Beaver', '🦫'], ['Moose', '🫎'], ['Maple Leaf', '🍁'], ['Peameal', '🥓'], ['Butter Tart', '🥧'],
  ['Squirrel', '🐿️'], ['Subway', '🚇'], ['Hot Dog Cart', '🌭'], ['Raptors Fan', '🏀'], ['Blue Jay', '⚾'],
]
const CUSTOM_EMOJI = '👷'

function randomName(): string {
  const [noun] = NOUNS[Math.floor(Math.random() * NOUNS.length)]
  return `${noun} ${1 + Math.floor(Math.random() * 99)}`
}

function emojiFor(name: string): string {
  return NOUNS.find(([noun]) => name === noun || name.startsWith(noun + ' '))?.[1] ?? CUSTOM_EMOJI
}

// Control chars, bidi overrides/isolates (they can flip the history line), and angle brackets.
const STRIP = /[\p{Cc}‪-‮⁦-⁩<>]/gu
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** Trim, collapse whitespace, strip control chars and < >, cap at 20 chars (by code points, don't split emoji). Returns '' if nothing left. */
export function cleanName(raw: string): string {
  const text = raw.replace(STRIP, '').replace(/\s+/g, ' ').trim()
  let out = ''
  let points = 0
  for (const { segment } of graphemes.segment(text)) {
    const n = [...segment].length
    if (points + n > MAX) break
    out += segment
    points += n
  }
  return out.trim()
}

// One shared name for every component; localStorage when allowed, memory otherwise.
let current: string | null = null
const listeners = new Set<() => void>()

function load(): string {
  let stored = ''
  try { stored = cleanName(localStorage.getItem(KEY) ?? '') } catch { /* blocked: memory only */ }
  const name = stored || randomName()
  if (!stored) save(name)
  return name
}

function save(name: string) {
  try { localStorage.setItem(KEY, name) } catch { /* blocked: memory only */ }
}

function getName(): string {
  if (current === null) current = load()
  return current
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function setName(raw: string) {
  const name = cleanName(raw)
  if (!name || name === getName()) return
  current = name
  save(name)
  listeners.forEach((fn) => fn())
}

/** The player's name: localStorage 'undo-toronto-name'; first visit gets a random Toronto-flavoured default. */
export function useName(): [name: string, setName: (raw: string) => void] {
  return [useSyncExternalStore(subscribe, getName, getName), setName]
}

/** Compact chip: "YOU ARE  🦝 Raccoon 42  ✎". Tap → inline input (autofocus, maxLength 20, enterKeyHint="done"); Enter/blur saves via onChange, Escape cancels. */
export function NameChip({ name, onChange }: { name: string; onChange: (raw: string) => void }): JSX.Element {
  const [draft, setDraft] = useState<string | null>(null)
  const done = useRef(false)

  const start = () => { done.current = false; setDraft(name) }
  const finish = (keep: boolean) => {
    if (done.current) return
    done.current = true
    if (keep && draft !== null && draft !== name) onChange(draft)
    setDraft(null)
  }

  if (draft === null) {
    return (
      <button type="button" className="name-chip" onClick={start} aria-label={`Your name is ${name}. Tap to change it.`}>
        <span className="name-label">You are</span>
        <span className="name-emoji" aria-hidden="true">{emojiFor(name)}</span>
        <span className="name-text">{name}</span>
        <span className="name-edit" aria-hidden="true">✎</span>
      </button>
    )
  }

  return (
    <label className="name-chip editing">
      <span className="name-label">You are</span>
      <input
        className="name-input"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); finish(true) }
          else if (e.key === 'Escape') { e.preventDefault(); finish(false) }
        }}
        onFocus={(e) => e.target.select()}
        autoFocus
        maxLength={MAX}
        enterKeyHint="done"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="words"
        spellCheck={false}
        aria-label="Your name"
      />
    </label>
  )
}
