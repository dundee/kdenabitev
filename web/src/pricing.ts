import type { Connector, LatLon, Plan, Rule, Settings, Site, Tariffs, Weekday, When } from './types'

/** Assumed power when the source doesn't state it; only to order otherwise equal options. */
const DEFAULT_KW = { AC: 11, DC: 50 }
/** Highest plausible power of an AC connector, bounding tier guesses when the power is unknown. */
const AC_MAX_KW = 43
const ROAD_FACTOR = 1.3 // straight line → rough road distance

// ---------------------------------------------------------------- time

/** A moment expressed in Czech local time, which is what tariffs are defined in. */
export interface LocalTime {
  day: Weekday
  minute: number // minutes since midnight
}

const DAYS: Weekday[] = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa']
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Prague',
  weekday: 'short',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
})
const SHORT: Record<string, Weekday> = { Sun: 'su', Mon: 'mo', Tue: 'tu', Wed: 'we', Thu: 'th', Fri: 'fr', Sat: 'sa' }

export function localTime(d: Date): LocalTime {
  const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]))
  return { day: SHORT[parts.weekday] ?? DAYS[d.getDay()], minute: Number(parts.hour) * 60 + Number(parts.minute) }
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/** Days apply to the day the moment falls on (a 22:00–06:00 window on "fr" covers Fri 22–24 and Fri 0–6). */
export function inWindow(w: When | undefined, t: LocalTime): boolean {
  if (!w) return true
  if (w.days?.length && !w.days.includes(t.day)) return false
  if (!w.hours) return true
  const [a, b] = w.hours.split('-').map(toMin)
  return a <= b ? t.minute >= a && t.minute < b : t.minute >= a || t.minute < b
}

export const fmtHM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

// ---------------------------------------------------------------- matching

const kwOf = (c: Connector) => c.kw || DEFAULT_KW[c.k]

const placeRe = new Map<string, RegExp>()
function placeMatches(place: string | undefined, site: Site): boolean {
  if (!place) return true
  let re = placeRe.get(place)
  if (!re) placeRe.set(place, (re = new RegExp(place, 'i')))
  return re.test([site.name, site.addr, site.city].filter(Boolean).join(' '))
}

function firstRule(plan: Plan, site: Site, conn: Connector, t: LocalTime, kw: number): Rule | undefined {
  const op = site.op!
  return plan.rules.find(
    (r) =>
      (r.operators.includes(op) || (r.operators.includes('*') && !r.except?.includes(op))) &&
      (!r.kind || r.kind === conn.k) &&
      (!r.minKw || kw >= r.minKw) &&
      (!r.maxKw || kw <= r.maxKw) &&
      inWindow(r.when, t) &&
      placeMatches(r.place, site) &&
      (!r.sites || r.sites.includes(site.id)),
  )
}

/**
 * The rule that prices a connector. When the connector's power is unknown and the plan's kW tiers
 * would give different prices, the most expensive candidate is returned, marked `kwGuess`.
 */
export function ruleFor(plan: Plan, site: Site, conn: Connector, t: LocalTime): Rule | undefined {
  if (!site.op) return undefined
  if (conn.kw) return firstRule(plan, site, conn, t, conn.kw)
  const cap = conn.k === 'AC' ? AC_MAX_KW : Infinity
  const probes = new Set([cap === Infinity ? 1000 : cap, 1])
  for (const r of plan.rules) for (const kw of [r.minKw, r.maxKw]) if (kw && kw <= cap) probes.add(kw)
  const found = new Set<Rule>()
  for (const kw of probes) {
    const r = firstRule(plan, site, conn, t, kw)
    if (r) found.add(r)
  }
  if (found.size <= 1) return found.values().next().value
  const worst = [...found].sort((a, b) => b.kwh - a.kwh)[0]
  return { ...worst, kwGuess: true }
}

/** Unknown power doesn't satisfy an active power filter: we can't tell whether it fits. */
export function connAllowed(conn: Connector, s: Settings): boolean {
  if (!s.connectors.includes(conn.t)) return false
  if (!s.minKw && s.maxKw === null) return true
  return conn.kw > 0 && conn.kw >= s.minKw && (s.maxKw === null || conn.kw <= s.maxKw)
}

export function userPlans(tariffs: Tariffs, s: Settings): Plan[] {
  return tariffs.plans.filter((p) => s.plans.includes(p.id) || (s.allowAdhoc && p.kind === 'adhoc'))
}

export const ownsPlan = (p: Plan, s: Settings) => s.plans.includes(p.id) || (s.allowAdhoc && p.kind === 'adhoc')

export interface Option {
  conn: Connector
  plan: Plan
  rule: Rule
}

/** Priced options at a site, cheapest first, faster connector first on ties. */
export function siteOptions(site: Site, plans: Plan[], s: Settings, t: LocalTime, filter = true): Option[] {
  const out: Option[] = []
  for (const conn of site.conns) {
    if (filter && !connAllowed(conn, s)) continue
    for (const plan of plans) {
      const rule = ruleFor(plan, site, conn, t)
      if (rule) out.push({ conn, plan, rule })
    }
  }
  return out.sort((a, b) => a.rule.kwh - b.rule.kwh || kwOf(b.conn) - kwOf(a.conn))
}

// ---------------------------------------------------------------- ranking

export interface Ranked {
  site: Site
  best: Option
  distKm: number
}

export function rankSites(sites: Site[], tariffs: Tariffs, s: Settings, origin: LatLon, t: LocalTime): Ranked[] {
  const plans = userPlans(tariffs, s)
  const out: Ranked[] = []
  for (const site of sites) {
    const distKm = haversineKm(origin, site) * ROAD_FACTOR
    if (distKm > s.radiusKm * ROAD_FACTOR) continue
    const best = siteOptions(site, plans, s, t)[0]
    if (!best || (s.maxPrice !== null && best.rule.kwh > s.maxPrice)) continue
    out.push({ site, best, distKm })
  }
  return out.sort((a, b) => a.best.rule.kwh - b.best.rule.kwh || a.distKm - b.distKm)
}

// ---------------------------------------------------------------- daily schedule

export interface Segment {
  from: number // minute of day
  to: number
  kwh?: number // undefined = no price in that window
}

/** Price over one day for a plan at a connector, collapsed into segments (15 min resolution). */
export function daySchedule(plan: Plan, site: Site, conn: Connector, day: LocalTime['day']): Segment[] {
  const segs: Segment[] = []
  for (let m = 0; m < 1440; m += 15) {
    const kwh = ruleFor(plan, site, conn, { day, minute: m })?.kwh
    const last = segs[segs.length - 1]
    if (last && last.kwh === kwh) last.to = m + 15
    else segs.push({ from: m, to: m + 15, kwh })
  }
  return segs
}

// ---------------------------------------------------------------- utils

export function haversineKm(a: LatLon, b: LatLon): number {
  const r = 6371
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLon = ((b.lon - a.lon) * Math.PI) / 180
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(x))
}

export const fmtKwh = (v: number) => v.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 2 })

export const siteTitle = (s: Site) => s.name || [s.addr, s.city].filter(Boolean).join(', ') || 'Nabíjecí stanice'

/** Extra fees that are not part of the per-kWh price. */
export function extras(r: Rule): string[] {
  const out: string[] = []
  const n = (v: number) => v.toLocaleString('cs-CZ')
  if (r.session) out.push(`+${n(r.session)} Kč/nabití`)
  if (r.minute) out.push(`+${n(r.minute)} Kč/min`)
  if (r.idle) out.push(`stání ${n(r.idle)} Kč/min${r.idleAfter ? ` po ${r.idleAfter} min` : ''}`)
  return out
}

/** Human label for a charging power range filter. */
export function powerLabel(minKw: number, maxKw: number | null): string {
  if (!minKw && maxKw === null) return 'Vše'
  if (maxKw === null) return `od ${minKw} kW`
  if (!minKw) return `do ${maxKw} kW`
  return `${minKw}–${maxKw} kW`
}
