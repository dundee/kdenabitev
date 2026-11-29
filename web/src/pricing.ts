import type { Car, Connector, LatLon, Plan, Rule, Settings, Site, Tariffs } from './types'

/** Assumed power when the source doesn't state it. */
const DEFAULT_KW = { AC: 11, DC: 50 }
/** Charging losses: billed energy = energy into battery / efficiency. */
const EFFICIENCY = { AC: 0.9, DC: 0.95 }
const ROAD_FACTOR = 1.3 // straight line → road distance
const AVG_SPEED_KMH = 50
const CONSUMPTION_KWH_KM = 0.18
const DRIVE_PRICE_KWH = 10 // CZK, cost of energy used to drive to the charger

export interface Option {
  site: Site
  conn: Connector
  plan: Plan
  rule: Rule
  powerKw: number // average effective power over the session
  powerAssumed: boolean // connector power unknown, default used
  chargeMin: number
  energyKwh: number // billed energy
  cost: number // CZK for the session
  hasIdleFee: boolean
}

export interface Ranked {
  site: Site
  best: Option
  distKm: number // estimated road distance
  driveMin: number
  score: number
}

export function ruleFor(plan: Plan, site: Site, conn: Connector): Rule | undefined {
  const op = site.op
  if (!op) return undefined
  const kw = conn.kw || DEFAULT_KW[conn.k]
  return plan.rules.find(
    (r) =>
      (r.operators.includes(op) || (r.operators.includes('*') && !r.except?.includes(op))) &&
      (!r.kind || r.kind === conn.k) &&
      (!r.minKw || kw >= r.minKw) &&
      (!r.maxKw || kw <= r.maxKw),
  )
}

export function carCanUse(car: Car, conn: Connector): boolean {
  if (conn.k === 'AC') return conn.t === 'type2' || conn.t === 'type1'
  return car.connectors.includes(conn.t)
}

/**
 * Simple DC charging curve: full peak power up to 50 % SoC, then linear taper to 30 % of peak at 100 %.
 * Integrated in 1 % steps so that station-limited power is handled correctly.
 */
export function chargeTime(car: Car, conn: Connector, socFrom: number, socTo: number) {
  const stationKw = conn.kw || DEFAULT_KW[conn.k]
  const stepKwh = car.batteryKwh / 100
  let hours = 0
  for (let soc = socFrom; soc < socTo; soc++) {
    let p: number
    if (conn.k === 'AC') {
      p = Math.min(stationKw, car.acKw)
    } else {
      const taper = soc < 50 ? 1 : 1 - (0.7 * (soc - 50)) / 50
      p = Math.min(stationKw, car.dcKw * taper)
    }
    hours += stepKwh / Math.max(p, 0.5)
  }
  const energy = (car.batteryKwh * (socTo - socFrom)) / 100
  return { minutes: hours * 60, avgKw: hours > 0 ? energy / hours : 0, energyKwh: energy / EFFICIENCY[conn.k] }
}

export function sessionCost(rule: Rule, energyKwh: number, minutes: number): number {
  return (rule.kwh ?? 0) * energyKwh + (rule.minute ?? 0) * minutes + (rule.session ?? 0)
}

/** All priced options at a site for the given plans. */
export function siteOptions(site: Site, plans: Plan[], s: Settings): Option[] {
  const out: Option[] = []
  for (const conn of site.conns) {
    if (!carCanUse(s.car, conn)) continue
    if (s.dcOnly && conn.k !== 'DC') continue
    const t = chargeTime(s.car, conn, s.socFrom, s.socTo)
    for (const plan of plans) {
      const rule = ruleFor(plan, site, conn)
      if (!rule) continue
      out.push({
        site,
        conn,
        plan,
        rule,
        powerKw: t.avgKw,
        powerAssumed: !conn.kw,
        chargeMin: t.minutes,
        energyKwh: t.energyKwh,
        cost: sessionCost(rule, t.energyKwh, t.minutes),
        hasIdleFee: !!rule.idle,
      })
    }
  }
  return out
}

export function userPlans(tariffs: Tariffs, s: Settings): Plan[] {
  return tariffs.plans.filter((p) => s.plans.includes(p.id) || (s.allowAdhoc && p.kind === 'adhoc'))
}

/** CZK per hour of time; how much a minute saved is worth in each mode. */
export function timeValueFor(s: Settings): number {
  switch (s.mode) {
    case 'cheapest':
      return 1 // practically only a tie-breaker
    case 'fastest':
      return 100_000
    default:
      return s.timeValue
  }
}

export function score(o: Option, driveMin: number, distKm: number, s: Settings): number {
  const driveCost = distKm * CONSUMPTION_KWH_KM * DRIVE_PRICE_KWH
  return o.cost + driveCost + ((o.chargeMin + driveMin) / 60) * timeValueFor(s)
}

export function haversineKm(a: LatLon, b: LatLon): number {
  const r = 6371
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLon = ((b.lon - a.lon) * Math.PI) / 180
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(x))
}

export function rankSites(sites: Site[], tariffs: Tariffs, s: Settings, origin: LatLon): Ranked[] {
  const plans = userPlans(tariffs, s)
  const out: Ranked[] = []
  for (const site of sites) {
    const distKm = haversineKm(origin, site) * ROAD_FACTOR
    if (distKm > s.radiusKm * ROAD_FACTOR) continue
    const driveMin = (distKm / AVG_SPEED_KMH) * 60
    let best: Option | undefined
    let bestScore = Infinity
    for (const o of siteOptions(site, plans, s)) {
      const sc = score(o, driveMin, distKm, s)
      if (sc < bestScore) [best, bestScore] = [o, sc]
    }
    if (best) out.push({ site, best, distKm, driveMin, score: bestScore })
  }
  return out.sort((a, b) => a.score - b.score)
}

export const fmtKc = (v: number) => `${Math.round(v).toLocaleString('cs-CZ')} Kč`
export const fmtMin = (m: number) =>
  m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`

export const siteTitle = (s: Site) => s.name || [s.addr, s.city].filter(Boolean).join(', ') || 'Nabíjecí stanice'
