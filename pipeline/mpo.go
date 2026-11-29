package main

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/xuri/excelize/v2"
)

const mpoPage = "https://mpo.gov.cz/cz/energetika/statistika/statistika-a-evidence-cerpacich-a-dobijecich-stanic/seznam-verejne-pristupnych-dobijecich-stanic--280706/"

var mpoXlsxRe = regexp.MustCompile(`href="(/assets/[^"]+\.xlsx)"`)

// fetchMPO finds the newest xlsx link on the MPO page and downloads it into cacheDir.
func fetchMPO(cacheDir string) (string, error) {
	body, err := httpGet(mpoPage)
	if err != nil {
		return "", fmt.Errorf("mpo page: %w", err)
	}
	m := mpoXlsxRe.FindSubmatch(body)
	if m == nil {
		return "", fmt.Errorf("mpo page: xlsx link not found (page layout changed?)")
	}
	url := "https://mpo.gov.cz" + string(m[1])
	data, err := httpGet(url)
	if err != nil {
		return "", fmt.Errorf("mpo xlsx: %w", err)
	}
	path := filepath.Join(cacheDir, "mpo.xlsx")
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return "", err
	}
	logf("MPO: downloaded %s (%d kB)", filepath.Base(url), len(data)/1024)
	return path, nil
}

// parseMPO reads the MPO registry. Each row is one charging station (charger) with up to 3 connectors.
func parseMPO(path string) ([]*Site, error) {
	f, err := excelize.OpenFile(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	rows, err := f.GetRows(f.GetSheetName(0))
	if err != nil {
		return nil, err
	}

	// Locate header row ("ulice") and its column; the rest is at fixed offsets from it.
	hdr, base := -1, -1
	for i, r := range rows {
		for j, c := range r {
			if strings.TrimSpace(c) == "ulice" {
				hdr, base = i, j
				break
			}
		}
		if hdr >= 0 {
			break
		}
	}
	if hdr < 0 {
		return nil, fmt.Errorf("mpo: header row not found")
	}
	if h := cell(rows[hdr], base+5); !strings.HasPrefix(h, "LAT") {
		return nil, fmt.Errorf("mpo: unexpected header layout (col %d = %q)", base+5, h)
	}

	var sites []*Site
	for i := hdr + 1; i < len(rows); i++ {
		r := rows[i]
		col := func(k int) string { return strings.TrimSpace(cell(r, base+k)) }
		// A new numbered section (e.g. trucks/buses) ends the passenger-car part.
		if s := col(0); s != "" && col(5) == "" && regexp.MustCompile(`^\d+\.\s`).MatchString(s) {
			break
		}
		lat, err1 := parseNum(col(5))
		lon, err2 := parseNum(col(6))
		if err1 != nil || err2 != nil || lat < 48 || lat > 51.2 || lon < 12 || lon > 19 {
			continue
		}
		s := &Site{
			ID:          fmt.Sprintf("mpo-%d", i+1),
			Lat:         lat,
			Lon:         lon,
			Address:     col(0),
			City:        col(3),
			Hours:       col(4),
			OpName:      col(8),
			rawOperator: col(7),
			Sources:     []string{"mpo"},
		}
		s.Points, _ = strconv.Atoi(col(10))
		for k := 0; k < 3; k++ {
			o := 11 + k*5
			kind := strings.ToUpper(col(o))
			if kind == "" {
				continue
			}
			kw, _ := parseNum(col(o + 1))
			c := Connector{
				Type:  normConnector(col(o + 2)),
				Kind:  "AC",
				KW:    kw,
				Count: 1,
				Cable: strings.Contains(strings.ToLower(col(o+3)), "kabel"),
			}
			if kind == "DC" || kind == "UFC" {
				c.Kind = "DC"
			}
			s.Conns = append(s.Conns, c)
		}
		if len(s.Conns) == 0 {
			continue
		}
		if s.Points == 0 {
			s.Points = 1
		}
		sites = append(sites, s)
	}
	logf("MPO: parsed %d chargers", len(sites))
	return sites, nil
}

func normConnector(s string) string {
	s = strings.ToLower(strings.ReplaceAll(s, " ", ""))
	switch {
	case strings.Contains(s, "ccs") || strings.Contains(s, "combo"):
		return "ccs"
	case strings.Contains(s, "chademo"):
		return "chademo"
	case strings.Contains(s, "tesla") || strings.Contains(s, "nacs"):
		return "tesla"
	case strings.Contains(s, "typ2") || strings.Contains(s, "type2") || strings.Contains(s, "mennekes"):
		return "type2"
	case strings.Contains(s, "typ1") || strings.Contains(s, "type1"):
		return "type1"
	case strings.Contains(s, "schuko") || strings.Contains(s, "230"):
		return "schuko"
	}
	return "other"
}

func cell(r []string, i int) string {
	if i < len(r) {
		return r[i]
	}
	return ""
}

func parseNum(s string) (float64, error) {
	s = strings.TrimSpace(strings.ReplaceAll(s, ",", "."))
	s = strings.TrimSuffix(strings.TrimSuffix(s, "kW"), " ")
	return strconv.ParseFloat(s, 64)
}

func httpGet(url string) ([]byte, error) {
	req, _ := http.NewRequest("GET", url, nil)
	req.Header.Set("User-Agent", "kdenabit-pipeline/0.1")
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("GET %s: HTTP %d", url, resp.StatusCode)
	}
	return io.ReadAll(resp.Body)
}
