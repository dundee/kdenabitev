import type { Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  plans: [],
  allowAdhoc: true,
  connectors: ['ccs', 'type2'],
  minKw: 0,
  maxKw: null,
  radiusKm: 15,
  maxPrice: null,
}

const KEY = 'kdenabit.settings.v2'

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
