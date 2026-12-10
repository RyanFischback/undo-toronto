// Synthesized sound + haptics for the city. Plain Web Audio API, no files, never throws.

const MUTE_KEY = 'undo-toronto-muted'
const MAX_VOICES = 4 // cap on overlapping demolish sounds, so a busy room never becomes a roar
const DISTANT_GAP_MS = 80

let ctx: AudioContext | null = null
let master: GainNode | null = null
let noise: AudioBuffer | null = null
let muted = readMuted()
let voiceEnds: number[] = [] // ctx times at which current demolish voices finish
let lastDistant = 0

function readMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

let touched = false // browsers refuse vibration before the first tap, and log an error
function vibrate(pattern: number | number[]) {
  if (!touched) return
  try { navigator.vibrate?.(pattern) } catch { /* unsupported */ }
}

/** Call from any user gesture (pointerdown). Creates/resumes the AudioContext lazily. Safe to call repeatedly. */
export function unlockAudio(): void {
  touched = true
  try {
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      ctx = new Ctor()
      master = new GainNode(ctx, { gain: 0.5 }) // moderate overall level
      master.connect(ctx.destination)
      // One second of white noise, shared by every sound.
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      // Older iOS only unlocks after something plays inside the gesture.
      const blip = new AudioBufferSourceNode(ctx, { buffer: ctx.createBuffer(1, 1, ctx.sampleRate) })
      blip.connect(master)
      blip.start()
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
  } catch { /* no audio on this browser */ }
}

/** The running context, or null if sound can't or shouldn't play right now. */
function live(): AudioContext | null {
  return !muted && ctx && master && noise && ctx.state === 'running' ? ctx : null
}

/** The shared, already-unlocked context and its master output (for longer sounds like the finale), or null if muted/unavailable. */
export function audio(): { ctx: AudioContext; out: AudioNode } | null {
  const ac = live()
  return ac && master ? { ctx: ac, out: master } : null
}

/** Gain node with a fast attack and exponential decay to silence at `t + dur`. */
function envelope(ac: AudioContext, t: number, peak: number, dur: number): GainNode {
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  g.connect(master!)
  return g
}

/** Lowpassed noise burst starting at `t`; the filter closes over `dur` so it crumbles away. */
function rubble(ac: AudioContext, t: number, peak: number, dur: number, fromHz: number) {
  // Random playback rate: each block sounds a little different.
  const src = new AudioBufferSourceNode(ac, { buffer: noise, playbackRate: 0.8 + Math.random() * 0.4 })
  const lp = new BiquadFilterNode(ac, { type: 'lowpass', frequency: fromHz })
  lp.frequency.setValueAtTime(fromHz, t)
  lp.frequency.exponentialRampToValueAtTime(200, t + dur)
  src.connect(lp).connect(envelope(ac, t, peak, dur))
  src.start(t, Math.random() * 0.5, dur + 0.05)
}

/** Sine thud whose pitch falls from `hz` to a low rumble at `toHz`. */
function thud(ac: AudioContext, t: number, peak: number, dur: number, hz: number, toHz = 38) {
  const osc = ac.createOscillator()
  osc.frequency.setValueAtTime(hz, t)
  osc.frequency.exponentialRampToValueAtTime(toHz, t + dur)
  osc.connect(envelope(ac, t, peak, dur))
  osc.start(t)
  osc.stop(t + dur + 0.05)
}

/** Takes one of the MAX_VOICES slots until `t + dur`; false (play nothing) if they're all busy. */
function claimVoice(t: number, dur: number): boolean {
  voiceEnds = voiceEnds.filter((end) => end > t)
  if (voiceEnds.length >= MAX_VOICES) return false
  voiceEnds.push(t + dur)
  return true
}

/** Short pitched tone (triangle + a soft octave shimmer) for the musical layer of hits and chimes. */
function tone(ac: AudioContext, t: number, hz: number, peak: number, dur: number) {
  const g = envelope(ac, t, peak, dur)
  for (const [type, mult, level] of [['triangle', 1, 1], ['sine', 2, 0.35]] as const) {
    const osc = new OscillatorNode(ac, { type, frequency: hz * mult })
    osc.connect(new GainNode(ac, { gain: level })).connect(g)
    osc.start(t)
    osc.stop(t + dur + 0.05)
  }
}

/** Demolish: thud + crumble, everything scaled in pitch by `pitch`. Returns false if the voice cap is full. */
function demolish(scale: number, dur: number, fromHz: number, pitch = 1): boolean {
  const ac = live()
  if (!ac) return false
  const t = ac.currentTime
  if (!claimVoice(t, dur)) return false
  thud(ac, t, 0.9 * scale, dur * 0.7, (110 + Math.random() * 30) * pitch, 38 * Math.sqrt(pitch))
  rubble(ac, t + 0.015, 0.45 * scale, dur, fromHz * pitch)
  return true
}

/** Your own demolish: a satisfying low thud + short crumbling noise burst (~300-450 ms) and navigator.vibrate?.(35). */
export function crunch(): void {
  try { demolish(1, 0.42, 2200) } catch { /* ignore */ }
  vibrate(35)
}

/** Someone else's demolish: same family, quieter and shorter (~200 ms), no vibration. */
export function distant(): void {
  try {
    const now = performance.now()
    if (now - lastDistant < DISTANT_GAP_MS) return
    if (demolish(0.35, 0.2, 900)) lastDistant = now
  } catch { /* ignore */ }
}

/** Major pentatonic degrees in semitones: any mix of these notes sounds consonant, so a room of phones never clashes. */
const PENTATONIC = [0, 2, 4, 7, 9]
const C4 = 261.63

/** Semitones above the root for pentatonic step `n` (0, 1, 2 … climbing through octaves). */
function pentatonic(n: number): number {
  return 12 * Math.floor(n / 5) + PENTATONIC[n % 5]
}

/** A hit in a combo: like crunch() but climbing a major pentatonic scale by `step` (0..12, C4 up to E6) and a little brighter; vibrate 20 ms. */
export function hit(step: number): void {
  try {
    const st = Math.round(Math.min(Math.max(Number.isFinite(step) ? step : 0, 0), 12))
    const semis = pentatonic(st)
    const ac = live()
    // The crunch body rises half as far as the note, so it stays a crunch; the note on top carries the climb.
    if (ac && demolish(1, 0.38, 2600, 2 ** (semis / 24))) tone(ac, ac.currentTime, C4 * 2 ** (semis / 12), 0.1, 0.16)
  } catch { /* ignore */ }
  vibrate(20)
}

/** Others' hits from one batch: a quick, quiet arpeggio (max 6 notes, 60 ms apart), each block on its own fixed note. */
export function playBatch(blocks: number[]): void {
  try {
    const ac = live()
    if (!ac || !blocks.length) return
    const notes = blocks.slice(0, 6)
    const t = ac.currentTime
    if (!claimVoice(t, notes.length * 0.06 + 0.15)) return
    notes.forEach((block, i) => {
      // Column (block % 6) picks the note, west → east = low → high: C5 D5 E5 G5 A5 C6.
      const col = Number.isFinite(block) ? ((Math.trunc(block) % 6) + 6) % 6 : 0
      const at = t + i * 0.06
      tone(ac, at, 2 * C4 * 2 ** (pentatonic(col) / 12), 0.025, 0.12) // ~20% of your own hit
      rubble(ac, at, 0.06, 0.08, 1500) // a faint crumble so it still reads as demolition
    })
  } catch { /* ignore */ }
}

/** A building falls: deep boom + rumble + debris rattle (~700 ms), vibrate [40,30,60]. Louder than crunch but not harsh. */
export function topple(): void {
  vibrate([40, 30, 60])
  try {
    const ac = live()
    if (!ac) return
    // Starts just after the hit that caused it, so the two thuds don't stack into a clipped peak.
    const t = ac.currentTime + 0.06
    if (!claimVoice(t, 0.75)) return
    thud(ac, t, 1, 0.7, 72, 28) // deep boom
    thud(ac, t, 0.35, 0.45, 145, 50) // its upper body, so small speakers still hear the boom
    rubble(ac, t + 0.02, 0.5, 0.72, 700) // low rumble
    // Debris rattle: a few small bandpassed noise ticks scattered through the fall, softened by a lowpass.
    for (let i = 0; i < 7; i++) {
      const at = t + 0.12 + Math.random() * 0.5
      const src = new AudioBufferSourceNode(ac, { buffer: noise, playbackRate: 0.8 + Math.random() * 0.4 })
      const bp = new BiquadFilterNode(ac, { type: 'bandpass', frequency: 900 + Math.random() * 1800, Q: 2.5 })
      src.connect(bp).connect(new BiquadFilterNode(ac, { type: 'lowpass', frequency: 3000 }))
        .connect(envelope(ac, at, 0.12 + Math.random() * 0.12, 0.05 + Math.random() * 0.06))
      src.start(at, Math.random() * 0.5, 0.15)
    }
  } catch { /* ignore */ }
}

/** Combo milestone (5, 10, 20…): a short bright 2-3 note arpeggio, original, cheerful. */
export function comboChime(level: number): void {
  try {
    const ac = live()
    if (!ac) return
    const t = ac.currentTime + 0.05 // lands just after the hit
    if (!claimVoice(t, 0.45)) return
    // Arpeggio in the same pentatonic key as the hits, starting one scale step higher per milestone
    // (5 → C5, 10 → D5, 15 → E5 …, capped at 25). 5: two notes; 10+: three.
    const tier = Math.max(0, Math.min(Math.floor((Number(level) || 5) / 5) - 1, 4))
    const base = 5 + tier
    const steps = tier === 0 ? [base, base + 3] : [base, base + 2, base + 3]
    steps.forEach((step, i) => {
      const last = i === steps.length - 1
      tone(ac, t + i * 0.065, C4 * 2 ** (pentatonic(step) / 12), 0.14, last ? 0.32 : 0.14) // last note rings a little
    })
  } catch { /* ignore */ }
}

/** Rewind: a tape-rewind whir lasting `ms` (pitch rising, slight wobble), ending with a soft "click"; vibrate pattern short. */
export function rewindSound(ms: number): void {
  vibrate([15, 40, 15])
  try {
    const ac = live()
    if (!ac) return
    const t = ac.currentTime
    const dur = Math.min(Math.max(ms, 200), 6000) / 1000
    // Whir: a filtered sawtooth rising in pitch, with a slow wobble on its detune.
    const osc = new OscillatorNode(ac, { type: 'sawtooth', frequency: 140 })
    osc.frequency.setValueAtTime(140, t)
    osc.frequency.exponentialRampToValueAtTime(620, t + dur)
    const wobble = new OscillatorNode(ac, { frequency: 6 })
    wobble.connect(new GainNode(ac, { gain: 25 })).connect(osc.detune) // +/-25 cents
    const lp = new BiquadFilterNode(ac, { type: 'lowpass', frequency: 1400 })
    const g = ac.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.08)
    g.gain.setValueAtTime(0.12, t + dur - 0.06)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    osc.connect(lp).connect(g).connect(master!)
    for (const o of [osc, wobble]) { o.start(t); o.stop(t + dur + 0.05) }
    // Click: a tiny bandpassed noise tick as the tape stops.
    const click = new AudioBufferSourceNode(ac, { buffer: noise })
    click.connect(new BiquadFilterNode(ac, { type: 'bandpass', frequency: 2500 })).connect(envelope(ac, t + dur, 0.35, 0.03))
    click.start(t + dur, 0, 0.05)
  } catch { /* ignore */ }
}

export function isMuted(): boolean {
  return muted
}

/** Persists in localStorage key 'undo-toronto-muted'. Muting stops nothing already playing; just prevents new sounds. */
export function setMuted(value: boolean): void {
  muted = value
  try { localStorage.setItem(MUTE_KEY, value ? '1' : '0') } catch { /* storage blocked */ }
}
