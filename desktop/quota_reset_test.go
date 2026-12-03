package main

import (
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/SilkageNet/codex-switch/internal/codexusage"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

func TestResetReminderCombinesWindowsAndRetriesOnce(t *testing.T) {
	deadline := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	before := deadline.Add(-2 * time.Minute)
	after := deadline.Add(20 * time.Second)
	path := filepath.Join(t.TempDir(), "usage.json")
	store := loadUsageTools(path)
	if err := store.setResetReminder(resetReminderCurrent, before.Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	old := quotaResetFixture(t, true, before, deadline, 100, 35)
	if alerts := store.observe(old, before, time.Hour); len(alerts) != 0 {
		t.Fatalf("first observation generated an alert: %v", alerts)
	}
	if store.resetProbe("sample", true, deadline, before, false) ||
		store.resetProbe("sample", false, after, before, false) ||
		store.resetProbe("sample", true, after, after, false) ||
		!store.resetProbe("sample", true, after, before, false) ||
		!store.resetProbe("sample", true, after, before, true) ||
		store.resetProbe("sample", true, after, before, true) {
		t.Fatal("expected one eligible follow-up query shortly after the deadline")
	}
	newView := quotaResetFixture(t, true, after, after.Add(7*24*time.Hour), 0, 2)
	newView.Accounts[0].Usage.RateLimits.RateLimits.Primary.ResetsAt = nil
	alerts := store.observe(newView, after, time.Hour)
	want := [2]resetWindowNotice{{Minutes: quotaResetShort, Remaining: 100}, {Minutes: quotaResetWeekly, Remaining: 98}}
	if len(alerts) != 1 || alerts[0].Kind != usageAlertReset || alerts[0].Windows != want ||
		alerts[0].Cycle != deadline.Unix() {
		t.Fatalf("expected one combined reset reminder, got %v", alerts)
	}
	if err := store.setAlerts(false); err != nil {
		t.Fatal(err)
	}
	failed := errors.New("native notification unavailable")
	clock := func() time.Time { return after }
	if err := store.deliver(t.Context(), clock, func(usageAlert) error { return failed }); !errors.Is(err, failed) {
		t.Fatalf("first delivery returned %v", err)
	}

	store = loadUsageTools(path)
	// A read that started before the reset can finish after a newer one.
	store.observe(old, after, time.Hour)
	if repeated := store.observe(newView, after, time.Hour); len(repeated) != 0 {
		t.Fatalf("replayed snapshots repeated the reset: %v", repeated)
	}
	sent := 0
	send := func(alert usageAlert) error {
		if alert.id() != alerts[0].id() {
			t.Fatalf("retry used a different notification ID: %s", alert.id())
		}
		sent++
		return nil
	}
	if err := store.deliver(t.Context(), clock, send); err != nil {
		t.Fatal(err)
	}
	if err := loadUsageTools(path).deliver(t.Context(), clock, send); err != nil || sent != 1 {
		t.Fatalf("want one retry and no duplicate: sent=%d err=%v", sent, err)
	}
}

func TestResetReminderSkipsUnusedShortWindowAndOverdueCycles(t *testing.T) {
	deadline := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	before := deadline.Add(-time.Minute)
	tests := []struct {
		name   string
		scope  string
		active bool
		since  time.Time
		at     time.Time
		short  int
		weekly int
		want   [2]resetWindowNotice
	}{
		{"partially used short window", resetReminderCurrent, true, before, deadline.Add(time.Minute), 45, 0, [2]resetWindowNotice{}},
		{"disabled", resetReminderOff, true, before, deadline.Add(time.Minute), 100, 75, [2]resetWindowNotice{}},
		{"inactive current-only account", resetReminderCurrent, false, before, deadline.Add(time.Minute), 100, 75, [2]resetWindowNotice{}},
		{"all includes backups", resetReminderAll, false, before, deadline.Add(time.Minute), 45, 75, [2]resetWindowNotice{{Minutes: quotaResetWeekly, Remaining: 100}}},
		{"opted in after this reset", resetReminderAll, true, deadline.Add(time.Second), deadline.Add(time.Minute), 100, 75, [2]resetWindowNotice{}},
		{"app resumed much later", resetReminderCurrent, true, before, deadline.Add(3 * time.Hour), 100, 75, [2]resetWindowNotice{}},
		{"deadline expired without quota recovery", resetReminderCurrent, true, before, deadline, 100, 75, [2]resetWindowNotice{}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			store := loadUsageTools(filepath.Join(t.TempDir(), "usage.json"))
			if err := store.setResetReminder(tc.scope, tc.since); err != nil {
				t.Fatal(err)
			}
			old := quotaResetFixture(t, tc.active, before, deadline, tc.short, tc.weekly)
			store.observe(old, before, time.Hour)
			newView := quotaResetFixture(t, tc.active, tc.at, tc.at.Add(7*24*time.Hour), 0, 0)
			if tc.at.Equal(deadline) {
				newView = quotaResetFixture(t, tc.active, tc.at, deadline, tc.short, tc.weekly)
			}
			alerts := store.observe(newView, tc.at, time.Hour)
			if tc.want[0].Minutes == 0 {
				if len(alerts) != 0 {
					t.Fatalf("unexpected reset reminder: %v", alerts)
				}
			} else if len(alerts) != 1 || alerts[0].Windows != tc.want {
				t.Fatalf("want %v, got %v", tc.want, alerts)
			}
		})
	}
}

func TestResetReminderRetriesUnconfirmedProbe(t *testing.T) {
	deadline := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	before := deadline.Add(-time.Minute)
	first := deadline.Add(20 * time.Second)
	second := first.Add(resetProbeRetryDelay)
	store := loadUsageTools(filepath.Join(t.TempDir(), "usage.json"))
	if err := store.setResetReminder(resetReminderCurrent, before); err != nil {
		t.Fatal(err)
	}
	store.observe(quotaResetFixture(t, true, before, deadline, 0, 75), before, time.Hour)
	if !store.resetProbe("sample", true, first, before, true) {
		t.Fatal("initial reset probe was missed")
	}
	if alerts := store.observe(quotaResetFixture(t, true, first, deadline, 0, 75), first, time.Hour); len(alerts) != 0 {
		t.Fatalf("stale quota reported as reset: %v", alerts)
	}
	if store.resetProbe("sample", true, second.Add(-time.Second), first, true) ||
		!store.resetProbe("sample", true, second, first, true) ||
		store.resetProbe("sample", true, second.Add(2*time.Minute), second, true) {
		t.Fatal("expected one retry after a minute and no additional probe for the same reset")
	}
}

func TestResetReminderIgnoresMinorDeadlineCorrection(t *testing.T) {
	deadline := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	before := deadline.Add(-time.Minute)
	after := deadline.Add(10 * time.Second)
	store := loadUsageTools(filepath.Join(t.TempDir(), "usage.json"))
	if err := store.setResetReminder(resetReminderCurrent, before); err != nil {
		t.Fatal(err)
	}
	store.observe(quotaResetFixture(t, true, before, deadline, 0, 75), before, time.Hour)
	corrected := deadline.Add(30 * time.Second)
	if alerts := store.observe(quotaResetFixture(t, true, after, corrected, 0, 70), after, time.Hour); len(alerts) != 0 {
		t.Fatalf("deadline correction reported as reset: %v", alerts)
	}
	if alerts := store.observe(quotaResetFixture(t, true, corrected, corrected.Add(7*24*time.Hour), 0, 2), corrected, time.Hour); len(alerts) != 1 {
		t.Fatalf("expected a reset at the corrected deadline: %v", alerts)
	}
}

func TestResetReminderFollowsAccountSwitchedBeforeDeadline(t *testing.T) {
	deadline := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	before := deadline.Add(-time.Minute)
	after := deadline.Add(time.Minute)
	store := loadUsageTools(filepath.Join(t.TempDir(), "usage.json"))
	if err := store.setResetReminder(resetReminderCurrent, before); err != nil {
		t.Fatal(err)
	}
	store.observe(quotaResetFixture(t, false, before, deadline, 12, 75), before, time.Hour)
	if !store.resetProbe("sample", true, after, before, false) {
		t.Fatal("the new current account lost its known reset deadline")
	}
	current := quotaResetFixture(t, true, after, after.Add(7*24*time.Hour), 0, 0)
	if alerts := store.observe(current, after, time.Hour); len(alerts) != 1 || alerts[0].Windows[0].Minutes != quotaResetWeekly {
		t.Fatalf("expected a reset reminder for the new current account: %v", alerts)
	}
}

func TestResetReminderSupersedesBackupRecovery(t *testing.T) {
	deadline := time.Date(2026, 12, 3, 8, 0, 0, 0, time.UTC)
	before := deadline.Add(-time.Minute)
	after := deadline.Add(time.Minute)
	store := loadUsageTools(filepath.Join(t.TempDir(), "usage.json"))
	if err := store.setAlerts(true); err != nil {
		t.Fatal(err)
	}
	if err := store.setResetReminder(resetReminderAll, before); err != nil {
		t.Fatal(err)
	}
	store.observe(quotaResetFixture(t, false, before, deadline, 5, 95), before, time.Hour)
	newView := quotaResetFixture(t, false, after, after.Add(7*24*time.Hour), 0, 0)
	newView.Accounts[0].Usage.RateLimits.RateLimits.Secondary.ResetsAt = nil
	if alerts := store.observe(newView, after, time.Hour); len(alerts) != 1 || alerts[0].Kind != usageAlertReset {
		t.Fatalf("expected one reminder with no legacy recovery: %+v", alerts)
	}
	later := after.Add(time.Minute)
	if alerts := store.observe(quotaResetFixture(t, false, later, later.Add(7*24*time.Hour), 0, 0), later, time.Hour); len(alerts) != 0 {
		t.Fatalf("a later deadline repeated the same recovery: %+v", alerts)
	}
}

func TestResetNotificationOpensAccountAndHidesEmailAlias(t *testing.T) {
	alert := usageAlert{Kind: usageAlertReset, Account: "example", Alias: "example@example.test", Cycle: 123,
		Windows: [2]resetWindowNotice{{Minutes: quotaResetShort, Remaining: 100}, {Minutes: quotaResetWeekly, Remaining: 94}}}
	options := usageNotificationOptions(alert, true)
	if strings.Contains(options.Body, "example") || !strings.Contains(options.Body, "7 天剩余 94%") ||
		options.Sound == nil || !options.Sound.Silent {
		t.Fatalf("unexpected notification: %+v", options)
	}
	opening := usageNotificationOpening(notifications.NotificationResult{
		Response: notifications.NotificationResponse{
			ActionIdentifier: notifications.DefaultActionIdentifier, UserInfo: options.Data,
		},
	})
	if opening.AccountID != "example" || opening.ResetAt != alert.Cycle ||
		!slices.Equal(opening.ResetWindows, []int64{quotaResetShort, quotaResetWeekly}) {
		t.Fatalf("unexpected opening: %+v", opening)
	}
}

func quotaResetFixture(t *testing.T, active bool, at, deadline time.Time, short, weekly int) core.Dashboard {
	t.Helper()
	view := usageDashboardFixture(t, active, at, deadline, deadline, short)
	account := &view.Accounts[0]
	account.Alias = "Personal"
	account.Usage.RateLimits.RateLimitResetCredits = nil
	minutes, reset := int64(quotaResetWeekly), deadline.Unix()
	account.Usage.RateLimits.RateLimits.Secondary = &codexusage.RateLimitWindow{
		UsedPercent: weekly, WindowDurationMins: &minutes, ResetsAt: &reset,
	}
	return view
}
