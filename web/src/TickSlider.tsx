import type { CSSProperties } from 'react'

/**
 * Slider with fixed ticks spread evenly along the track (not linearly by value), so the small
 * values that matter most get enough room. Values near a tick snap to it; elsewhere any value is
 * allowed, rounded by `round`. With `lo` set it has two thumbs (from–to), otherwise one (up to).
 */
const STEPS = 1000 // resolution of the underlying <input type="range">
const SNAP = 0.035 // snap distance to a tick, as a fraction of the track

interface Props {
  ticks: number[] // ascending
  tickLabel?: (v: number, i: number) => string
  round: (v: number) => number
  lo?: number // lower value; two thumbs when set
  hi: number
  onChange: (lo: number, hi: number) => void
  label: string // accessible name
}

export function TickSlider({ ticks, tickLabel = (v) => String(v), round, lo, hi, onChange, label }: Props) {
  const seg = 1 / (ticks.length - 1)
  const toValue = (p: number) => {
    const i = Math.min(Math.floor(p / seg), ticks.length - 2)
    return ticks[i] + ((p - i * seg) / seg) * (ticks[i + 1] - ticks[i])
  }
  const toPos = (v: number) => {
    for (let i = 0; i < ticks.length - 1; i++) {
      if (v <= ticks[i + 1]) return Math.max(0, (i + (v - ticks[i]) / (ticks[i + 1] - ticks[i])) * seg)
    }
    return 1
  }
  const snap = (p: number) => {
    const t = Math.round(p / seg)
    return Math.abs(p - t * seg) <= SNAP ? ticks[t] : round(toValue(p))
  }

  const two = lo !== undefined
  const loPos = two ? toPos(lo) : 0
  const hiPos = toPos(hi)
  const last = ticks[ticks.length - 1]

  return (
    <div className="prange" style={{ '--lo': loPos, '--hi': hiPos } as CSSProperties}>
      <div className="prange-track">
        <div className="prange-fill" />
        {ticks.map((t, i) => (
          <span key={t} className="prange-tick" style={{ left: `${i * seg * 100}%` }} />
        ))}
      </div>
      {two && (
        <input
          type="range"
          min={0}
          max={STEPS}
          value={Math.round(loPos * STEPS)}
          // The lower thumb stops one tick before the end and never passes the upper one.
          onChange={(e) => onChange(Math.min(snap(Number(e.target.value) / STEPS), hi, ticks[ticks.length - 2]), hi)}
          aria-label={`${label} od`}
        />
      )}
      <input
        type="range"
        min={0}
        max={STEPS}
        value={Math.round(hiPos * STEPS)}
        onChange={(e) => {
          const v = snap(Number(e.target.value) / STEPS)
          onChange(lo ?? ticks[0], Math.min(last, two ? Math.max(v, lo) : v))
        }}
        aria-label={two ? `${label} do` : label}
      />
      <div className="prange-labels">
        {ticks.map((t, i) => (
          <span key={t} style={{ left: `${i * seg * 100}%` }}>
            {tickLabel(t, i)}
          </span>
        ))}
      </div>
    </div>
  )
}
