package main

import (
	"context"
	"log"
	"time"

	core "github.com/SilkageNet/codex-switch/internal/app"
)

func (service *DesktopService) refreshInBackground(ctx context.Context, notify func()) {
	startup := time.NewTimer(5 * time.Second)
	defer startup.Stop()
	select {
	case <-ctx.Done():
		return
	case <-startup.C:
	}
	ticks := time.NewTicker(time.Minute)
	defer ticks.Stop()
	for {
		service.refreshDueAccounts(ctx, notify)
		select {
		case <-ctx.Done():
			return
		case <-ticks.C:
		}
	}
}

func (service *DesktopService) refreshDueAccounts(ctx context.Context, notify func()) {
	view, err := service.Dashboard()
	if err != nil || view.CodexBinary == "" || view.CacheError != "" {
		return
	}
	now := time.Now()
	for _, account := range view.Accounts {
		usage := account.Usage
		refresh := usage == nil || usageRefreshDue(now, usage.FetchedAt, usage.ErrorAt)
		if !refresh && !service.autoWake.enabled() {
			continue
		}
		if ctx.Err() != nil || !service.foreground.TryLock() {
			return
		}
		locked := service.mutating.TryLock()
		service.foreground.Unlock()
		if !locked {
			return
		}
		service.refreshAndMaybeWake(ctx, view, account.ID, refresh, notify)
		service.mutating.Unlock()
	}
}

func (service *DesktopService) refreshAndMaybeWake(ctx context.Context, view core.Dashboard, id string, refresh bool, notify func()) {
	if refresh {
		updated, err := service.options.DesktopRefreshInBackground(ctx, id)
		if err != nil || ctx.Err() != nil {
			return
		}
		view = updated
		service.updateTray(view)
		notify()
	}
	if !service.autoWake.enabled() || ctx.Err() != nil {
		return
	}
	candidate := wakeReadingFrom(view, id)
	due, err := service.autoWake.observe(id, candidate)
	if err != nil {
		log.Printf("record auto wake observation: %v", err)
	}
	if len(due) == 0 {
		return
	}
	// A fresh read can catch a user request that has already started the
	// new window or confirm that the server deadline is still provisional.
	rechecked, err := service.options.DesktopRefreshInBackground(ctx, id)
	if err != nil || ctx.Err() != nil {
		return
	}
	service.updateTray(rechecked)
	notify()
	if !confirmedIdle(due, candidate, wakeReadingFrom(rechecked, id)) || !service.autoWake.enabled() || ctx.Err() != nil {
		return
	}
	result, err := service.options.DesktopWake(ctx, id)
	if err != nil {
		log.Printf("auto wake: %v", err)
		_, _ = service.Dashboard()
	} else {
		service.updateTray(result)
		// Acknowledge any new started window promptly. A request used to
		// start a window often still rounds to zero percent used.
		if _, err := service.autoWake.observe(id, wakeReadingFrom(result, id)); err != nil {
			log.Printf("record auto wake result: %v", err)
		}
	}
	notify()
}

func wakeReadingFrom(view core.Dashboard, id string) wakeReading {
	for _, account := range view.Accounts {
		if account.ID == id {
			if usage := account.Usage; usage != nil && usage.Status == "fresh" && usage.Error == "" {
				return newWakeReading(usage.FetchedAt, usage.RateLimits)
			}
			break
		}
	}
	return wakeReading{}
}

func usageRefreshDue(now, fetchedAt, errorAt time.Time) bool {
	if errorAt.After(fetchedAt) {
		fetchedAt = errorAt
	}
	return now.Sub(fetchedAt) >= core.DesktopRefreshInterval
}
