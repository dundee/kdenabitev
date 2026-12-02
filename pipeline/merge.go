package main

import (
	"cmp"
	"math"
	"slices"
	"sort"
)

const (
	groupRadiusM = 40 // MPO chargers of one operator closer than this form one site
	matchRadiusM = 60 // OSM site closer than this to an MPO site is considered the same place
)

// grid is a tiny spatial hash for neighbour lookups (~110 m cells).
type grid map[[2]int][]*Site

func cellOf(lat, lon float64) [2]int { return [2]int{int(lat * 1000), int(lon * 1000 * 0.65)} }

func (g grid) add(s *Site) { k := cellOf(s.Lat, s.Lon); g[k] = append(g[k], s) }

func (g grid) near(lat, lon, radius float64, ok func(*Site) bool) *Site {
	k := cellOf(lat, lon)
	var best *Site
	bestD := radius
	for dy := -1; dy <= 1; dy++ {
		for dx := -1; dx <= 1; dx++ {
			for _, s := range g[[2]int{k[0] + dy, k[1] + dx}] {
				if d := distM(lat, lon, s.Lat, s.Lon); d <= bestD && ok(s) {
					best, bestD = s, d
				}
			}
		}
	}
	return best
}

// groupMPO merges chargers of the same operator at the same place into sites.
func groupMPO(chargers []*Site) []*Site {
	g := grid{}
	var sites []*Site
	for _, c := range chargers {
		if s := g.near(c.Lat, c.Lon, groupRadiusM, func(s *Site) bool { return s.rawOperator == c.rawOperator }); s != nil {
			s.Points += c.Points
			s.Conns = append(s.Conns, c.Conns...)
			continue
		}
		g.add(c)
		sites = append(sites, c)
	}
	return sites
}

// mergeOSM enriches MPO sites with OSM data and adds OSM-only sites.
func mergeOSM(mpo, osm []*Site) []*Site {
	g := grid{}
	for _, s := range mpo {
		g.add(s)
	}
	out := mpo
	added, enriched := 0, 0
	for _, o := range osm {
		m := g.near(o.Lat, o.Lon, matchRadiusM, func(s *Site) bool {
			return s.OSMID == "" && (s.Operator == "" || o.Operator == "" || s.Operator == o.Operator)
		})
		if m != nil {
			m.OSMID = o.OSMID
			m.Sources = append(m.Sources, "osm")
			if m.Name == "" {
				m.Name = o.Name
			}
			if m.Operator == "" {
				m.Operator = o.Operator
			}
			enriched++
			continue
		}
		out = append(out, o)
		added++
	}
	logf("merge: %d MPO sites enriched from OSM, %d OSM-only sites added", enriched, added)
	return out
}

// finalize aggregates identical connectors and computes derived fields.
func finalize(sites []*Site) {
	for _, s := range sites {
		type key struct {
			t, k  string
			kw    float64
			cable bool
		}
		agg := map[key]int{}
		for _, c := range s.Conns {
			agg[key{c.Type, c.Kind, c.KW, c.Cable}] += c.Count
		}
		s.Conns = s.Conns[:0]
		s.MaxKW = 0
		for k, n := range agg {
			s.Conns = append(s.Conns, Connector{Type: k.t, Kind: k.k, KW: k.kw, Count: n, Cable: k.cable})
			s.MaxKW = math.Max(s.MaxKW, k.kw)
		}
		// Complete key: agg is a map, so ties would otherwise come out in random order between runs.
		slices.SortFunc(s.Conns, func(a, b Connector) int {
			return cmp.Or(
				cmp.Compare(b.KW, a.KW),
				cmp.Compare(a.Kind, b.Kind),
				cmp.Compare(a.Type, b.Type),
				cmp.Compare(boolInt(a.Cable), boolInt(b.Cable)),
				cmp.Compare(b.Count, a.Count),
			)
		})
		s.Lat = round(s.Lat, 6)
		s.Lon = round(s.Lon, 6)
	}
	sort.Slice(sites, func(i, j int) bool { return sites[i].ID < sites[j].ID })
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func distM(lat1, lon1, lat2, lon2 float64) float64 {
	const r = 6371000
	p1, p2 := lat1*math.Pi/180, lat2*math.Pi/180
	dp, dl := p2-p1, (lon2-lon1)*math.Pi/180
	a := math.Sin(dp/2)*math.Sin(dp/2) + math.Cos(p1)*math.Cos(p2)*math.Sin(dl/2)*math.Sin(dl/2)
	return 2 * r * math.Asin(math.Sqrt(a))
}

func round(v float64, d int) float64 {
	p := math.Pow(10, float64(d))
	return math.Round(v*p) / p
}
