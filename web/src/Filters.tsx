import { useEffect, useRef, useState } from 'react'
import type { Settings } from './types'

const POWER_STEPS = [
  { kw: 0, label: 'Vše' },
  { kw: 22, label: '22+' },
  { kw: 50, label: '50+' },
  { kw: 100, label: '100+' },
  { kw: 150, label: '150+' },
]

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

function PowerControl({ s, set }: FilterProps) {
  return (
    <div className="seg">
      {POWER_STEPS.map((p) => (
        <button key={p.kw} className={s.minKw === p.kw ? 'on' : ''} onClick={() => set({ minKw: p.kw })}>
          {p.label}
        </button>
      ))}
    </div>
  )
}

function RadiusControl({ s, set }: FilterProps) {
  return (
    <>
      <input
        type="range"
        min={2}
        max={300}
        value={s.radiusKm}
        onChange={(e) => set({ radiusKm: Number(e.target.value) })}
      />
      <span>{s.radiusKm} km</span>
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
    </div>
  )
}

// ---------------------------------------------------------------- mobile: chips over the map

const fmtWhen = (d: Date) =>
  d.toLocaleString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })

type Chip = 'when' | 'power' | 'radius'

export function FilterChips(props: FilterProps & { onLocate: () => void; onSettings: () => void }) {
  const { s, when, onLocate, onSettings } = props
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
        {chip('power', s.minKw ? `${s.minKw}+ kW` : 'Výkon')}
        {chip('radius', `${s.radiusKm} km`)}
        <button className="chipbtn icon" onClick={onLocate} title="Moje poloha" aria-label="Moje poloha">
          📍
        </button>
        <button className="chipbtn icon" onClick={onSettings} title="Moje karty a nastavení" aria-label="Nastavení">
          ⚙️
        </button>
      </div>
      {open && (
        <div className="chippop">
          {open === 'when' && <WhenControl {...props} />}
          {open === 'power' && <PowerControl {...props} />}
          {open === 'radius' && <RadiusControl {...props} />}
        </div>
      )}
    </div>
  )
}
