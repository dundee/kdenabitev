import { useEffect, useRef, useState } from 'react'
import type { Settings } from './types'
import { fmtKwh, powerLabel } from './pricing'
import { TickSlider } from './TickSlider'

/** Value for <input type="datetime-local"> in the browser's local time. */
const toInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export interface FilterProps {
  s: Settings
  set: (p: Partial<Settings>) => void
  when: Date | null // null = now
  setWhen: (d: Date | null) => void
  now: Date
}

// ---------------------------------------------------------------- individual controls

function WhenControl({ when, setWhen, now }: FilterProps) {
  return (
    <>
      <div className="seg">
        <button className={when === null ? 'on' : ''} onClick={() => setWhen(null)}>
          Teď
        </button>
        <button className={when !== null ? 'on' : ''} onClick={() => setWhen(when ?? now)}>
          Jindy
        </button>
      </div>
      {when !== null && (
        <input
          type="datetime-local"
          value={toInput(when)}
          onChange={(e) => e.target.value && setWhen(new Date(e.target.value))}
        />
      )}
    </>
  )
}

/** Power range: ticks spread evenly, the last one (400) means "no upper limit". */
const POWER_TICKS = [0, 50, 100, 150, 300, 400]
const POWER_MAX = POWER_TICKS[POWER_TICKS.length - 1]

function PowerControl({ s, set }: FilterProps) {
  return (
    <>
      <TickSlider
        ticks={POWER_TICKS}
        tickLabel={(v) => (v === POWER_MAX ? '∞' : String(v))}
        round={(v) => (v < 50 ? Math.round(v) : Math.round(v / 5) * 5)}
        lo={s.minKw}
        hi={s.maxKw ?? POWER_MAX}
        onChange={(lo, hi) => set({ minKw: lo, maxKw: hi >= POWER_MAX ? null : hi })}
        label="Výkon"
      />
      <span className="prange-value">{powerLabel(s.minKw, s.maxKw)}</span>
    </>
  )
}

const RADIUS_TICKS = [2, 5, 10, 15, 30, 50, 100, 150, 200, 300]

function RadiusControl({ s, set }: FilterProps) {
  return (
    <>
      <TickSlider
        ticks={RADIUS_TICKS}
        round={(v) => (v < 30 ? Math.round(v) : v < 100 ? Math.round(v / 5) * 5 : Math.round(v / 10) * 10)}
        hi={s.radiusKm}
        onChange={(_, hi) => set({ radiusKm: hi })}
        label="Okruh"
      />
      <span className="prange-value">{s.radiusKm} km</span>
    </>
  )
}

/** Max price: the last tick (25) means "no limit". */
const PRICE_TICKS = [5, 10, 15, 20, 25]
const PRICE_MAX = PRICE_TICKS[PRICE_TICKS.length - 1]

function PriceControl({ s, set }: FilterProps) {
  return (
    <>
      <TickSlider
        ticks={PRICE_TICKS}
        tickLabel={(v) => (v === PRICE_MAX ? '∞' : String(v))}
        round={(v) => Math.round(v * 2) / 2}
        hi={s.maxPrice ?? PRICE_MAX}
        onChange={(_, hi) => set({ maxPrice: hi >= PRICE_MAX ? null : hi })}
        label="Maximální cena"
      />
      <span className="prange-value">{s.maxPrice === null ? 'bez limitu' : `do ${fmtKwh(s.maxPrice)} Kč`}</span>
    </>
  )
}

// ---------------------------------------------------------------- desktop: rows in the side panel

export function Filters(props: FilterProps) {
  return (
    <div className="filters">
      <div className="row">
        <span className="lbl">Kdy</span>
        <WhenControl {...props} />
      </div>
      <div className="row">
        <span className="lbl">kW</span>
        <PowerControl {...props} />
      </div>
      <div className="row">
        <span className="lbl">Okruh</span>
        <RadiusControl {...props} />
      </div>
      <div className="row">
        <span className="lbl">Cena</span>
        <PriceControl {...props} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- mobile: chips over the map

const fmtWhen = (d: Date) =>
  d.toLocaleString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })

/** 10 → "10", 10.5 → "10,5": compact for chip labels. */
const fmtShort = (v: number) => v.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })

type Chip = 'when' | 'power' | 'radius' | 'price'

export function FilterChips(props: FilterProps & { onSettings: () => void }) {
  const { s, when, onSettings } = props
  const [open, setOpen] = useState<Chip | null>(null)
  const root = useRef<HTMLDivElement>(null)

  // Close the popover when tapping elsewhere.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => root.current?.contains(e.target as Node) || setOpen(null)
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const chip = (id: Chip, label: string) => (
    <button
      className={`chipbtn ${open === id ? 'on' : ''}`}
      onClick={() => setOpen(open === id ? null : id)}
      aria-expanded={open === id}
    >
      {label} ▾
    </button>
  )

  return (
    <div className="chipbar" ref={root}>
      <div className="chiprow">
        {chip('when', when ? fmtWhen(when) : 'Teď')}
        {chip('power', s.minKw || s.maxKw !== null ? powerLabel(s.minKw, s.maxKw) : 'Výkon')}
        {chip('radius', `${s.radiusKm} km`)}
        {chip('price', s.maxPrice === null ? 'Cena' : `≤${fmtShort(s.maxPrice)} Kč`)}
        <button className="chipbtn icon" onClick={onSettings} title="Moje karty a nastavení" aria-label="Nastavení">
          ⚙️
        </button>
      </div>
      {open && (
        <div className="chippop">
          {open === 'when' && <WhenControl {...props} />}
          {open === 'power' && <PowerControl {...props} />}
          {open === 'radius' && <RadiusControl {...props} />}
          {open === 'price' && <PriceControl {...props} />}
        </div>
      )}
    </div>
  )
}
