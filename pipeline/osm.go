package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

var overpassEndpoints = []string{
	"https://overpass-api.de/api/interpreter",
	"https://overpass.kumi.systems/api/interpreter",
	"https://maps.mail.ru/osm/tools/overpass/api/interpreter",
}

const overpassQuery = `[out:json][timeout:180];
area["ISO3166-1"="CZ"][admin_level=2]->.cz;
nwr["amenity"="charging_station"](area.cz);
out center tags;`

type osmElement struct {
	Type   string                      `json:"type"`
	ID     int64                       `json:"id"`
	Lat    float64                     `json:"lat"`
	Lon    float64                     `json:"lon"`
	Center *struct{ Lat, Lon float64 } `json:"center"`
	Tags   map[string]string           `json:"tags"`
}

func fetchOSM(cacheDir string) (string, error) {
	path := filepath.Join(cacheDir, "osm.json")
	form := url.Values{"data": {overpassQuery}}.Encode()
	var lastErr error
	for _, ep := range overpassEndpoints {
		data, err := httpPost(ep, form)
		if err == nil {
			var probe struct{ Elements []json.RawMessage }
			if err = json.Unmarshal(data, &probe); err == nil && len(probe.Elements) < 500 {
				// Some mirrors have broken area indexes and return an empty result.
				err = fmt.Errorf("suspiciously few elements (%d)", len(probe.Elements))
			}
			if err == nil {
				logf("OSM: %d elements from %s", len(probe.Elements), ep)
				return path, os.WriteFile(path, data, 0o644)
			}
		}
		logf("OSM: %s failed: %v", ep, err)
		lastErr = err
	}
	return "", lastErr
}

var socketKeys = map[string]string{
	"type2_combo":            "ccs",
	"chademo":                "chademo",
	"type2":                  "type2",
	"type2_cable":            "type2",
	"tesla_supercharger_ccs": "ccs",
	"schuko":                 "schuko",
}

// One value of socket:*:output, optionally prefixed with a socket count ("2 x 22 kW").
var kwRe = regexp.MustCompile(`(?i)^(?:\d+\s*[x×]\s*)?([\d.,]+)\s*(kw|w|a|v)?$`)

func parseOSM(path string) ([]*Site, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var doc struct{ Elements []osmElement }
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, err
	}
	var sites []*Site
	for _, e := range doc.Elements {
		t := e.Tags
		if t["motorcar"] == "no" || t["access"] == "private" || t["access"] == "no" {
			continue
		}
		lat, lon := e.Lat, e.Lon
		if e.Center != nil {
			lat, lon = e.Center.Lat, e.Center.Lon
		}
		s := &Site{
			ID:          fmt.Sprintf("osm-%s%d", e.Type[:1], e.ID),
			Lat:         lat,
			Lon:         lon,
			Name:        t["name"],
			OpName:      first(t["operator"], t["brand"], t["network"]),
			rawOperator: strings.Join([]string{t["operator"], t["brand"], t["network"], t["operator:short"]}, "|"),
			Hours:       t["opening_hours"],
			Address:     strings.TrimSpace(t["addr:street"] + " " + t["addr:housenumber"]),
			City:        t["addr:city"],
			Sources:     []string{"osm"},
			OSMID:       fmt.Sprintf("%s/%d", e.Type, e.ID),
		}
		for key, typ := range socketKeys {
			v, ok := t["socket:"+key]
			if !ok || v == "no" {
				continue
			}
			n, err := strconv.Atoi(v)
			if err != nil || n <= 0 {
				n = 1
			}
			c := Connector{Type: typ, Kind: "AC", Count: n, KW: parseKW(t["socket:"+key+":output"])}
			if typ == "ccs" || typ == "chademo" || typ == "tesla" {
				c.Kind = "DC"
			}
			if key == "type2_cable" {
				c.Cable = true
			}
			s.Conns = append(s.Conns, c)
		}
		// Bicycle/e-scooter only chargers typically have only schuko or bike-specific sockets.
		if !hasCarConnector(s.Conns) {
			continue
		}
		s.Points, _ = strconv.Atoi(t["capacity"])
		if s.Points == 0 {
			s.Points = 1
		}
		sites = append(sites, s)
	}
	logf("OSM: %d car charging sites", len(sites))
	return sites, nil
}

func hasCarConnector(cs []Connector) bool {
	for _, c := range cs {
		if c.Type != "schuko" && c.Type != "other" {
			return true
		}
	}
	return false
}

// parseKW reads an OSM socket:*:output value. Lists ("75 kW;150 kW") yield their maximum; a bare
// number is taken as kW, amps are converted assuming three-phase 400 V, and anything else (volts,
// "yes") is unknown (0).
func parseKW(s string) float64 {
	best := 0.0
	for _, part := range strings.Split(s, ";") {
		m := kwRe.FindStringSubmatch(strings.TrimSpace(part))
		if m == nil {
			continue
		}
		v, err := strconv.ParseFloat(strings.ReplaceAll(m[1], ",", "."), 64)
		if err != nil {
			continue
		}
		switch strings.ToLower(m[2]) {
		case "w":
			v /= 1000
		case "a":
			v = math.Round(v * 400 * math.Sqrt(3) / 1000)
		case "v":
			v = 0
		}
		best = math.Max(best, v)
	}
	return best
}

func first(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}
