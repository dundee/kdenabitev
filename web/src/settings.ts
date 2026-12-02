import type { ConnType, Settings } from './types'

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

const CONN_TYPES: ConnType[] = ['ccs', 'chademo', 'type2', 'schuko', 'other']
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

/** Takes each field from stored data only if it has the right shape, so a corrupt value can't break the app. */
export function parseSettings(x: unknown): Settings {
  if (!x || typeof x !== 'object') return DEFAULT_SETTINGS
  const o = x as Record<string, unknown>
  const d = DEFAULT_SETTINGS
  const strings = (v: unknown) => Array.isArray(v) && v.every((i) => typeof i === 'string')
  return {
    plans: strings(o.plans) ? (o.plans as string[]) : d.plans,
    allowAdhoc: typeof o.allowAdhoc === 'boolean' ? o.allowAdhoc : d.allowAdhoc,
    connectors:
      strings(o.connectors) && (o.connectors as string[]).every((c) => CONN_TYPES.includes(c as ConnType))
        ? (o.connectors as ConnType[])
        : d.connectors,
    minKw: num(o.minKw) ? o.minKw : d.minKw,
    maxKw: o.maxKw === null || num(o.maxKw) ? o.maxKw : d.maxKw,
    radiusKm: num(o.radiusKm) && o.radiusKm > 0 ? o.radiusKm : d.radiusKm,
    maxPrice: o.maxPrice === null || num(o.maxPrice) ? o.maxPrice : d.maxPrice,
  }
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return parseSettings(JSON.parse(raw))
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
