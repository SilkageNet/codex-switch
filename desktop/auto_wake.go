package main

import (
	"encoding/json"
	"errors"
	"os"
	"sync"
	"time"

	"github.com/SilkageNet/codex-switch/internal/atomicfile"
	"github.com/SilkageNet/codex-switch/internal/codexusage"
)

const resetEstimateSlack = 10 // seconds

type wakeWindow struct {
	Used     int   `json:"used"`
	ResetsAt int64 `json:"resetsAt,omitempty"`
}

type wakeReading struct {
	FetchedAt int64                `json:"fetchedAt"`
	Windows   map[int64]wakeWindow `json:"windows"`
	Blocked   bool                 `json:"-"`
	Partial   bool                 `json:"-"`
}

type wakeState struct {
	Enabled  bool                   `json:"enabled"`
	Readings map[string]wakeReading `json:"readings,omitempty"`
}

type autoWake struct {
	mu    sync.Mutex
	path  string
	state wakeState
}

func loadAutoWake(path string) (*autoWake, error) {
	store := &autoWake{path: path}
	raw, err := atomicfile.ReadLimited(path, 1<<20)
	if errors.Is(err, os.ErrNotExist) {
		return store, nil
	}
	if err != nil {
		return store, err
	}
	var state wakeState
	if err := json.Unmarshal(raw, &state); err != nil {
		return store, err
	}
	store.state = state
	return store, nil
}

func (store *autoWake) enabled() bool {
	store.mu.Lock()
	defer store.mu.Unlock()
	return store.state.Enabled
}

func (store *autoWake) setEnabled(enabled bool) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	if store.state.Enabled == enabled {
		return nil
	}
	// Start with a new baseline after opting in. Cached resets from when
	// Auto Wake was off never cause a request.
	return store.save(wakeState{Enabled: enabled})
}

func (store *autoWake) save(next wakeState) error {
	raw, err := json.Marshal(next)
	if err != nil {
		return err
	}
	if err := atomicfile.Write(store.path, raw, 0o600); err != nil {
		return err
	}
	store.state = next
	return nil
}

func newWakeReading(fetchedAt time.Time, limits *codexusage.RateLimits) wakeReading {
	reading := wakeReading{FetchedAt: fetchedAt.Unix(), Windows: make(map[int64]wakeWindow)}
	rate := (codexusage.Snapshot{RateLimits: limits}).MainRateLimit()
	if rate == nil {
		return reading
	}
	reading.Blocked = (rate.SpendControlReached != nil && *rate.SpendControlReached) ||
		(rate.RateLimitReachedType != nil && *rate.RateLimitReachedType != "") ||
		(rate.IndividualLimit != nil && rate.IndividualLimit.RemainingPercent <= 0)
	for _, window := range []*codexusage.RateLimitWindow{rate.Primary, rate.Secondary} {
		if window == nil {
			continue
		}
		reading.Blocked = reading.Blocked || window.UsedPercent >= 100
		if window.WindowDurationMins == nil || *window.WindowDurationMins <= 0 || window.UsedPercent < 0 || window.UsedPercent > 100 {
			reading.Partial = true
			continue
		}
		value := wakeWindow{Used: window.UsedPercent}
		if window.ResetsAt != nil {
			value.ResetsAt = *window.ResetsAt
		}
		minutes := *window.WindowDurationMins
		if _, duplicate := reading.Windows[minutes]; duplicate {
			reading.Partial = true
			continue
		}
		reading.Windows[minutes] = value
	}
	return reading
}

// A deadline about one full window ahead can be an estimate from the server.
// A newly started window can look the same on a single read if usage rounds to
// zero. Auto Wake confirms that an estimated deadline actually moves first.
func (window wakeWindow) possiblyIdle(at, minutes int64) bool {
	if window.Used != 0 {
		return false
	}
	if window.ResetsAt <= at {
		return true
	}
	delta := window.ResetsAt - at - minutes*60
	return delta >= -resetEstimateSlack && delta <= resetEstimateSlack
}

func (reading wakeReading) wakeNotNeeded(now int64) bool {
	if reading.Partial || len(reading.Windows) == 0 {
		return false
	}
	for minutes, window := range reading.Windows {
		// A fixed countdown still in progress is evidence that the
		// window started, even when a small request rounds down to 0%.
		if window.ResetsAt <= now ||
			(window.Used == 0 && window.ResetsAt-reading.FetchedAt >= minutes*60-resetEstimateSlack) {
			return false
		}
	}
	return true
}

func (store *autoWake) observe(id string, current wakeReading) ([]int64, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	previous := store.state.Readings[id]
	if !store.state.Enabled || current.Partial || len(current.Windows) == 0 || current.FetchedAt <= previous.FetchedAt {
		return nil, nil
	}

	var due []int64
	for minutes, window := range current.Windows {
		old, known := previous.Windows[minutes]
		wasRunning := known && (old.Used > 0 ||
			(old.ResetsAt > previous.FetchedAt && !old.possiblyIdle(previous.FetchedAt, minutes) && old.ResetsAt <= current.FetchedAt))
		if wasRunning && window.possiblyIdle(current.FetchedAt, minutes) && !current.Blocked {
			due = append(due, minutes)
		}
	}
	next := wakeState{Enabled: true, Readings: make(map[string]wakeReading, len(store.state.Readings)+1)}
	for profile, reading := range store.state.Readings {
		next.Readings[profile] = reading
	}
	next.Readings[id] = current
	// Commit the observed transition before attempting any request to ensure
	// it cannot be replayed on failure or after the app restarts.
	if err := store.save(next); err != nil {
		return nil, err
	}
	return due, nil
}

func confirmedIdle(due []int64, before, after wakeReading) bool {
	if after.Blocked || after.Partial || after.FetchedAt <= before.FetchedAt {
		return false
	}
	for _, minutes := range due {
		first := before.Windows[minutes]
		last, found := after.Windows[minutes]
		if !found || !last.possiblyIdle(after.FetchedAt, minutes) {
			continue
		}
		if last.ResetsAt <= after.FetchedAt {
			return true
		}
		if first.ResetsAt > before.FetchedAt {
			elapsed := after.FetchedAt - before.FetchedAt
			shift := last.ResetsAt - first.ResetsAt
			if shift > 0 && shift >= elapsed-2 && shift <= elapsed+2 {
				return true
			}
		}
	}
	return false
}
