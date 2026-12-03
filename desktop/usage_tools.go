package main

import (
	"encoding/json"
	"errors"
	"log"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/SilkageNet/codex-switch/internal/atomicfile"
	"github.com/SilkageNet/codex-switch/internal/codexusage"
)

const (
	lowUsageRemaining   = 20
	readyUsageRemaining = 50
	creditNoticeLead    = 48 * time.Hour
	quickSwitchBinding  = "CmdOrCtrl+Alt+K"
)

type UsageToolsView struct {
	Alerts        bool                   `json:"alerts"`
	ResetReminder string                 `json:"resetReminder"`
	Shortcut      bool                   `json:"shortcut"`
	Excluded      []string               `json:"excluded"`
	PreviousID    string                 `json:"previousId"`
	SwitchedTo    string                 `json:"switchedTo"`
	Pace          map[string][]UsagePace `json:"pace"`
}

type UsagePace struct {
	Minutes     int64   `json:"minutes"`
	ResetsAt    int64   `json:"resetsAt"`
	UsedPerHour float64 `json:"usedPerHour"`
	ExhaustsAt  int64   `json:"exhaustsAt,omitempty"`
}

type usageToolsState struct {
	Alerts             bool                    `json:"alerts,omitempty"`
	ResetReminder      string                  `json:"resetReminder,omitempty"`
	ResetReminderSince int64                   `json:"resetReminderSince,omitempty"`
	Shortcut           bool                    `json:"shortcut,omitempty"`
	Excluded           map[string]bool         `json:"excluded,omitempty"`
	PreviousID         string                  `json:"previousId,omitempty"`
	SwitchedTo         string                  `json:"switchedTo,omitempty"`
	Accounts           map[string]usageReading `json:"accounts,omitempty"`
	Pending            []usageAlert            `json:"pending,omitempty"`
}

type usageReading struct {
	ResetWindows  map[int64]resetBaseline      `json:"resetWindows,omitempty"`
	Windows       map[int64]usageWindowHistory `json:"windows,omitempty"`
	CreditsQueued map[int64]bool               `json:"notified,omitempty"`
}

type usageSample struct {
	At   time.Time `json:"at"`
	Used int       `json:"used"`
}

type usageWindowHistory struct {
	ResetAt   int64         `json:"resetAt"`
	Samples   []usageSample `json:"samples"`
	LowQueued bool          `json:"lowSent,omitempty"`
}

type usageTools struct {
	mu    sync.Mutex
	path  string
	state usageToolsState
	dirty bool
}

func loadUsageTools(path string) *usageTools {
	store := &usageTools{path: path}
	if raw, err := atomicfile.ReadLimited(path, atomicfile.DefaultReadLimit); err == nil {
		if err := json.Unmarshal(raw, &store.state); err != nil {
			log.Printf("read usage tools: %v", err)
			store.state = usageToolsState{}
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		log.Printf("read usage tools: %v", err)
	}
	if !resetReminderEnabled(store.state.ResetReminder, true) {
		store.state.ResetReminder = resetReminderOff
	}
	if store.state.Excluded == nil {
		store.state.Excluded = make(map[string]bool)
	}
	if store.state.Accounts == nil {
		store.state.Accounts = make(map[string]usageReading)
	}
	return store
}

// save is called with mu held.
func (store *usageTools) save() error {
	data, err := json.Marshal(store.state)
	if err != nil {
		return err
	}
	if err := atomicfile.Write(store.path, data, 0o600); err != nil {
		return err
	}
	store.dirty = false
	return nil
}

func (store *usageTools) view() UsageToolsView {
	store.mu.Lock()
	defer store.mu.Unlock()
	view := UsageToolsView{
		Alerts: store.state.Alerts, Shortcut: store.state.Shortcut, ResetReminder: store.state.ResetReminder,
		PreviousID: store.state.PreviousID, SwitchedTo: store.state.SwitchedTo,
		Excluded: []string{}, Pace: make(map[string][]UsagePace),
	}
	for id, excluded := range store.state.Excluded {
		if excluded {
			view.Excluded = append(view.Excluded, id)
		}
	}
	for id, reading := range store.state.Accounts {
		for minutes, history := range reading.Windows {
			if pace, ok := history.pace(minutes); ok {
				view.Pace[id] = append(view.Pace[id], pace)
			}
		}
	}
	return view
}

func (store *usageTools) rememberSwitch(previous, active string) error {
	if previous == active {
		return nil
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	oldPrevious, oldActive := store.state.PreviousID, store.state.SwitchedTo
	store.state.PreviousID, store.state.SwitchedTo = previous, active
	if err := store.save(); err != nil {
		store.state.PreviousID, store.state.SwitchedTo = oldPrevious, oldActive
		return err
	}
	return nil
}

func (store *usageTools) setExcluded(id string, excluded bool) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	previous := store.state.Excluded[id]
	if previous == excluded {
		return nil
	}
	if excluded {
		store.state.Excluded[id] = true
	} else {
		delete(store.state.Excluded, id)
	}
	if err := store.save(); err != nil {
		if previous {
			store.state.Excluded[id] = true
		} else {
			delete(store.state.Excluded, id)
		}
		return err
	}
	return nil
}

func (store *usageTools) setAlerts(enabled bool) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	previous, pending := store.state.Alerts, store.state.Pending
	store.state.Alerts = enabled
	if !enabled {
		store.state.Pending = slices.DeleteFunc(slices.Clone(pending), func(alert usageAlert) bool {
			return alert.Kind != usageAlertReset
		})
	}
	if err := store.save(); err != nil {
		store.state.Alerts = previous
		store.state.Pending = pending
		return err
	}
	return nil
}

func (store *usageTools) setShortcut(enabled bool) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	previous := store.state.Shortcut
	store.state.Shortcut = enabled
	if err := store.save(); err != nil {
		store.state.Shortcut = previous
		return err
	}
	return nil
}

func (store *usageTools) observe(view core.Dashboard, now time.Time, interval time.Duration) []usageAlert {
	if view.CacheError != "" {
		return nil
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	var alerts []usageAlert
	changed := false
	trackResets := resetReminderEnabled(store.state.ResetReminder, true)
	for _, account := range view.Accounts {
		usage := account.Usage
		if usage == nil || usage.Status == "unavailable" || usage.Error != "" || usage.FetchedAt.After(now) ||
			now.Sub(usage.FetchedAt) > interval+2*time.Minute {
			continue
		}
		rate := (codexusage.Snapshot{RateLimits: usage.RateLimits}).MainRateLimit()
		if rate == nil {
			continue
		}
		state := store.state.Accounts[account.ID]
		if state.Windows == nil {
			state.Windows = make(map[int64]usageWindowHistory)
		}
		var lowUntil, recoveredUntil int64
		reset := usageAlert{Kind: usageAlertReset, Account: account.ID}
		resetCount := 0
		remind := resetReminderEnabled(store.state.ResetReminder, account.Active)
		remaining := 100
		for _, window := range []*codexusage.RateLimitWindow{rate.Primary, rate.Secondary} {
			if window == nil {
				continue
			}
			remaining = min(remaining, 100-window.UsedPercent)
			if trackResets {
				notice, cycle, recorded := state.observeQuotaReset(window, usage.FetchedAt, now, store.state.ResetReminderSince, remind)
				changed = changed || recorded
				if cycle > 0 && (resetCount == 0 || reset.Windows[0].Minutes != notice.Minutes) {
					reset.Windows[resetCount] = notice
					reset.Cycle = max(reset.Cycle, cycle)
					resetCount++
				}
			}
			if window.WindowDurationMins == nil || *window.WindowDurationMins <= 0 ||
				window.ResetsAt == nil || *window.ResetsAt <= now.Unix() {
				continue
			}
			minutes := *window.WindowDurationMins
			history := state.Windows[minutes]
			next, events, recorded := history.record(*window.ResetsAt, usageSample{At: usage.FetchedAt, Used: window.UsedPercent},
				store.state.Alerts && account.Active)
			if recorded {
				changed = true
				state.Windows[minutes] = next
				if events.low {
					lowUntil = max(lowUntil, *window.ResetsAt)
				}
				if events.recovered && state.ResetWindows[minutes].Announced != history.ResetAt {
					recoveredUntil = max(recoveredUntil, *window.ResetsAt)
				}
			}
		}
		if resetCount > 0 {
			reset.Alias = notificationAlias(account.Alias)
			reset.Until = time.Unix(reset.Cycle, 0).Add(resetReminderMaxAge).Unix()
			alerts = append(alerts, reset)
		}
		if store.state.Alerts {
			if lowUntil > 0 {
				alerts = append(alerts, usageAlert{Kind: usageAlertLow, Account: account.ID, Until: lowUntil})
			} else if resetCount == 0 && recoveredUntil > 0 && !account.Active && !store.state.Excluded[account.ID] &&
				!rate.Blocked() && remaining >= readyUsageRemaining {
				alerts = append(alerts, usageAlert{Kind: usageAlertRecovered, Account: account.ID, Until: recoveredUntil})
			}
			if expiry := state.queueCreditExpiry(usage.RateLimits.RateLimitResetCredits, now); expiry > 0 {
				alerts = append(alerts, usageAlert{Kind: usageAlertCredit, Account: account.ID, Until: expiry})
				changed = true
			}
		}
		store.state.Accounts[account.ID] = state
	}
	if len(alerts) > 0 {
		store.state.Pending = append(store.state.Pending, alerts...)
	}
	store.dirty = store.dirty || changed
	if store.dirty {
		if err := store.save(); err != nil {
			log.Printf("save usage tools history: %v", err)
		}
	}
	return alerts
}

type usageWindowEvents struct {
	low, recovered bool
}

func (history usageWindowHistory) record(reset int64, sample usageSample, notifyLow bool) (usageWindowHistory, usageWindowEvents, bool) {
	var events usageWindowEvents
	if sample.Used < 0 || sample.Used > 100 {
		return history, events, false
	}
	if len(history.Samples) > 0 {
		last := history.Samples[len(history.Samples)-1]
		if !sample.At.After(last.At) {
			return history, events, false
		}
		if reset != history.ResetAt {
			events.recovered = reset > history.ResetAt && sample.At.Unix() >= history.ResetAt &&
				100-last.Used <= lowUsageRemaining && 100-sample.Used >= readyUsageRemaining
			history = usageWindowHistory{}
		} else {
			events.low = notifyLow && !history.LowQueued && 100-last.Used > lowUsageRemaining && 100-sample.Used <= lowUsageRemaining
			history.LowQueued = history.LowQueued || events.low
			if sample.Used < last.Used {
				history.Samples = nil
			}
		}
	}
	history.ResetAt = reset
	history.Samples = append(history.Samples, sample)
	for history.Samples[0].At.Before(sample.At.Add(-6 * time.Hour)) {
		history.Samples = history.Samples[1:]
	}
	// A short rolling series smooths percentage rounding without keeping a usage log.
	if len(history.Samples) > 6 {
		history.Samples = history.Samples[len(history.Samples)-6:]
	}
	return history, events, true
}

func (history usageWindowHistory) pace(minutes int64) (UsagePace, bool) {
	if len(history.Samples) < 3 {
		return UsagePace{}, false
	}
	first, last := history.Samples[0], history.Samples[len(history.Samples)-1]
	elapsed := last.At.Sub(first.At)
	if elapsed < 20*time.Minute || last.Used <= first.Used || last.Used >= 100 {
		return UsagePace{}, false
	}
	rate := float64(last.Used-first.Used) / elapsed.Hours()
	pace := UsagePace{Minutes: minutes, ResetsAt: history.ResetAt, UsedPerHour: rate}
	exhaustsAt := last.At.Unix() + int64(3600*float64(100-last.Used)/rate)
	if exhaustsAt < history.ResetAt {
		pace.ExhaustsAt = exhaustsAt
	}
	return pace, true
}

func (state *usageReading) queueCreditExpiry(summary *codexusage.RateLimitResetCreditsSummary, now time.Time) int64 {
	if summary == nil || summary.AvailableCount == 0 {
		return 0
	}
	if state.CreditsQueued == nil {
		state.CreditsQueued = make(map[int64]bool)
	}
	for expiry := range state.CreditsQueued {
		if expiry <= now.Unix() {
			delete(state.CreditsQueued, expiry)
		}
	}
	var latest int64
	for _, credit := range summary.Credits {
		if !strings.EqualFold(credit.Status, "available") || credit.ExpiresAt == nil {
			continue
		}
		expiry := *credit.ExpiresAt
		if expiry > now.Unix() && expiry <= now.Add(creditNoticeLead).Unix() && !state.CreditsQueued[expiry] {
			state.CreditsQueued[expiry] = true
			latest = max(latest, expiry)
		}
	}
	return latest
}

func (service *DesktopService) UsageTools() UsageToolsView {
	view := service.usageTools.view()
	view.Shortcut = service.app.GlobalShortcut.IsRegistered(quickSwitchBinding)
	return view
}

func (service *DesktopService) SetUsageExcluded(id string, excluded bool) error {
	view, err := service.options.DesktopDashboard()
	if err != nil {
		return err
	}
	for _, account := range view.Accounts {
		if account.ID == id {
			return service.usageTools.setExcluded(id, excluded)
		}
	}
	return errors.New("account no longer exists")
}
