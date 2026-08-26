package jobs

import "testing"

// These cover the heart of "does an automation trigger fire" — the condition
// evaluator that decides whether a rule's actions run for a given event payload.

func TestEvalOneEquality(t *testing.T) {
	c := condition{Field: "type", Op: "eq", Value: "donation"}
	if !evalOne(c, "donation") {
		t.Error("eq should match equal strings")
	}
	if evalOne(c, "membership") {
		t.Error("eq should not match different strings")
	}
	// Empty op defaults to equality.
	if !evalOne(condition{Field: "type", Op: "", Value: "x"}, "x") {
		t.Error("empty op should behave as eq")
	}
}

func TestEvalOneNumeric(t *testing.T) {
	// "amount_cents >= 50000" — a $500 gift threshold. Payload numbers arrive as
	// float64 (JSON), int, or int64; all must coerce.
	gte := condition{Field: "amount_cents", Op: "gte", Value: float64(50000)}
	if !evalOne(gte, float64(50000)) {
		t.Error("gte should match an equal value")
	}
	if !evalOne(gte, float64(60000)) {
		t.Error("gte should match a greater value")
	}
	if evalOne(gte, float64(40000)) {
		t.Error("gte should not match a lesser value")
	}
	if !evalOne(condition{Op: "gt", Value: float64(10)}, int64(11)) {
		t.Error("gt should coerce int64 actuals")
	}
	if !evalOne(condition{Op: "lte", Value: float64(5)}, 5) {
		t.Error("lte should coerce int actuals")
	}
	if !evalOne(condition{Op: "lt", Value: float64(5)}, float64(4)) {
		t.Error("lt should match")
	}
	// A non-numeric actual against a numeric op must not match.
	if evalOne(condition{Op: "gt", Value: float64(5)}, "not-a-number") {
		t.Error("non-numeric actual should fail a numeric comparison")
	}
}

func TestEvalConditionsAllMustMatch(t *testing.T) {
	payload := map[string]any{"amount_cents": float64(50000), "type": "donation"}
	conds := []condition{
		{Field: "amount_cents", Op: "gte", Value: float64(50000)},
		{Field: "type", Op: "eq", Value: "donation"},
	}
	if !evalConditions(conds, payload) {
		t.Error("all-matching conditions should fire the rule")
	}
	// AND semantics: a single failing condition blocks the whole rule.
	conds[1].Value = "membership"
	if evalConditions(conds, payload) {
		t.Error("one failing condition should block the rule")
	}
	// No conditions = unconditional trigger.
	if !evalConditions(nil, payload) {
		t.Error("a rule with no conditions should always fire")
	}
	// A condition on a field missing from the payload should not match.
	if evalConditions([]condition{{Field: "absent", Op: "gte", Value: float64(1)}}, payload) {
		t.Error("a numeric condition on a missing field should not match")
	}
}
