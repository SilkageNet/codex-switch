package main

import (
	"path/filepath"
	"testing"
)

const weekly = int64(10080)
const fiveHours = int64(300)

func TestAutoWakeTracksOneAttemptAcrossRestarts(t *testing.T) {
	path := filepath.Join(t.TempDir(), "wake.json")
	store, err := loadAutoWake(path)
	if err != nil || store.enabled() {
		t.Fatalf("new auto wake store: %v, enabled %t", err, store.enabled())
	}
	observe := func(read wakeReading, want int) {
		t.Helper()
		due, err := store.observe("profile", read)
		if err != nil || len(due) != want {
			t.Fatalf("observe %+v: got %v, %v, want %d windows", read, due, err, want)
		}
	}
	observe(wakeReading{FetchedAt: 120, Windows: map[int64]wakeWindow{weekly: {Used: 0}}}, 0)
	if err := store.setEnabled(true); err != nil {
		t.Fatal(err)
	}
	observe(wakeReading{FetchedAt: 130, Windows: map[int64]wakeWindow{weekly: {Used: 0}}}, 0)
	observe(wakeReading{FetchedAt: 250, Windows: map[int64]wakeWindow{
		weekly: {Used: 42, ResetsAt: 300}, fiveHours: {Used: 10, ResetsAt: 290},
	}}, 0)
	reset := wakeReading{FetchedAt: 310, Windows: map[int64]wakeWindow{
		weekly: {Used: 0}, fiveHours: {Used: 0, ResetsAt: 290},
	}}
	incomplete := reset
	incomplete.Partial = true
	observe(incomplete, 0)
	observe(reset, 2)
	store, err = loadAutoWake(path)
	if err != nil || !store.enabled() {
		t.Fatalf("restore auto wake: %v", err)
	}
	observe(reset, 0)
	observe(wakeReading{FetchedAt: 320, Windows: reset.Windows}, 0)

	if err := store.setEnabled(false); err != nil {
		t.Fatal(err)
	}
	observe(wakeReading{FetchedAt: 350, Windows: map[int64]wakeWindow{weekly: {Used: 0}}}, 0)
}

func TestAutoWakeRejectsActiveAndBlockedWindows(t *testing.T) {
	at := int64(1000)
	due := []int64{weekly}
	estimate := at + weekly*60
	before := wakeReading{FetchedAt: at, Windows: map[int64]wakeWindow{weekly: {ResetsAt: estimate}}}
	for _, test := range []struct {
		name    string
		window  wakeWindow
		blocked bool
		partial bool
		want    bool
	}{
		{name: "unchanged deadline is inconclusive", window: wakeWindow{ResetsAt: estimate}},
		{name: "rolling estimate remains idle", window: wakeWindow{ResetsAt: estimate + 5}, want: true},
		{name: "no scheduled deadline", window: wakeWindow{}, want: true},
		{name: "deadline from the previous window", window: wakeWindow{ResetsAt: at - 5}, want: true},
		{name: "use already started the window", window: wakeWindow{Used: 1, ResetsAt: estimate + 5}},
		{name: "another limit blocks included usage", window: wakeWindow{}, blocked: true},
		{name: "incomplete confirmation", window: wakeWindow{}, partial: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			after := wakeReading{FetchedAt: at + 5, Windows: map[int64]wakeWindow{weekly: test.window}, Blocked: test.blocked, Partial: test.partial}
			if got := confirmedIdle(due, before, after); got != test.want {
				t.Fatalf("confirmedIdle = %t, want %t", got, test.want)
			}
		})
	}
}

func TestWakeVisibilityRequiresAConfirmedRunningWindow(t *testing.T) {
	const at = int64(1000)
	const running = at + 3600
	for _, test := range []struct {
		name    string
		windows map[int64]wakeWindow
		partial bool
		hide    bool
	}{
		{name: "no data"},
		{name: "running with usage", windows: map[int64]wakeWindow{weekly: {Used: 5, ResetsAt: running}}, hide: true},
		{name: "running with rounded zero", windows: map[int64]wakeWindow{weekly: {ResetsAt: running}}, hide: true},
		{name: "previous deadline passed", windows: map[int64]wakeWindow{weekly: {Used: 5, ResetsAt: at + 20}}},
		{name: "provisional week", windows: map[int64]wakeWindow{weekly: {ResetsAt: at + weekly*60}}},
		{name: "primary running but secondary idle", windows: map[int64]wakeWindow{
			weekly: {Used: 5, ResetsAt: running}, fiveHours: {},
		}},
		{name: "partial reading", windows: map[int64]wakeWindow{weekly: {Used: 5, ResetsAt: running}}, partial: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			reading := wakeReading{FetchedAt: at, Windows: test.windows, Partial: test.partial}
			if got := reading.wakeNotNeeded(at + 30); got != test.hide {
				t.Fatalf("wakeNotNeeded = %t, want %t", got, test.hide)
			}
		})
	}
}
