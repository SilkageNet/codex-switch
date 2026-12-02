package main

import (
	"path/filepath"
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
			if got := usageRefreshDue(now, tc.fetchedAt, tc.errorAt, 15*time.Minute); got != tc.due {
				t.Errorf("usageRefreshDue = %t, want %t", got, tc.due)
			}
		})
	}
}

func TestRefreshMinutesPersistAndChangeCadence(t *testing.T) {
	path := filepath.Join(t.TempDir(), "refresh-minutes")
	service := &DesktopService{refreshPath: path, refreshChange: make(chan struct{}, 1)}
	service.refreshMins.Store(int32(loadRefreshMinutes(path)))
	now := time.Now()
	fetched := now.Add(-10 * time.Minute)
	if usageRefreshDue(now, fetched, time.Time{}, service.refreshInterval()) {
		t.Fatal("the default interval refreshed before 15 minutes")
	}
	if err := service.SetRefreshMinutes(5); err != nil {
		t.Fatal(err)
	}
	select {
	case <-service.refreshChange:
	default:
		t.Fatal("changing the refresh interval did not wake the scheduler")
	}
	if !usageRefreshDue(now, fetched, time.Time{}, service.refreshInterval()) {
		t.Fatal("the shorter interval did not take effect")
	}
	if got := loadRefreshMinutes(path); got != 5 {
		t.Fatalf("reloaded cadence = %d, want 5", got)
	}
	if err := service.SetRefreshMinutes(0); err == nil || service.RefreshMinutes() != 5 {
		t.Fatal("an unsupported cadence changed the setting")
	}
	if err := service.SetRefreshMinutes(60); err != nil {
		t.Fatal(err)
	}
	if usageRefreshDue(now, fetched, time.Time{}, service.refreshInterval()) {
		t.Fatal("the longer interval did not take effect")
	}
}
