package main

// Connector is one plug type at a site, aggregated across charge points.
type Connector struct {
	Type  string  `json:"t"`  // ccs | chademo | type2 | type1 | tesla | schuko | other
	Kind  string  `json:"k"`  // AC | DC
	KW    float64 `json:"kw"` // nominal max power per connector
	Count int     `json:"n"`
	Cable bool    `json:"cable,omitempty"` // tethered cable (AC: no own cable needed)
}

// Site is a charging location (one or more chargers of one operator at one place).
type Site struct {
	ID       string      `json:"id"`
	Lat      float64     `json:"lat"`
	Lon      float64     `json:"lon"`
	Operator string      `json:"op,omitempty"` // tariff operator id, "" if unknown
	OpName   string      `json:"opName,omitempty"`
	Name     string      `json:"name,omitempty"`
	Address  string      `json:"addr,omitempty"`
	City     string      `json:"city,omitempty"`
	Hours    string      `json:"hours,omitempty"`
	Points   int         `json:"points"` // number of charge points that can charge simultaneously
	MaxKW    float64     `json:"maxKw"`
	Conns    []Connector `json:"conns"`
	Sources  []string    `json:"src"`
	OSMID    string      `json:"osm,omitempty"`

	rawOperator string // raw operator id/name used for matching
}
