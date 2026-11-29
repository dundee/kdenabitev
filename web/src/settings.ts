import type { Car, Settings } from './types'

/** Approximate specs – good enough for estimates, not authoritative. */
export const CAR_PRESETS: Record<string, { label: string; car: Car }> = {
  enyaq85: { label: 'Škoda Enyaq 85', car: { batteryKwh: 77, acKw: 11, dcKw: 135, connectors: ['ccs'] } },
  elroq85: { label: 'Škoda Elroq 85', car: { batteryKwh: 77, acKw: 11, dcKw: 175, connectors: ['ccs'] } },
  id3pro: { label: 'VW ID.3 Pro', car: { batteryKwh: 59, acKw: 11, dcKw: 120, connectors: ['ccs'] } },
  model3lr: { label: 'Tesla Model 3 LR', car: { batteryKwh: 75, acKw: 11, dcKw: 250, connectors: ['ccs', 'tesla'] } },
  modelylr: { label: 'Tesla Model Y LR', car: { batteryKwh: 75, acKw: 11, dcKw: 250, connectors: ['ccs', 'tesla'] } },
  ioniq5: { label: 'Hyundai Ioniq 5 (77 kWh)', car: { batteryKwh: 74, acKw: 11, dcKw: 230, connectors: ['ccs'] } },
  mg4: { label: 'MG4 (64 kWh)', car: { batteryKwh: 61, acKw: 11, dcKw: 140, connectors: ['ccs'] } },
  leaf40: { label: 'Nissan Leaf 40 kWh', car: { batteryKwh: 39, acKw: 6.6, dcKw: 46, connectors: ['chademo'] } },
  custom: { label: 'Vlastní…', car: { batteryKwh: 60, acKw: 11, dcKw: 100, connectors: ['ccs'] } },
}

export const DEFAULT_SETTINGS: Settings = {
  carPreset: 'enyaq85',
  car: CAR_PRESETS.enyaq85.car,
  socFrom: 20,
  socTo: 80,
  plans: [],
  allowAdhoc: true,
  mode: 'balanced',
  timeValue: 300,
  dcOnly: false,
  radiusKm: 15,
}

const KEY = 'kdenabit.settings.v1'

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    /* storage unavailable or corrupt – use defaults */
  }
  return DEFAULT_SETTINGS
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* ignore */
  }
}
