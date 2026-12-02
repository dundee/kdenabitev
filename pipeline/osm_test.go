package main

import "testing"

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
