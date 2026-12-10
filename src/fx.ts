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

function vibrate(pattern: number | number[]) {
  try { navigator.vibrate?.(pattern) } catch { /* unsupported */ }
}

/** Call from any user gesture (pointerdown). Creates/resumes the AudioContext lazily. Safe to call repeatedly. */
export function unlockAudio(): void {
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

/** Sine thud whose pitch falls from `hz` to a low rumble. */
function thud(ac: AudioContext, t: number, peak: number, dur: number, hz: number) {
  const osc = ac.createOscillator()
  osc.frequency.setValueAtTime(hz, t)
  osc.frequency.exponentialRampToValueAtTime(38, t + dur)
  osc.connect(envelope(ac, t, peak, dur))
  osc.start(t)
  osc.stop(t + dur + 0.05)
}

/** Demolish: thud + crumble. Returns false if the voice cap is full. */
function demolish(scale: number, dur: number, fromHz: number): boolean {
  const ac = live()
  if (!ac) return false
  const t = ac.currentTime
  voiceEnds = voiceEnds.filter((end) => end > t)
  if (voiceEnds.length >= MAX_VOICES) return false
  voiceEnds.push(t + dur)
  thud(ac, t, 0.9 * scale, dur * 0.7, 110 + Math.random() * 30)
  rubble(ac, t + 0.015, 0.45 * scale, dur, fromHz)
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
