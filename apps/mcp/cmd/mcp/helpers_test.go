package main

import "testing"

// TestNonEmpty guards the MCP write-body builder: empty strings and zero ints are
// dropped (so PATCH-style tools don't overwrite fields the agent didn't mention),
// while explicit non-zero/false values are kept.
func TestNonEmpty(t *testing.T) {
	in := map[string]any{
		"keep_str":  "hello",
		"drop_str":  "",
		"keep_int":  int64(5),
		"drop_int":  int64(0),
		"keep_bool": false, // bools pass through the default branch and are kept
		"keep_map":  map[string]any{"a": 1},
		"drop_nil":  nil,
	}
	out := nonEmpty(in)

	if _, ok := out["drop_str"]; ok {
		t.Error("empty string should be dropped")
	}
	if _, ok := out["drop_int"]; ok {
		t.Error("zero int64 should be dropped")
	}
	if _, ok := out["drop_nil"]; ok {
		t.Error("nil should be dropped")
	}
	if out["keep_str"] != "hello" {
		t.Error("non-empty string should be kept")
	}
	if out["keep_int"] != int64(5) {
		t.Error("non-zero int64 should be kept")
	}
	if _, ok := out["keep_bool"]; !ok {
		t.Error("bool false should be kept (explicit value)")
	}
	if _, ok := out["keep_map"]; !ok {
		t.Error("map value should be kept")
	}
}

func TestBoolStr(t *testing.T) {
	if boolStr(true) != "true" || boolStr(false) != "false" {
		t.Error("boolStr wrong")
	}
}

func TestItoa(t *testing.T) {
	if itoa(0) != "0" || itoa(42) != "42" || itoa(-7) != "-7" {
		t.Errorf("itoa wrong: %q %q %q", itoa(0), itoa(42), itoa(-7))
	}
}
