package main

import (
	"path/filepath"
	"testing"
	"time"

	core "github.com/SilkageNet/codex-switch/internal/app"
)

func TestWakeResultSchedulesSingleConfirmation(t *testing.T) {
	store, err := loadAutoWake(filepath.Join(t.TempDir(), "wake.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := store.setEnabled(true); err != nil {
		t.Fatal(err)
	}
	service := &DesktopService{autoWake: store, refreshChange: make(chan struct{}, 1)}
	now := time.Now().Truncate(time.Second)
	// A near-full window with rounded zero usage is what a successful
	// wake can report when the immediate read comes back too quickly.
	view := quotaResetFixture(t, false, now, now.Add(7*24*time.Hour-4*time.Second), 0, 0)
	view.Accounts[0].Usage.RateLimits.RateLimits.Primary = nil
	service.recordWakeResult(view, "sample")

	select {
	case <-service.refreshChange:
	default:
		t.Fatal("no signal to reschedule the main refresh worker")
	}
	if observation := store.state.Readings["sample"]; observation.FetchedAt != now.Unix() {
		t.Fatalf("successful wake was not recorded for the auto-wake worker: %+v", observation)
	}
	due := service.wakeRefreshes["sample"]
	if delay := service.nextWakeRefresh(due.Add(-time.Second)); delay != time.Second {
		t.Fatalf("next refresh in %s, want one second", delay)
	}
	if service.wakeRefreshDue("sample", due.Add(-time.Second), true) {
		t.Fatal("confirmation claimed before delay elapsed")
	}
	if !service.wakeRefreshDue("sample", due, false) ||
		!service.wakeRefreshDue("sample", due, true) ||
		service.wakeRefreshDue("sample", due, true) {
		t.Fatal("confirmation must remain pending until claimed and run once")
	}
}

func TestWakeRefreshSkipsIfCountdownAlreadyConfirmed(t *testing.T) {
	now := time.Now()
	due := now.Add(wakeRefreshDelay)
	service := &DesktopService{wakeRefreshes: map[string]time.Time{"sample": due}}
	if !service.wakeRefreshPending("sample", due, now.Add(-time.Second)) {
		t.Fatal("a reading from before the wake cleared its confirmation")
	}
	if service.wakeRefreshPending("sample", due, now.Add(time.Second)) ||
		service.wakeRefreshDue("sample", due, true) {
		t.Fatal("newer evidence of a running countdown should cancel the extra query")
	}
}

func TestWakeResultWithRunningWindowNeedsNoConfirmation(t *testing.T) {
	store, err := loadAutoWake(filepath.Join(t.TempDir(), "wake.json"))
	if err != nil {
		t.Fatal(err)
	}
	service := &DesktopService{autoWake: store, refreshChange: make(chan struct{}, 1)}
	now := time.Now().Truncate(time.Second)
	view := usageDashboardFixture(t, true, now, now.Add(4*time.Hour), now, 0)
	service.recordWakeResult(view, "sample")
	if wait := service.nextWakeRefresh(now); wait != 0 {
		t.Fatalf("a fixed countdown scheduled another read in %s", wait)
	}
}

func TestPendingConfirmationPreventsAnotherWake(t *testing.T) {
	service := &DesktopService{
		options: core.Options{AppHome: t.TempDir(), CodexHome: t.TempDir()},
	}
	now := time.Now().Truncate(time.Second)
	service.scheduleWakeRefresh("sample", now)
	view, err := service.dashboardResult(usageDashboardFixture(t, true, now, now.Add(5*time.Hour), now, 0), nil)
	if err != nil || !view.Accounts[0].WakePending {
		t.Fatalf("confirmation is not reflected in the dashboard: %v", err)
	}
	if _, err := service.wakeAccount(t.Context(), "sample"); err == nil ||
		err.Error() != "the last wake request is still being checked" {
		t.Fatalf("pending confirmation allowed another wake: %v", err)
	}
}
