import type { JSX } from 'react'
import './progress.css'

/** Room goal. `down` = buildings currently demolished, `total` = buildings in the city (31). */
export function Progress({ down, total, rewinding }: { down: number; total: number; rewinding: boolean }): JSX.Element {
  const ratio = total > 0 ? Math.min(down / total, 1) : 0
  const fallen = total > 0 && down >= total && !rewinding
  const state = rewinding ? 'rewinding' : fallen ? 'fallen' : ratio >= 0.75 ? 'hot' : ''

  return (
    <section className={`progress ${state}`}>
      <div
        className="progress-bar"
        role="progressbar"
        aria-label="City demolished"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={down}
        aria-valuetext={`${down} of ${total} blocks demolished`}
      >
        <div className="progress-head">
          <span>{rewinding ? 'Rewinding…' : 'City demolished'}</span>
          <b>{down} / {total}</b>
        </div>
        <div className="progress-track">
          <i style={{ transform: `scaleX(${ratio})` }} />
        </div>
      </div>
      <div className="progress-fallen" aria-live="polite">
        {fallen && (
          <>
            <strong>Toronto has fallen</strong>
            <span>Hit Rewind to bring it back</span>
          </>
        )}
      </div>
    </section>
  )
}
