package main

// Tesla Supercharger prices per location.
//
// tesla.com blocks automated requests, so responses of
// https://www.tesla.com/api/findus/get-charger-details?locationSlug=<slug>&programType=supercharger&locale=cs-CZ
// are saved manually (browser) into a directory and imported with `go run . -tesla-import <dir>`.
// The import writes a compact snapshot to data/tesla.json, which the regular pipeline run turns into
// per-site rules for the plans marked with `teslaPricebook` in tariffs.yaml.

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

const teslaMatchRadiusM = 300

// TeslaSnapshot is data/tesla.json.
type TeslaSnapshot struct {
	Fetched   string          `json:"fetched"` // date the responses were saved
	Locations []TeslaLocation `json:"locations"`
}

type TeslaLocation struct {
	Slug       string                 `json:"slug"`
	Name       string                 `json:"name"`
	Lat        float64                `json:"lat"`
	Lon        float64                `json:"lon"`
	Pricebooks map[string]TeslaPrices `json:"pricebooks"` // by vehicle type: TSLA (Tesla + members), NTSLA, MSP (roaming)
}

type TeslaPrices struct {
	Base       float64       `json:"base"`                 // CZK/kWh outside the windows
	Windows    []TeslaWindow `json:"windows,omitempty"`    // time-of-use prices
	Congestion float64       `json:"congestion,omitempty"` // CZK/min
}

type TeslaWindow struct {
	Hours string   `json:"hours"` // "HH:MM-HH:MM", may end at 00:00
	Days  []string `json:"days,omitempty"`
	KWh   float64  `json:"kwh"`
}

// raw API response (only the fields we need)
type teslaResponse struct {
	Data struct {
		Data struct {
			Name     string `json:"name"`
			Centroid struct {
				Latitude  float64 `json:"latitude"`
				Longitude float64 `json:"longitude"`
			} `json:"centroid"`
			Pricebooks []struct {
				FeeType          string   `json:"feeType"`
				RateBase         float64  `json:"rateBase"`
				CurrencyCode     string   `json:"currencyCode"`
				UOM              string   `json:"uom"`
				StartTime        string   `json:"startTime"`
				EndTime          string   `json:"endTime"`
				Days             string   `json:"days"`
				IsTou            bool     `json:"isTou"`
				VehicleMakeType  string   `json:"vehicleMakeType"`
				MinSiteOccupancy *float64 `json:"minSiteOccupancy"`
			} `json:"effectivePricebooks"`
		} `json:"data"`
	} `json:"data"`
}

var teslaDays = []string{"su", "mo", "tu", "we", "th", "fr", "sa"} // Tesla uses 0 = Sunday

// importTesla converts saved API responses (<slug>.json) into data/tesla.json.
func importTesla(dir, out string) error {
	files, err := filepath.Glob(filepath.Join(dir, "*.json"))
	if err != nil || len(files) == 0 {
		return fmt.Errorf("tesla import: no *.json in %s", dir)
	}
	snap := TeslaSnapshot{Fetched: time.Now().Format("2006-01-02")}
	for _, f := range files {
		data, err := os.ReadFile(f)
		if err != nil {
			return err
		}
		var r teslaResponse
		if err := json.Unmarshal(data, &r); err != nil {
			return fmt.Errorf("tesla import %s: %w (saved an error page instead of JSON?)", f, err)
		}
		d := r.Data.Data
		loc := TeslaLocation{
			Slug:       strings.TrimSuffix(filepath.Base(f), ".json"),
			Name:       strings.TrimSuffix(d.Name, ", Czech Republic"),
			Lat:        d.Centroid.Latitude,
			Lon:        d.Centroid.Longitude,
			Pricebooks: map[string]TeslaPrices{},
		}
		for _, p := range d.Pricebooks {
			if p.CurrencyCode != "CZK" {
				return fmt.Errorf("tesla import %s: unexpected currency %q", f, p.CurrencyCode)
			}
			if p.MinSiteOccupancy != nil {
				return fmt.Errorf("tesla import %s: occupancy-dependent pricing is not supported yet", f)
			}
			pr := loc.Pricebooks[p.VehicleMakeType]
			switch {
			case p.FeeType == "CONGESTION" && p.UOM == "min":
				pr.Congestion = p.RateBase
			case p.FeeType == "CHARGING" && p.UOM == "kwh" && !p.IsTou:
				pr.Base = p.RateBase
			case p.FeeType == "CHARGING" && p.UOM == "kwh":
				w := TeslaWindow{Hours: p.StartTime + "-" + p.EndTime, KWh: p.RateBase}
				if days := strings.Split(p.Days, ","); len(days) < 7 {
					for _, d := range days {
						i, err := strconv.Atoi(strings.TrimSpace(d))
						if err != nil || i < 0 || i > 6 {
							return fmt.Errorf("tesla import %s: bad days %q", f, p.Days)
						}
						w.Days = append(w.Days, teslaDays[i])
					}
				}
				pr.Windows = append(pr.Windows, w)
			default:
				return fmt.Errorf("tesla import %s: unknown pricebook %s/%s", f, p.FeeType, p.UOM)
			}
			loc.Pricebooks[p.VehicleMakeType] = pr
		}
		for k, pr := range loc.Pricebooks {
			sort.Slice(pr.Windows, func(i, j int) bool { return pr.Windows[i].Hours < pr.Windows[j].Hours })
			loc.Pricebooks[k] = pr
		}
		snap.Locations = append(snap.Locations, loc)
		logf("tesla: %s (%s): %d pricebooks", loc.Name, loc.Slug, len(loc.Pricebooks))
	}
	sort.Slice(snap.Locations, func(i, j int) bool { return snap.Locations[i].Name < snap.Locations[j].Name })
	data, err := json.MarshalIndent(snap, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(out, append(data, '\n'), 0o644)
}

func loadTesla(path string) (*TeslaSnapshot, error) {
	data, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var s TeslaSnapshot
	return &s, json.Unmarshal(data, &s)
}

// applyTesla prepends per-site rules to every plan with a teslaPricebook, matching Tesla locations
// to sites by position. The plan's own rules stay as the fallback for unmatched sites.
func applyTesla(t *Tariffs, snap *TeslaSnapshot, sites []*Site) {
	if snap == nil {
		return
	}
	siteOf := map[string]string{} // slug -> site id
	for _, loc := range snap.Locations {
		var best *Site
		bestD := float64(teslaMatchRadiusM)
		for _, s := range sites {
			if s.Operator != "tesla" {
				continue
			}
			if d := distM(loc.Lat, loc.Lon, s.Lat, s.Lon); d < bestD {
				best, bestD = s, d
			}
		}
		if best == nil {
			logf("WARNING: tesla: %s (%s) has no matching site within %d m", loc.Name, loc.Slug, teslaMatchRadiusM)
			continue
		}
		siteOf[loc.Slug] = best.ID
	}
	for _, s := range sites {
		if s.Operator == "tesla" && s.MaxKW >= 50 && !contains(values(siteOf), s.ID) {
			logf("tesla: %s (%s) has no prices in data/tesla.json, using the plan's fallback", s.ID, first(s.Name, s.Address))
		}
	}
	for i := range t.Plans {
		p := &t.Plans[i]
		if p.TeslaPricebook == "" {
			continue
		}
		var rules []Rule
		for _, loc := range snap.Locations {
			id, ok := siteOf[loc.Slug]
			pr, okp := loc.Pricebooks[p.TeslaPricebook]
			if !ok || !okp {
				continue
			}
			for _, w := range pr.Windows {
				r := Rule{Operators: []string{"tesla"}, Sites: []string{id}, KWh: ptr(w.KWh), Idle: pr.Congestion,
					When: &When{Hours: w.Hours, Days: w.Days}}
				rules = append(rules, r)
			}
			rules = append(rules, Rule{Operators: []string{"tesla"}, Sites: []string{id}, KWh: ptr(pr.Base), Idle: pr.Congestion})
		}
		p.Rules = append(rules, p.Rules...)
		p.Checked = snap.Fetched
	}
	logf("tesla: prices for %d of %d locations applied", len(siteOf), len(snap.Locations))
}

func values(m map[string]string) []string {
	out := make([]string, 0, len(m))
	for _, v := range m {
		out = append(out, v)
	}
	return out
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func ptr[T any](v T) *T { return &v }
