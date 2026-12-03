package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/SilkageNet/codex-switch/internal/codexusage"
)

func TestPaceStaysWithinOneObservedWindow(t *testing.T) {
	start := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	reset := start.Add(5 * time.Hour)
	var history usageWindowHistory
	for i, used := range []int{50, 60, 70} {
		history, _, _ = history.record(reset.Unix(), usageSample{At: start.Add(time.Duration(i) * 15 * time.Minute), Used: used}, false)
		if _, ok := history.pace(300); ok != (i == 2) {
			t.Fatalf("pace available after %d samples = %t", i+1, ok)
		}
	}
	pace, _ := history.pace(300)
	if pace.UsedPerHour != 40 || pace.ExhaustsAt != start.Add(75*time.Minute).Unix() {
		t.Fatalf("unexpected projection: %+v", pace)
	}
	if _, _, recorded := history.record(reset.Unix(), usageSample{At: start, Used: 99}, true); recorded {
		t.Fatal("an older observation replaced the latest sample")
	}
	history, _, _ = history.record(reset.Unix(), usageSample{At: start.Add(time.Hour), Used: 2}, true)
	if _, ok := history.pace(300); ok {
		t.Fatal("a decreasing counter kept the previous trend")
	}
	history, _, _ = history.record(reset.Add(5*time.Hour).Unix(), usageSample{At: reset, Used: 3}, true)
	if len(history.Samples) != 1 {
		t.Fatal("a new reset inherited samples from the previous window")
	}
}

func TestUsageAlertsDeduplicateAcrossRestart(t *testing.T) {
	start := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	reset := start.Add(time.Hour)
	expiry := start.Add(50 * time.Hour)
	path := filepath.Join(t.TempDir(), "usage-tools.json")
	store := loadUsageTools(path)
	if err := store.setAlerts(true); err != nil {
		t.Fatal(err)
	}
	read := func(active bool, at, end time.Time, used int, kinds ...usageAlertKind) {
		t.Helper()
		view := usageDashboardFixture(t, active, at, end, expiry, used)
		got := store.observe(view, at, 15*time.Minute)
		if len(got) != len(kinds) {
			t.Fatalf("alerts at %s = %v, want %v", at, got, kinds)
		}
		for i, kind := range kinds {
			if got[i].Kind != kind || got[i].Account != "sample" {
				t.Fatalf("alert = %+v, want %s", got[i], kind)
			}
		}
	}
	read(true, start, reset, 60)
	read(true, start.Add(15*time.Minute), reset, 85, usageAlertLow)
	read(true, start.Add(30*time.Minute), reset, 87)
	store = loadUsageTools(path)
	read(true, start.Add(30*time.Minute), reset, 87)
	read(false, reset, reset.Add(5*time.Hour), 3, usageAlertRecovered)
	read(false, start.Add(2*time.Hour), reset.Add(5*time.Hour), 4, usageAlertCredit)
	store = loadUsageTools(path)
	read(false, start.Add(2*time.Hour), reset.Add(5*time.Hour), 4)
	if err := store.setExcluded("sample", true); err != nil {
		t.Fatal(err)
	}
	later := reset.Add(5 * time.Hour)
	read(false, later.Add(-15*time.Minute), later, 90)
	read(false, later, later.Add(5*time.Hour), 2)
}

func TestPendingUsageAlertsRetryAfterRestart(t *testing.T) {
	start := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	at := start.Add(15 * time.Minute)
	reset := start.Add(2 * time.Hour)
	path := filepath.Join(t.TempDir(), "usage-tools.json")
	store := loadUsageTools(path)
	if err := store.setAlerts(true); err != nil {
		t.Fatal(err)
	}
	store.observe(usageDashboardFixture(t, true, start, reset, reset.Add(72*time.Hour), 69), start, 15*time.Minute)
	observed := store.observe(usageDashboardFixture(t, true, at, reset, reset.Add(72*time.Hour), 90), at, 15*time.Minute)
	if len(observed) != 1 || observed[0].Kind != usageAlertLow {
		t.Fatalf("expected one new low-quota alert, got %v", observed)
	}
	fail := errors.New("native delivery failed")
	var attempts []string
	send := func(alert usageAlert) error {
		attempts = append(attempts, alert.id())
		if len(attempts) == 1 {
			return fail
		}
		return nil
	}
	clock := func() time.Time { return at }
	if err := store.deliver(t.Context(), clock, send); !errors.Is(err, fail) {
		t.Fatalf("unexpected first delivery result: %v", err)
	}
	store = loadUsageTools(path)
	if err := store.deliver(t.Context(), clock, send); err != nil {
		t.Fatal(err)
	}
	store = loadUsageTools(path)
	if err := store.deliver(t.Context(), clock, send); err != nil {
		t.Fatal(err)
	}
	if len(attempts) != 2 || attempts[0] != attempts[1] {
		t.Fatalf("want one retry with the same ID and no send after acknowledgment, got %v", attempts)
	}
}

func TestPendingUsageAlertsAreDroppedWhenExpiredOrDisabled(t *testing.T) {
	now := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	store := loadUsageTools(filepath.Join(t.TempDir(), "usage-tools.json"))
	if err := store.setAlerts(true); err != nil {
		t.Fatal(err)
	}
	store.state.Pending = []usageAlert{
		{Kind: usageAlertLow, Account: "sample", Until: now.Unix()},
		{Kind: usageAlertCredit, Account: "sample", Until: now.Add(time.Hour).Unix()},
	}
	store.dirty = true
	alerts, err := store.pending(now)
	if err != nil || len(alerts) != 1 || alerts[0].Kind != usageAlertCredit {
		t.Fatalf("pending = %v, err = %v", alerts, err)
	}
	if err := store.setAlerts(false); err != nil {
		t.Fatal(err)
	}
	if err := store.setAlerts(true); err != nil {
		t.Fatal(err)
	}
	alerts, err = store.pending(now)
	if err != nil || len(alerts) != 0 {
		t.Fatalf("notification reappeared after opt-in: %v, %v", alerts, err)
	}
}

func TestRecoverySkipsAccountsBlockedByIndividualLimit(t *testing.T) {
	start := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	reset := start.Add(time.Hour)
	store := loadUsageTools(filepath.Join(t.TempDir(), "usage-tools.json"))
	if err := store.setAlerts(true); err != nil {
		t.Fatal(err)
	}
	store.observe(usageDashboardFixture(t, false, start, reset, reset, 90), start, 15*time.Minute)
	view := usageDashboardFixture(t, false, reset, reset.Add(time.Hour), reset, 1)
	view.Accounts[0].Usage.RateLimits.RateLimits.IndividualLimit = &codexusage.SpendControlLimitSnapshot{RemainingPercent: 0}
	if alerts := store.observe(view, reset, 15*time.Minute); len(alerts) != 0 {
		t.Fatalf("recovery notification for an account with no spend allowance: %v", alerts)
	}
}

func usageDashboardFixture(t *testing.T, active bool, at, reset, expiry time.Time, used int) core.Dashboard {
	t.Helper()
	input := fmt.Sprintf(
		`{"accounts":[{"id":"sample","active":%t,"usage":{"status":"fresh","fetchedAt":%q,"rateLimits":{"rateLimits":{"primary":{"usedPercent":%d,"windowDurationMins":300,"resetsAt":%d}},"rateLimitResetCredits":{"availableCount":1,"credits":[{"status":"available","expiresAt":%d}]}}}}]}`,
		active, at.Format(time.RFC3339), used, reset.Unix(), expiry.Unix(),
	)
	var view core.Dashboard
	if err := json.Unmarshal([]byte(input), &view); err != nil {
		t.Fatal(err)
	}
	return view
}
