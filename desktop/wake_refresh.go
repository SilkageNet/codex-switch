package main

import (
	"context"
	"errors"
	"log"
	"time"

	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/SilkageNet/codex-switch/internal/codexusage"
)

const (
	wakeRefreshDelay = 15 * time.Second
	wakeRefreshGrace = 2 * time.Minute
)

func (service *DesktopService) wakeAccount(ctx context.Context, id string) (core.Dashboard, error) {
	if service.wakeRefreshPending(id, time.Now(), time.Time{}) {
		return core.Dashboard{}, errors.New("the last wake request is still being checked")
	}
	view, err := service.options.DesktopWake(ctx, id)
	if errors.Is(err, codexusage.ErrWakeVerification) {
		service.scheduleWakeRefresh(id, time.Now())
		return service.Dashboard()
	}
	if err != nil {
		return view, err
	}
	service.recordWakeResult(view, id)
	return service.dashboardResult(view, nil)
}

func (service *DesktopService) recordWakeResult(view core.Dashboard, id string) {
	reading := service.recordWakeObservation(view, id)
	now := time.Now()
	if reading.FetchedAt != 0 && !reading.wakeNotNeeded(now.Unix()) {
		service.scheduleWakeRefresh(id, now)
	}
}

func (service *DesktopService) scheduleWakeRefresh(id string, now time.Time) {
	service.wakeRefreshMu.Lock()
	if service.wakeRefreshes == nil {
		service.wakeRefreshes = make(map[string]time.Time)
	}
	service.wakeRefreshes[id] = now.Add(wakeRefreshDelay)
	service.wakeRefreshMu.Unlock()
	service.signalRefresh()
}

func (service *DesktopService) recordWakeObservation(view core.Dashboard, id string) wakeReading {
	reading := wakeReadingFrom(view, id)
	// A manual or automatic wake has already made its request. Saving this
	// reading prevents the auto-wake worker from acting on the same window.
	if _, err := service.autoWake.observe(id, reading); err != nil {
		log.Printf("record wake result: %v", err)
	}
	return reading
}

func (service *DesktopService) wakeRefreshPending(id string, now, confirmedAt time.Time) bool {
	service.wakeRefreshMu.Lock()
	defer service.wakeRefreshMu.Unlock()
	due, pending := service.wakeRefreshes[id]
	if pending && (!confirmedAt.Before(due.Add(-wakeRefreshDelay)) || !now.Before(due.Add(wakeRefreshGrace))) {
		delete(service.wakeRefreshes, id)
		return false
	}
	return pending
}

// The worker consumes the pending check only after taking the account locks.
func (service *DesktopService) wakeRefreshDue(id string, now time.Time, claim bool) bool {
	service.wakeRefreshMu.Lock()
	defer service.wakeRefreshMu.Unlock()
	due, pending := service.wakeRefreshes[id]
	if !pending || now.Before(due) || !now.Before(due.Add(wakeRefreshGrace)) {
		return false
	}
	if claim {
		delete(service.wakeRefreshes, id)
	}
	return true
}

func (service *DesktopService) nextWakeRefresh(now time.Time) time.Duration {
	service.wakeRefreshMu.Lock()
	defer service.wakeRefreshMu.Unlock()
	var wait time.Duration
	for id, due := range service.wakeRefreshes {
		if !now.Before(due.Add(wakeRefreshGrace)) {
			delete(service.wakeRefreshes, id)
			continue
		}
		delay := due.Sub(now)
		if delay <= 0 {
			// A foreground operation may have kept the account lock busy.
			delay = backgroundAccountGap
		}
		if wait == 0 || delay < wait {
			wait = delay
		}
	}
	return wait
}
