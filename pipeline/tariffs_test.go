package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRepoTariffsAreValid(t *testing.T) {
	if _, err := loadTariffs("../data/tariffs.yaml"); err != nil {
		t.Fatal(err)
	}
}

func TestTariffValidation(t *testing.T) {
	const head = "updated: 2026-12-01\noperators:\n  - {id: op, name: Op, match: [op]}\nplans:\n  - id: p\n    name: P\n    provider: X\n    kind: adhoc\n    rules:\n"
	cases := []struct {
		rule, wantErr string
	}{
		{"      - {operators: [op], kwh: 9}", ""},
		{"      - {operators: [op], kwh: 0}", ""},
		{"      - {operators: [op], kwh: 9, when: {hours: '22:00-24:00'}}", ""},
		{"      - {operators: [op]}", "missing kwh"},
		{"      - {operators: [op], kwh: -1}", "kwh must be"},
		{"      - {operators: [op], kwh: .nan}", "kwh must be"},
		{"      - {operators: [op], kwh: 9, idle: -2}", "idle must be"},
		{"      - {operators: [op], kwh: 9, minKw: 100, maxKw: 50}", "minKw 100 > maxKw 50"},
		{"      - {operators: [op], kwh: 9, when: {hours: '24:30-06:00'}}", "bad hours"},
		{"      - {operators: [op], kwh: 9, when: {hours: '06:00-06:00'}}", "empty hours"},
		{"      - {operators: [], kwh: 9}", "no operators"},
		{"      - {operators: [nope], kwh: 9}", "unknown operator"},
	}
	dir := t.TempDir()
	for _, c := range cases {
		path := filepath.Join(dir, "t.yaml")
		if err := os.WriteFile(path, []byte(head+c.rule+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		_, err := loadTariffs(path)
		switch {
		case c.wantErr == "" && err != nil:
			t.Errorf("%s: unexpected error %v", c.rule, err)
		case c.wantErr != "" && (err == nil || !strings.Contains(err.Error(), c.wantErr)):
			t.Errorf("%s: want error containing %q, got %v", c.rule, c.wantErr, err)
		}
	}
}
