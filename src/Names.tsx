import { useRef, useState, useSyncExternalStore } from 'react'
import type { JSX } from 'react'
import './names.css'

const KEY = 'undo-toronto-name'
const CHOSEN = 'undo-toronto-name-chosen' // '1' once the player picked a name or chose to stay anonymous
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
// '' means the player chose to stay anonymous (the history says "Someone").
let current: string | null = null
let chosen = (() => { try { return localStorage.getItem(CHOSEN) === '1' } catch { return false } })()
const listeners = new Set<() => void>()

function load(): string {
  let stored = ''
  try { stored = cleanName(localStorage.getItem(KEY) ?? '') } catch { /* blocked: memory only */ }
  if (chosen && !stored) return ''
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

/** Saves a name; an empty one means anonymous. Either way the welcome card won't ask again. */
function setName(raw: string) {
  const name = cleanName(raw)
  chosen = true
  try { localStorage.setItem(CHOSEN, '1') } catch { /* memory only */ }
  current = name
  save(name)
  listeners.forEach((fn) => fn())
}

function getChosen() { getName(); return chosen }

/** Whether this player has already answered the welcome card. */
export function useNameChosen(): boolean {
  return useSyncExternalStore(subscribe, getChosen, getChosen)
}

/**
 * First visit: "What should the city call you?" with a suggested Toronto name to keep or replace,
 * and a quiet way to stay anonymous. Never blocks the city; ignoring it keeps the suggested name.
 */
export function NamePrompt({ suggested, onChange }: { suggested: string; onChange: (raw: string) => void }): JSX.Element {
  const [draft, setDraft] = useState(suggested)
  return (
    <form className="name-prompt" onSubmit={(e) => { e.preventDefault(); onChange(cleanName(draft) || suggested) }}>
      <label className="name-prompt-q" htmlFor="name-prompt-input">What should the city call you?</label>
      <div className="name-prompt-row">
        <input
          id="name-prompt-input"
          className="name-prompt-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          maxLength={MAX}
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          spellCheck={false}
        />
        <button type="submit" className="name-prompt-go">That's me</button>
      </div>
      <button type="button" className="name-prompt-anon" onClick={() => onChange('')}>Stay anonymous</button>
    </form>
  )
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
    if (keep && draft !== null && cleanName(draft) !== name) onChange(draft)
    setDraft(null)
  }

  if (draft === null) {
    return (
      <button type="button" className="name-chip" onClick={start} aria-label={name ? `Your name is ${name}. Tap to change it.` : 'You are anonymous. Tap to pick a name.'}>
        <span className="name-label">You are</span>
        <span className="name-emoji" aria-hidden="true">{!name ? '🕶️' : /^\p{Extended_Pictographic}/u.test(name) ? '' : emojiFor(name)}</span>
        <span className="name-text">{name || 'Anonymous'}</span>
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
