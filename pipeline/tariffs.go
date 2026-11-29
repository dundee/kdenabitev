package main

import (
	"fmt"
	"os"
	"regexp"
	"strings"

	"gopkg.in/yaml.v3"
)

// Tariffs is the hand-maintained price model (data/tariffs.yaml).
type Tariffs struct {
	Updated   string     `yaml:"updated" json:"updated"`
	Operators []Operator `yaml:"operators" json:"operators"`
	Plans     []Plan     `yaml:"plans" json:"plans"`
}

// Operator is a charge point operator (CPO) that owns stations.
type Operator struct {
	ID      string   `yaml:"id" json:"id"`
	Name    string   `yaml:"name" json:"name"`
	Website string   `yaml:"website,omitempty" json:"website,omitempty"`
	Match   []string `yaml:"match" json:"-"` // regexps (case-insensitive) matched against MPO CPO id / operator names

	re []*regexp.Regexp
}

// Plan is a way to pay: ad-hoc card payment, an app/RFID registration, or a subscription.
type Plan struct {
	ID         string  `yaml:"id" json:"id"`
	Name       string  `yaml:"name" json:"name"`
	Provider   string  `yaml:"provider" json:"provider"` // eMSP / brand the user registers with
	Kind       string  `yaml:"kind" json:"kind"`         // adhoc | app | subscription
	MonthlyFee float64 `yaml:"monthlyFee,omitempty" json:"monthlyFee,omitempty"`
	Requires   string  `yaml:"requires,omitempty" json:"requires,omitempty"` // condition to get this plan, e.g. "odběr elektřiny od PRE"
	Note       string  `yaml:"note,omitempty" json:"note,omitempty"`
	Source     string  `yaml:"source,omitempty" json:"source,omitempty"`
	Checked    string  `yaml:"checked,omitempty" json:"checked,omitempty"` // date prices were verified; empty = unverified
	Rules      []Rule  `yaml:"rules" json:"rules"`
}

// Rule is one price line. The first rule matching (operator, AC/DC, power, time) wins,
// so time-limited rules must precede the general one.
type Rule struct {
	When      *When    `yaml:"when,omitempty" json:"when,omitempty"`
	Place     string   `yaml:"place,omitempty" json:"place,omitempty"` // regexp (case-insensitive) on "name addr city" for site-specific prices
	Operators []string `yaml:"operators" json:"operators"`             // operator ids, "*" = any
	Except    []string `yaml:"except,omitempty" json:"except,omitempty"`
	Kind      string   `yaml:"kind,omitempty" json:"kind,omitempty"` // AC | DC | "" (both)
	MinKW     float64  `yaml:"minKw,omitempty" json:"minKw,omitempty"`
	MaxKW     float64  `yaml:"maxKw,omitempty" json:"maxKw,omitempty"`
	KWh       float64  `yaml:"kwh,omitempty" json:"kwh,omitempty"`             // CZK per kWh
	Minute    float64  `yaml:"minute,omitempty" json:"minute,omitempty"`       // CZK per minute of charging
	Session   float64  `yaml:"session,omitempty" json:"session,omitempty"`     // CZK per session
	IdleAfter float64  `yaml:"idleAfter,omitempty" json:"idleAfter,omitempty"` // blocking fee starts after N minutes
	Idle      float64  `yaml:"idle,omitempty" json:"idle,omitempty"`           // CZK per minute of blocking
}

// When limits a rule to a time window in Europe/Prague local time.
type When struct {
	Hours string   `yaml:"hours,omitempty" json:"hours,omitempty"` // "22:00-06:00" (may cross midnight)
	Days  []string `yaml:"days,omitempty" json:"days,omitempty"`   // mo tu we th fr sa su; empty = every day
}

var (
	hoursRe  = regexp.MustCompile(`^([01]?\d|2[0-4]):[0-5]\d-([01]?\d|2[0-4]):[0-5]\d$`)
	weekdays = map[string]bool{"mo": true, "tu": true, "we": true, "th": true, "fr": true, "sa": true, "su": true}
)

var planKinds = map[string]bool{"adhoc": true, "app": true, "subscription": true}

func loadTariffs(path string) (*Tariffs, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var t Tariffs
	dec := yaml.NewDecoder(strings.NewReader(string(data)))
	dec.KnownFields(true)
	if err := dec.Decode(&t); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	ops := map[string]bool{"*": true}
	for i := range t.Operators {
		o := &t.Operators[i]
		if ops[o.ID] {
			return nil, fmt.Errorf("tariffs: duplicate operator %q", o.ID)
		}
		ops[o.ID] = true
		for _, m := range o.Match {
			re, err := regexp.Compile("(?i)" + m)
			if err != nil {
				return nil, fmt.Errorf("tariffs: operator %s: %w", o.ID, err)
			}
			o.re = append(o.re, re)
		}
	}
	plans := map[string]bool{}
	for _, p := range t.Plans {
		if plans[p.ID] {
			return nil, fmt.Errorf("tariffs: duplicate plan %q", p.ID)
		}
		plans[p.ID] = true
		if !planKinds[p.Kind] {
			return nil, fmt.Errorf("tariffs: plan %s: unknown kind %q", p.ID, p.Kind)
		}
		for _, r := range p.Rules {
			for _, id := range append(r.Operators, r.Except...) {
				if !ops[id] {
					return nil, fmt.Errorf("tariffs: plan %s references unknown operator %q", p.ID, id)
				}
			}
			if w := r.When; w != nil {
				if w.Hours != "" && !hoursRe.MatchString(w.Hours) {
					return nil, fmt.Errorf("tariffs: plan %s: bad hours %q (want HH:MM-HH:MM)", p.ID, w.Hours)
				}
				for _, d := range w.Days {
					if !weekdays[d] {
						return nil, fmt.Errorf("tariffs: plan %s: bad day %q", p.ID, d)
					}
				}
			}
			if r.Place != "" {
				if _, err := regexp.Compile("(?i)" + r.Place); err != nil {
					return nil, fmt.Errorf("tariffs: plan %s: bad place regexp: %w", p.ID, err)
				}
			}
			if r.KWh <= 0 {
				return nil, fmt.Errorf("tariffs: plan %s: rule without kwh price", p.ID)
			}
			if r.Kind != "" && r.Kind != "AC" && r.Kind != "DC" {
				return nil, fmt.Errorf("tariffs: plan %s: kind must be AC/DC, got %q", p.ID, r.Kind)
			}
		}
	}
	return &t, nil
}

// resolveOperator maps raw operator identifiers to a tariff operator id ("" if none matches).
func (t *Tariffs) resolveOperator(raw ...string) string {
	s := strings.Join(raw, "|")
	if strings.Trim(s, "| ") == "" {
		return ""
	}
	for _, o := range t.Operators {
		for _, re := range o.re {
			if re.MatchString(s) {
				return o.ID
			}
		}
	}
	return ""
}
