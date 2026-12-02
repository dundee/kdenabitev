import type { CSSProperties } from 'react'

/**
 * Charging power range slider (two thumbs). Ticks are spread evenly, not linearly in kW, so the
 * common 0–150 kW range gets most of the track. Values near a tick snap to it; elsewhere any
 * value is allowed. The right end means "no upper limit".
 */
const TICKS = [0, 50, 100, 150, 300, 400] // kW; the last one stands for ∞
const STEPS = 1000 // resolution of the underlying <input type="range">
const SNAP = 0.035 // snap distance to a tick, as a fraction of the track

const SEG = 1 / (TICKS.length - 1)

/** Track position (0..1) → kW. */
function toKw(p: number): number {
  const i = Math.min(Math.floor(p / SEG), TICKS.length - 2)
  return TICKS[i] + ((p - i * SEG) / SEG) * (TICKS[i + 1] - TICKS[i])
}

/** kW → track position (0..1). */
function toPos(kw: number): number {
  for (let i = 0; i < TICKS.length - 1; i++) {
    if (kw <= TICKS[i + 1]) return (i + (kw - TICKS[i]) / (TICKS[i + 1] - TICKS[i])) * SEG
  }
  return 1
}

/** Snap to a nearby tick, otherwise round to a sensible step. */
function snap(p: number): number {
  const tick = Math.round(p / SEG)
  if (Math.abs(p - tick * SEG) <= SNAP) return TICKS[tick]
  const kw = toKw(p)
  return kw < 50 ? Math.round(kw) : Math.round(kw / 5) * 5
}

const MAX = TICKS[TICKS.length - 1]

export function PowerRange({
  minKw,
  maxKw,
  onChange,
}: {
  minKw: number
  maxKw: number | null
  onChange: (minKw: number, maxKw: number | null) => void
}) {
  const lo = toPos(minKw)
  const hi = maxKw === null ? 1 : toPos(maxKw)
  const set = (which: 'lo' | 'hi', raw: number) => {
    const kw = snap(raw / STEPS)
    // The lower bound can't reach "∞", and the thumbs can't cross.
    if (which === 'lo') onChange(Math.min(kw, maxKw ?? TICKS[TICKS.length - 2], TICKS[TICKS.length - 2]), maxKw)
    else onChange(minKw, kw >= MAX ? null : Math.max(kw, minKw))
  }
  return (
    <div className="prange" style={{ '--lo': lo, '--hi': hi } as CSSProperties}>
      <div className="prange-track">
        <div className="prange-fill" />
        {TICKS.map((t, i) => (
          <span key={t} className="prange-tick" style={{ left: `${i * SEG * 100}%` }} />
        ))}
      </div>
      <input
        type="range"
        min={0}
        max={STEPS}
        value={Math.round(lo * STEPS)}
        onChange={(e) => set('lo', Number(e.target.value))}
        aria-label="Minimální výkon"
      />
      <input
        type="range"
        min={0}
        max={STEPS}
        value={Math.round(hi * STEPS)}
        onChange={(e) => set('hi', Number(e.target.value))}
        aria-label="Maximální výkon"
      />
      <div className="prange-labels">
        {TICKS.map((t, i) => (
          <span key={t} style={{ left: `${i * SEG * 100}%` }}>
            {i === TICKS.length - 1 ? '∞' : t}
          </span>
        ))}
      </div>
    </div>
  )
}
