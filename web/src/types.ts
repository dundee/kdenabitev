export type ConnType = 'ccs' | 'chademo' | 'type2' | 'type1' | 'tesla' | 'schuko' | 'other'
export type Kind = 'AC' | 'DC'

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

export interface Rule {
  operators: string[]
  except?: string[]
  kind?: Kind
  minKw?: number
  maxKw?: number
  kwh?: number
  minute?: number
  session?: number
  idleAfter?: number
  idle?: number
}

export type PlanKind = 'adhoc' | 'app' | 'subscription'

export interface Plan {
  id: string
  name: string
  provider: string
  kind: PlanKind
  monthlyFee?: number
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

export interface Car {
  batteryKwh: number
  acKw: number
  dcKw: number
  connectors: ConnType[] // DC connectors the car supports (AC type2 assumed)
}

export type Mode = 'cheapest' | 'balanced' | 'fastest'

export interface Settings {
  carPreset: string
  car: Car
  socFrom: number
  socTo: number
  plans: string[] // plan ids the user has
  allowAdhoc: boolean
  mode: Mode
  timeValue: number // CZK per hour, for balanced mode
  dcOnly: boolean
  radiusKm: number
}

export interface LatLon {
  lat: number
  lon: number
}
