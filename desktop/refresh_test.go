package main

import (
	"testing"
	"time"
)

func TestUsageRefreshDue(t *testing.T) {
	now := time.Date(2026, 12, 2, 9, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name      string
		fetchedAt time.Time
		errorAt   time.Time
		due       bool
	}{
		{name: "no snapshot", due: true},
		{name: "old snapshot", fetchedAt: now.Add(-15 * time.Minute), due: true},
		{name: "new snapshot", fetchedAt: now.Add(-14 * time.Minute)},
		{name: "recent failed attempt", fetchedAt: now.Add(-time.Hour), errorAt: now.Add(-time.Minute)},
		{name: "retry after interval", errorAt: now.Add(-15 * time.Minute), due: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := usageRefreshDue(now, tc.fetchedAt, tc.errorAt); got != tc.due {
				t.Errorf("usageRefreshDue = %t, want %t", got, tc.due)
			}
		})
	}
}
