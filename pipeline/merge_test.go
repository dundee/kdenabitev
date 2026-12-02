package main

import (
	"reflect"
	"testing"
)

func TestFinalizeConnectorOrderIsDeterministic(t *testing.T) {
	conns := []Connector{
		{Type: "type2", Kind: "AC", KW: 22, Count: 2},
		{Type: "ccs", Kind: "DC", KW: 50, Count: 1},
		{Type: "chademo", Kind: "DC", KW: 50, Count: 1},
		{Type: "type2", Kind: "AC", KW: 22, Count: 1, Cable: true},
		{Type: "type2", Kind: "AC", KW: 0, Count: 1},
	}
	var first []Connector
	for i := 0; i < 50; i++ {
		s := &Site{ID: "x", Conns: append([]Connector(nil), conns...)}
		finalize([]*Site{s})
		if first == nil {
			first = s.Conns
			continue
		}
		if !reflect.DeepEqual(first, s.Conns) {
			t.Fatalf("run %d: order changed\n%v\n%v", i, first, s.Conns)
		}
	}
	if first[0].Type != "ccs" || first[1].Type != "chademo" || first[2].Cable || !first[3].Cable {
		t.Errorf("unexpected order: %v", first)
	}
}
