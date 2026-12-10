// A very quiet ambient bed for the city: a night hum while it stands, rumble and debris as it falls,
// thin wind once it's gone. Plain Web Audio, never throws, silent when muted.
// Six nodes run continuously (noise -> bandpass -> gain, triangle pad -> gain, both -> bus); crackles are short one-shots.
// Kept around -30 dB under the hits and mostly low-mid, so 30 phones in one room stay a hum, not a roar.

import { audio } from './fx'

const TICK_MS = 500 // polls mute/unlock and drives gusts, crackle and pad breathing
const FADE = 0.6 // setTargetAtTime constant: ~95% of the way in ~2 s
const C3 = 130.81 // the hits' pentatonic root (C), an octave below C4
const REWIND_BUS = 0.4 // the bed ducks under the rewind whir

// [destruction level, bandpass Hz, bandpass Q, noise gain, pad gain]; values between anchors are interpolated.
const MIX: number[][] = [
  [0, 380, 0.8, 0.2, 0.012], // whole city: distant traffic + soft pad
  [0.6, 170, 1, 0.45, 0.005], // heavy damage: low rumble, pad receding
  [1, 650, 4, 0.18, 0], // all down: thin, narrow wind and nothing else
]

type Bed = {
  ctx: AudioContext
  noise: AudioBuffer
  bus: GainNode
  filter: BiquadFilterNode
  noiseGain: GainNode
  src: AudioBufferSourceNode
  pad: OscillatorNode
  padGain: GainNode
}

let bed: Bed | null = null
let timer: number | undefined
let level = 0
let rewindUntil = 0 // ctx time the current rewind ends
let noiseBuf: AudioBuffer | null = null

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

/** [Hz, Q, noise gain, pad gain] for destruction level `l`. */
function mix(l: number): number[] {
  for (let i = 1; i < MIX.length; i++) {
    const a = MIX[i - 1]
    const b = MIX[i]
    if (l <= b[0]) {
      const k = (l - a[0]) / (b[0] - a[0])
      return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k)
    }
  }
  return MIX[MIX.length - 1].slice(1)
}

/** Three seconds of white noise; long enough that the loop doesn't read as a pattern. */
function noiseFor(ctx: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf
  const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return (noiseBuf = buf)
}

function hidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

/** Moves the bus to where it should be now (0 hidden, ducked while rewinding, else 1), returning after a rewind. */
function setBus(b: Bed, tc: number) {
  const t = b.ctx.currentTime
  const g = b.bus.gain
  g.cancelScheduledValues(t)
  if (hidden()) return g.setTargetAtTime(0, t, tc)
  g.setTargetAtTime(t < rewindUntil ? REWIND_BUS : 1, t, tc)
  if (t < rewindUntil) g.setTargetAtTime(1, rewindUntil, 0.3)
}

/** Crossfades the bed toward the current level. Filter moves wait for a running rewind to finish. */
function apply(b: Bed, tc: number) {
  const t = b.ctx.currentTime
  const [hz, q, ng, pg] = mix(level)
  b.filter.Q.setTargetAtTime(q, t, tc)
  b.noiseGain.gain.setTargetAtTime(ng, t, tc)
  b.padGain.gain.setTargetAtTime(pg, t, tc)
  b.filter.frequency.setTargetAtTime(hz, Math.max(t, rewindUntil), tc)
}

function build(ctx: AudioContext, out: AudioNode) {
  const noise = noiseFor(ctx)
  const [hz, q, ng, pg] = mix(level)
  const b: Bed = {
    ctx,
    noise,
    bus: new GainNode(ctx, { gain: 0 }),
    filter: new BiquadFilterNode(ctx, { type: 'bandpass', frequency: hz, Q: q }),
    noiseGain: new GainNode(ctx, { gain: ng }),
    src: new AudioBufferSourceNode(ctx, { buffer: noise, loop: true }),
    pad: new OscillatorNode(ctx, { type: 'triangle', frequency: C3 }),
    padGain: new GainNode(ctx, { gain: pg }),
  }
  b.src.connect(b.filter).connect(b.noiseGain).connect(b.bus)
  b.pad.connect(b.padGain).connect(b.bus)
  b.bus.connect(out)
  b.src.start(0, Math.random() * 3)
  b.pad.start()
  bed = b
  setBus(b, 0.8) // soft fade-in
}

/** Fades the bed out over ~6 x `tc` seconds and lets it go. */
function teardown(tc: number) {
  const b = bed
  bed = null
  if (!b) return
  try {
    const t = b.ctx.currentTime
    b.bus.gain.cancelScheduledValues(t)
    b.bus.gain.setTargetAtTime(0, t, tc)
    b.pad.onended = () => { try { b.bus.disconnect() } catch { /* already gone */ } }
    b.src.stop(t + tc * 6)
    b.pad.stop(t + tc * 6)
  } catch { /* ignore */ }
}

/** A faint distant debris crackle: a few clicks of bandpassed noise on one gain, ~100-300 ms. */
function crackle(b: Bed) {
  const { ctx } = b
  const t = ctx.currentTime + Math.random() * 0.3
  const src = new AudioBufferSourceNode(ctx, { buffer: b.noise, playbackRate: 0.7 + Math.random() * 0.6 })
  const g = new GainNode(ctx, { gain: 0 })
  let at = t
  for (let i = 0, n = 3 + Math.floor(Math.random() * 3); i < n; i++) {
    g.gain.setValueAtTime(0.1 + Math.random() * 0.1, at)
    g.gain.setTargetAtTime(0, at, 0.006)
    at += 0.02 + Math.random() * 0.06
  }
  src.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 700 + Math.random() * 900, Q: 3 }))
    .connect(g).connect(b.bus)
  src.start(t, Math.random() * 2, at - t + 0.05)
}

function tick() {
  try {
    const a = audio()
    if (!a) return teardown(0.01) // muted or locked: silent at once
    if (!bed) return build(a.ctx, a.out)
    const b = bed
    const t = b.ctx.currentTime
    if (hidden() || t < rewindUntil) return
    const [hz, , ng, pg] = mix(level)
    // Wind gusts once the city is mostly gone: the band wanders and swells.
    if (level > 0.72 && Math.random() < 0.35) {
      b.filter.frequency.setTargetAtTime(hz * (0.6 + Math.random() * 0.9), t, 1.2)
      b.noiseGain.gain.setTargetAtTime(ng * (0.5 + Math.random()), t, 1.2)
    }
    // Debris settles while the city is coming down, not once it's flat.
    const debris = clamp01((level - 0.25) / 0.3) * clamp01((1 - level) / 0.15)
    if (Math.random() < 0.15 * debris) crackle(b)
    // The pad breathes slowly so it never sits dead still.
    if (pg > 0 && Math.random() < 0.3) b.padGain.gain.setTargetAtTime(pg * (0.7 + Math.random() * 0.6), t, 2)
  } catch { /* ignore */ }
}

function onVisibility() {
  try { if (bed) setBus(bed, 0.4) } catch { /* ignore */ }
}

/** Start/stop the bed (idempotent). Starts only if audio() is non-null; call again later if it was null. */
export function startAmbient(): void {
  try {
    if (timer === undefined) {
      // Also picks up an unlock or unmute later, so a null audio() now isn't fatal.
      timer = window.setInterval(tick, TICK_MS)
      document.addEventListener('visibilitychange', onVisibility)
    }
    if (!bed) {
      const a = audio()
      if (a) build(a.ctx, a.out)
    }
  } catch { /* ignore */ }
}

export function stopAmbient(): void {
  try {
    if (timer !== undefined) window.clearInterval(timer)
    timer = undefined
    document.removeEventListener('visibilitychange', onVisibility)
  } catch { /* ignore */ }
  teardown(0.15)
}

/** 0..1, the fraction of the city down. Crossfades over ~2 s: whole city = soft night hum (filtered noise "distant traffic" + a gentle low pad on a pentatonic root C); heavier destruction = add low rumble and occasional distant debris crackle; fully down = near-silence with wind. */
export function setDestruction(value: number): void {
  level = Number.isFinite(value) ? clamp01(value) : 0
  try { if (bed) apply(bed, FADE) } catch { /* ignore */ }
}

/** During Rewind: pitch everything up and sweep a filter (tape rewind feel) for ms, then back. */
export function ambientRewind(ms: number): void {
  try {
    const b = bed
    if (!b) return
    const dur = Math.min(Math.max(Number.isFinite(ms) ? ms : 0, 200), 6000) / 1000
    const t = b.ctx.currentTime
    const end = t + dur
    rewindUntil = end
    // Pad glides up an octave; the noise band sweeps up (white noise has no pitch, so the band carries it).
    const detune = b.pad.detune
    detune.cancelScheduledValues(t)
    detune.setValueAtTime(detune.value, t)
    detune.linearRampToValueAtTime(1200, end)
    detune.setTargetAtTime(0, end, 0.12)
    const freq = b.filter.frequency
    freq.cancelScheduledValues(t)
    freq.setValueAtTime(Math.max(freq.value, 40), t)
    freq.exponentialRampToValueAtTime(2600, end)
    freq.setTargetAtTime(mix(level)[0], end, 0.2) // apply() adds the latest level at `end` if it changes meanwhile
    setBus(b, 0.1)
  } catch { /* ignore */ }
}
