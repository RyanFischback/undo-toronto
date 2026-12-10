import { useEffect, useState, type CSSProperties, type JSX } from 'react'
import { audio } from './fx'
import './finale.css'

const DURATION_MS = 4200
const COLORS = ['#fbbf24', '#f8fafc', '#ef4444', '#3b82f6']
const BURSTS = 7
const PER_BURST = 14 // 7 x 14 = 98 particles

type Burst = { x: number; y: number; delay: number; color: string; dots: { dx: number; dy: number }[] }

/** Fireworks over the sky and lake (upper half), staggered over ~2.3 s. */
function buildBursts(): Burst[] {
  return Array.from({ length: BURSTS }, (_, b) => {
    const radius = 70 + Math.random() * 50
    const turn = Math.random() * Math.PI * 2
    return {
      x: 12 + ((b * 37 + Math.random() * 14) % 76), // spread across the width, never at the very edge
      y: 10 + Math.random() * 32,
      delay: b * 320 + Math.random() * 120,
      color: COLORS[b % COLORS.length],
      dots: Array.from({ length: PER_BURST }, (_, i) => {
        const a = turn + (i / PER_BURST) * Math.PI * 2
        const r = radius * (0.75 + Math.random() * 0.3)
        return { dx: Math.cos(a) * r, dy: Math.sin(a) * r }
      }),
    }
  })
}

function isMuted(): boolean {
  try {
    const v = localStorage.getItem('undo-toronto-muted')
    return v === '1' || v === 'true'
  } catch {
    return false
  }
}

/** Original brass fanfare (C major) plus a crowd-cheer swell, ~2.8 s, on fx.ts's shared (already unlocked) context. Returns a stop function; never throws. */
function playFanfare(): () => void {
  try {
    const shared = isMuted() ? null : audio()
    if (!shared) return () => {}
    const ac = shared.ctx
    const t0 = ac.currentTime + 0.05

    // Own bus into fx's master (gain 0.5), so stopping only fades the finale.
    const master = ac.createGain()
    master.gain.value = 0.44
    const comp = ac.createDynamicsCompressor()
    master.connect(comp).connect(shared.out)

    // One brass voice: two detuned saws through a lowpass that opens on the attack ("blat").
    const brass = (freq: number, start: number, len: number, level: number) => {
      const env = ac.createGain()
      const lp = ac.createBiquadFilter()
      lp.type = 'lowpass'
      lp.Q.value = 2
      lp.frequency.setValueAtTime(freq * 1.5, start)
      lp.frequency.linearRampToValueAtTime(freq * 6, start + 0.06)
      lp.frequency.exponentialRampToValueAtTime(freq * 3, start + 0.25)
      env.gain.setValueAtTime(0, start)
      env.gain.linearRampToValueAtTime(level, start + 0.03)
      env.gain.setTargetAtTime(level * 0.7, start + 0.05, 0.08)
      env.gain.setTargetAtTime(0, start + len, 0.06)
      lp.connect(env).connect(master)
      for (const detune of [-7, 7]) {
        const o = ac.createOscillator()
        o.type = 'sawtooth'
        o.frequency.value = freq
        o.detune.value = detune
        o.connect(lp)
        o.start(start)
        o.stop(start + len + 0.5)
      }
    }

    const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
    // [midi note, start (s), length (s)]: pickup triplet, a climb, then a held chord.
    const melody: [number, number, number][] = [
      [67, 0, 0.1], [67, 0.13, 0.1], [67, 0.26, 0.1],
      [72, 0.4, 0.26], [76, 0.7, 0.13], [74, 0.86, 0.13], [76, 1.02, 0.13], [79, 1.18, 0.28],
    ]
    for (const [n, s, l] of melody) brass(hz(n), t0 + s, l, 0.16)
    brass(hz(48), t0 + 0.4, 0.7, 0.12) // bass under the first downbeat
    for (const n of [48, 55, 60, 64, 67, 72, 76]) brass(hz(n), t0 + 1.5, 1.1, n < 60 ? 0.11 : 0.07)

    // Crowd cheer: band-passed noise, gently wobbled, swelling in under the chord.
    const len = 3.2
    const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * len), ac.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    const noise = ac.createBufferSource()
    noise.buffer = buf
    const bp = ac.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 1400
    bp.Q.value = 0.6
    const cheer = ac.createGain()
    cheer.gain.setValueAtTime(0, t0)
    cheer.gain.linearRampToValueAtTime(0.09, t0 + 1.4)
    cheer.gain.setValueAtTime(0.09, t0 + 2.2)
    cheer.gain.linearRampToValueAtTime(0, t0 + len)
    const wobble = ac.createOscillator()
    const wobbleDepth = ac.createGain()
    wobble.frequency.value = 7
    wobbleDepth.gain.value = 0.25
    const am = ac.createGain()
    am.gain.value = 0.75
    wobble.connect(wobbleDepth).connect(am.gain)
    noise.connect(bp).connect(am).connect(cheer).connect(master)
    noise.start(t0)
    wobble.start(t0)
    noise.stop(t0 + len)
    wobble.stop(t0 + len)

    const unplug = () => {
      try { comp.disconnect() } catch { /* already gone */ }
    }
    const done = setTimeout(unplug, (len + 0.6) * 1000)
    return () => {
      clearTimeout(done)
      try {
        master.gain.setTargetAtTime(0, ac.currentTime, 0.04)
      } catch { /* ignore */ }
      setTimeout(unplug, 250)
    }
  } catch {
    return () => {}
  }
}

/** Plays once each time `active` turns true (the whole city just fell). Lasts ~4 s, then fades; must not block taps (pointer-events none, aria-hidden), z-index 18, position fixed full-screen. */
export function Finale({ active }: { active: boolean }): JSX.Element | null {
  const [run, setRun] = useState<{ id: number; bursts: Burst[] } | null>(null)

  useEffect(() => {
    if (!active) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const frame = requestAnimationFrame(() => setRun({ id: Date.now(), bursts: reduced ? [] : buildBursts() }))
    const stopAudio = playFanfare()
    const end = setTimeout(() => setRun(null), DURATION_MS)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(end)
      stopAudio()
      setRun(null)
    }
  }, [active])

  if (!run || !active) return null
  return (
    <div key={run.id} className="finale" aria-hidden="true">
      <div className="finale-glow" />
      <div className="finale-flash" />
      {run.bursts.map((b, i) => (
        <div key={i} className="finale-burst" style={{ left: `${b.x}%`, top: `${b.y}%`, '--c': b.color, '--d': `${b.delay}ms` } as CSSProperties}>
          <i className="finale-core" />
          {b.dots.map((d, j) => (
            <i key={j} className="finale-dot" style={{ '--dx': `${d.dx.toFixed(1)}px`, '--dy': `${d.dy.toFixed(1)}px` } as CSSProperties} />
          ))}
        </div>
      ))}
      <p className="finale-line">🎆 The whole city is down. Someone hit Rewind!</p>
    </div>
  )
}
