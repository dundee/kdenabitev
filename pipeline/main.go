// Command pipeline builds the station and tariff data for the web app.
//
//	go run . [-offline] [-stats]
//
// Sources: MPO registry of public charging stations (primary) + OpenStreetMap (supplement).
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

var httpClient = &http.Client{Timeout: 4 * time.Minute}

func logf(format string, a ...any) { fmt.Fprintf(os.Stderr, format+"\n", a...) }

func main() {
	root := flag.String("root", "..", "repository root")
	offline := flag.Bool("offline", false, "use cached downloads in .cache instead of fetching")
	stats := flag.Bool("stats", false, "print operators without a tariff mapping")
	teslaImport := flag.String("tesla-import", "", "import saved Tesla findus API responses (<slug>.json) from this directory into data/tesla.json and exit")
	flag.Parse()

	if *teslaImport != "" {
		must(importTesla(*teslaImport, filepath.Join(*root, "data", "tesla.json")))
		logf("tesla: wrote data/tesla.json")
		return
	}

	cacheDir := filepath.Join(*root, ".cache")
	outDir := filepath.Join(*root, "web", "public", "data")
	must(os.MkdirAll(cacheDir, 0o755))
	must(os.MkdirAll(outDir, 0o755))

	tariffs, err := loadTariffs(filepath.Join(*root, "data", "tariffs.yaml"))
	must(err)

	mpoPath, osmPath := filepath.Join(cacheDir, "mpo.xlsx"), filepath.Join(cacheDir, "osm.json")
	if !*offline {
		mpoPath, err = fetchMPO(cacheDir)
		must(err)
		if p, err := fetchOSM(cacheDir); err != nil {
			logf("WARNING: OSM fetch failed, using cached copy if present: %v", err)
		} else {
			osmPath = p
		}
	}

	chargers, err := parseMPO(mpoPath)
	must(err)
	osmSites, err := parseOSM(osmPath)
	if err != nil {
		logf("WARNING: OSM skipped: %v", err)
	}

	for _, s := range chargers {
		s.Operator = tariffs.resolveOperator(s.rawOperator, s.OpName)
	}
	for _, s := range osmSites {
		s.Operator = tariffs.resolveOperator(s.rawOperator, s.OpName)
	}

	sites := mergeOSM(groupMPO(chargers), osmSites)
	finalize(sites)

	teslaSnap, err := loadTesla(filepath.Join(*root, "data", "tesla.json"))
	must(err)
	applyTesla(tariffs, teslaSnap, sites)

	if *stats {
		printUnmapped(sites)
	}

	meta := map[string]any{
		"generated": time.Now().UTC().Format(time.RFC3339),
		"count":     len(sites),
		"sources": []string{
			"MPO – Seznam veřejně přístupných dobíjecích stanic",
			"© OpenStreetMap contributors (ODbL)",
		},
	}
	must(writeJSON(filepath.Join(outDir, "stations.json"), map[string]any{"meta": meta, "sites": sites}))
	must(writeJSON(filepath.Join(outDir, "tariffs.json"), tariffs))
	logf("done: %d sites, %d operators, %d plans → %s", len(sites), len(tariffs.Operators), len(tariffs.Plans), outDir)
}

func printUnmapped(sites []*Site) {
	cnt := map[string]int{}
	for _, s := range sites {
		if s.Operator == "" {
			cnt[strings.TrimSpace(s.OpName+" ["+s.rawOperator+"]")]++
		}
	}
	type kv struct {
		k string
		v int
	}
	var list []kv
	for k, v := range cnt {
		list = append(list, kv{k, v})
	}
	sort.Slice(list, func(i, j int) bool { return list[i].v > list[j].v })
	fmt.Println("Unmapped operators (sites):")
	for i, e := range list {
		if i >= 60 {
			break
		}
		fmt.Printf("%5d  %s\n", e.v, e.k)
	}
}

func writeJSON(path string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o644)
}

func httpPost(url, form string) ([]byte, error) {
	req, _ := http.NewRequest("POST", url, strings.NewReader(form))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("User-Agent", "kdenabit-pipeline/0.1")
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return io.ReadAll(resp.Body)
}

func must(err error) {
	if err != nil {
		logf("error: %v", err)
		os.Exit(1)
	}
}
