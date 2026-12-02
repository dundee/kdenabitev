package main

import (
	"fmt"
	"strings"
	"testing"
)

func TestParseKW(t *testing.T) {
	cases := map[string]float64{
		"":                    0,
		"yes":                 0,
		"22 kW":               22,
		"50kW":                50,
		"62.5 kW":             62.5,
		"62,5 kW":             62.5,
		"3.6 KW":              3.6,
		"22":                  22,
		"3700 W":              3.7,
		"2 x 22 kW":           22,
		"2x22kW":              22,
		"230 V":               0,
		"32 A":                22,
		"16A":                 11,
		"75 kW;150 kW":        150,
		"300 kW;150 kW;75 kW": 300,
		"230 V;22 kW":         22,
	}
	for in, want := range cases {
		if got := parseKW(in); got != want {
			t.Errorf("parseKW(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestCheckOverpass(t *testing.T) {
	elems := func(n int) string {
		var b strings.Builder
		for i := 1; i <= n; i++ {
			if i > 1 {
				b.WriteString(",")
			}
			fmt.Fprintf(&b, `{"type":"node","id":%d,"lat":50,"lon":14}`, i)
		}
		return b.String()
	}
	resp := func(n int, extra string) []byte {
		return []byte(`{"version":0.6` + extra + `,"elements":[` + elems(n) + `]}`)
	}
	cases := []struct {
		name    string
		data    []byte
		prev    int
		wantErr string
	}{
		{"ok", resp(600, ""), -1, ""},
		{"ok vs previous", resp(600, ""), 700, ""},
		{"timeout remark", resp(600, `,"remark":"runtime error: Query timed out in \"query\" at line 3 after 181 seconds."`), -1, "incomplete"},
		{"too few", resp(10, ""), -1, "few elements"},
		{"shrunk", resp(600, ""), 1000, "last good"},
		{"malformed", []byte(`{"elements":[` + elems(600) + `,{"type":"node","id":0}]}`), -1, "malformed"},
		{"not json", []byte(`<html>`), -1, "invalid"},
	}
	for _, c := range cases {
		_, err := checkOverpass(c.data, c.prev)
		switch {
		case c.wantErr == "" && err != nil:
			t.Errorf("%s: unexpected error %v", c.name, err)
		case c.wantErr != "" && (err == nil || !strings.Contains(err.Error(), c.wantErr)):
			t.Errorf("%s: want error containing %q, got %v", c.name, c.wantErr, err)
		}
	}
}
