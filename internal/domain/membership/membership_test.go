package membership

import (
	"testing"
	"time"
)

func TestComputeStatus(t *testing.T) {
	now := time.Now()
	day := 24 * time.Hour
	future := now.Add(30 * day)
	pastInGrace := now.Add(-5 * day)
	pastLapsed := now.Add(-60 * day)

	cases := []struct {
		name      string
		end       *time.Time
		graceDays int
		durUnit   string
		override  string
		want      string
	}{
		{"override wins", &pastLapsed, 30, "year", "cancelled", "cancelled"},
		{"lifetime is always current", nil, 30, "lifetime", "", "current"},
		{"nil end (no expiry) is current", nil, 30, "year", "", "current"},
		{"future end is current", &future, 30, "year", "", "current"},
		{"recently expired within grace", &pastInGrace, 30, "year", "", "grace"},
		{"expired past grace is lapsed", &pastLapsed, 30, "year", "", "lapsed"},
		{"expired with zero grace is lapsed", &pastInGrace, 0, "year", "", "lapsed"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := computeStatus(c.end, c.graceDays, c.durUnit, c.override); got != c.want {
				t.Errorf("computeStatus=%q, want %q", got, c.want)
			}
		})
	}
}

func TestAddDuration(t *testing.T) {
	base := time.Date(2026, 1, 15, 0, 0, 0, 0, time.UTC)
	if got := addDuration(base, "month", 1); !got.Equal(base.AddDate(0, 1, 0)) {
		t.Errorf("month: got %v", got)
	}
	if got := addDuration(base, "year", 1); !got.Equal(base.AddDate(1, 0, 0)) {
		t.Errorf("year: got %v", got)
	}
	if got := addDuration(base, "year", 2); !got.Equal(base.AddDate(2, 0, 0)) {
		t.Errorf("2 years: got %v", got)
	}
	if got := addDuration(base, "lifetime", 1); !got.Equal(base) {
		t.Errorf("lifetime should not advance: got %v", got)
	}
	// n<=0 is treated as 1 (defensive).
	if got := addDuration(base, "month", 0); !got.Equal(base.AddDate(0, 1, 0)) {
		t.Errorf("month n=0 should default to 1: got %v", got)
	}
	// unknown unit falls back to year.
	if got := addDuration(base, "decade", 1); !got.Equal(base.AddDate(1, 0, 0)) {
		t.Errorf("unknown unit should fall back to year: got %v", got)
	}
}

func TestEndOrNil(t *testing.T) {
	end := time.Now()
	if endOrNil(end, "lifetime") != nil {
		t.Error("lifetime end should be nil")
	}
	if endOrNil(end, "year") == nil {
		t.Error("year end should not be nil")
	}
}
