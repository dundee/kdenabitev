export type ConnType = 'ccs' | 'chademo' | 'type2' | 'schuko' | 'other'
export type Kind = 'AC' | 'DC'
export type Weekday = 'mo' | 'tu' | 'we' | 'th' | 'fr' | 'sa' | 'su'

export interface Connector {
  t: ConnType
  k: Kind
  kw: number // 0 = unknown
  n: number
  cable?: boolean
}

export interface Site {
  id: string
  lat: number
  lon: number
  op?: string
  opName?: string
  name?: string
  addr?: string
  city?: string
  hours?: string
  points: number
  maxKw: number
  conns: Connector[]
  src: string[]
  osm?: string
}

export interface StationsFile {
  meta: { generated: string; count: number; sources: string[] }
  sites: Site[]
}

export interface When {
  hours?: string // "22:00-06:00", Europe/Prague local time
  days?: Weekday[]
}

export interface Rule {
  operators: string[]
  except?: string[]
  when?: When
  place?: string // case-insensitive regexp on "name addr city"
  sites?: string[] // site ids (generated per-site prices, e.g. Tesla)
  kind?: Kind
  minKw?: number
  maxKw?: number
  kwh: number
  minute?: number
  session?: number
  idleAfter?: number
  idle?: number
  kwGuess?: boolean // set at runtime: connector power unknown, price is the highest tier that could apply
}

export type PlanKind = 'adhoc' | 'app' | 'subscription'

export interface Plan {
  id: string
  name: string
  provider: string
  kind: PlanKind
  monthlyFee?: number
  requires?: string
  note?: string
  source?: string
  checked?: string
  rules: Rule[]
}

export interface Operator {
  id: string
  name: string
  website?: string
}

export interface Tariffs {
  updated: string
  operators: Operator[]
  plans: Plan[]
}

export interface Settings {
  plans: string[] // plan ids the user has
  allowAdhoc: boolean
  connectors: ConnType[] // plug types the user can use
  minKw: number
  maxKw: number | null // null = no upper limit
  radiusKm: number
  maxPrice: number | null // CZK/kWh; null = no limit
}

export interface LatLon {
  lat: number
  lon: number
}
