package main

import (
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/SilkageNet/codex-switch/internal/codexusage"
)

const (
	resetReminderOff     = "off"
	resetReminderCurrent = "current"
	resetReminderAll     = "all"
	quotaResetShort      = 300
	quotaResetWeekly     = 7 * 24 * 60
	resetReminderMaxAge  = 2 * time.Hour
	resetProbeDelay      = 10 * time.Second
	resetProbeRetryDelay = time.Minute
	resetProbeLimit      = 2
)

type resetBaseline struct {
	Deadline    int64     `json:"deadline"`
	Used        int       `json:"used"`
	ProbeCount  int       `json:"probeCount,omitempty"`
	LastProbeAt int64     `json:"lastProbeAt,omitempty"`
	ObservedAt  time.Time `json:"observedAt"`
	Announced   int64     `json:"announced,omitempty"`
}

type resetWindowNotice struct {
	Minutes   int64 `json:"minutes"`
	Remaining int   `json:"remaining"`
}

func resetReminderEnabled(scope string, active bool) bool {
	return scope == resetReminderAll || (scope == resetReminderCurrent && active)
}

func (store *usageTools) setResetReminder(scope string, now time.Time) error {
	switch scope {
	case resetReminderOff, resetReminderCurrent, resetReminderAll:
	default:
		return errors.New("unsupported reset reminder scope")
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	if store.state.ResetReminder == scope {
		return nil
	}
	previous, since, pending := store.state.ResetReminder, store.state.ResetReminderSince, store.state.Pending
	store.state.ResetReminder = scope
	// Each new scope starts a fresh subscription. A newly enabled setting
	// should not deliver resets that happened before the user opted in.
	store.state.ResetReminderSince = now.Unix()
	store.state.Pending = slices.DeleteFunc(slices.Clone(pending), func(alert usageAlert) bool {
		return alert.Kind == usageAlertReset
	})
	if err := store.save(); err != nil {
		store.state.ResetReminder, store.state.ResetReminderSince, store.state.Pending = previous, since, pending
		return err
	}
	return nil
}

func (state *usageReading) observeQuotaReset(window *codexusage.RateLimitWindow, fetchedAt, now time.Time, since int64, remind bool) (resetWindowNotice, int64, bool) {
	if window == nil || window.WindowDurationMins == nil || window.UsedPercent < 0 || window.UsedPercent > 100 {
		return resetWindowNotice{}, 0, false
	}
	minutes := *window.WindowDurationMins
	if minutes != quotaResetShort && minutes != quotaResetWeekly {
		return resetWindowNotice{}, 0, false
	}
	used := window.UsedPercent
	reset := int64(0)
	if window.ResetsAt != nil {
		reset = *window.ResetsAt
	}
	previous := state.ResetWindows[minutes]
	if !fetchedAt.After(previous.ObservedAt) {
		return resetWindowNotice{}, 0, false
	}
	observed := fetchedAt.Unix()
	eligible := used > 0 && (minutes == quotaResetWeekly || used == 100)
	notice := resetWindowNotice{}
	var cycle int64
	// A deadline that shifts slightly can still describe the old window.
	// A running successor has a full new window, while an idle one can
	// report zero usage without a future deadline.
	newWindow := reset >= previous.Deadline+minutes*60-resetEstimateSlack
	idle := used == 0 && reset <= observed
	confirmed := previous.Deadline > since && observed >= previous.Deadline && used < previous.Used &&
		(newWindow || idle)
	if remind && confirmed && time.Unix(previous.Deadline, 0).After(now.Add(-resetReminderMaxAge)) {
		notice, cycle = resetWindowNotice{Minutes: minutes, Remaining: 100 - used}, previous.Deadline
	}
	// Some freshly reset windows have no running deadline yet. Consume the
	// baseline after confirmation so idle estimates and later wake requests
	// cannot announce that cycle again.
	next := previous
	switch {
	case reset > observed && eligible:
		if previous.Deadline != reset {
			next = resetBaseline{Deadline: reset, Used: used}
		} else {
			next.Used = used
		}
	case confirmed || reset > observed:
		next = resetBaseline{}
	}
	if next.Deadline == 0 && previous.ObservedAt.IsZero() {
		return resetWindowNotice{}, 0, false
	}
	next.ObservedAt = fetchedAt
	next.Announced = max(previous.Announced, cycle)
	if state.ResetWindows == nil {
		state.ResetWindows = make(map[int64]resetBaseline)
	}
	state.ResetWindows[minutes] = next
	return notice, cycle, true
}

// claim marks an extra sample only after the refresh worker has acquired its
// normal account-operation locks. A recent regular refresh postpones the
// probe. A retry is possible while the old deadline remains unconfirmed.
func (store *usageTools) resetProbe(id string, active bool, now, lastAttempt time.Time, claim bool) bool {
	store.mu.Lock()
	defer store.mu.Unlock()
	if !resetReminderEnabled(store.state.ResetReminder, active) {
		return false
	}
	due := false
	for minutes, baseline := range store.state.Accounts[id].ResetWindows {
		deadline := time.Unix(baseline.Deadline, 0)
		if baseline.ProbeCount >= resetProbeLimit || baseline.Deadline <= store.state.ResetReminderSince ||
			deadline.Add(resetProbeDelay).After(now) || !deadline.After(now.Add(-resetReminderMaxAge)) {
			continue
		}
		lastCheck := lastAttempt
		if probe := time.Unix(baseline.LastProbeAt, 0); probe.After(lastCheck) {
			lastCheck = probe
		}
		if !lastCheck.Before(deadline) && now.Sub(lastCheck) < resetProbeRetryDelay {
			continue
		}
		if !claim {
			return true
		}
		baseline.ProbeCount++
		baseline.LastProbeAt = now.Unix()
		store.state.Accounts[id].ResetWindows[minutes] = baseline
		store.dirty = true
		due = true
	}
	return due
}

func notificationAlias(alias string) string {
	alias = strings.TrimSpace(alias)
	if len(alias) > 64 || strings.ContainsAny(alias, "@\r\n\t") {
		return ""
	}
	return alias
}
