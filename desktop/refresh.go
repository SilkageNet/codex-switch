package main

import (
	"context"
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
	view, err := service.options.DesktopDashboard()
	if err != nil || view.CodexBinary == "" || view.CacheError != "" {
		return
	}
	now := time.Now()
	for _, account := range view.Accounts {
		if usage := account.Usage; usage != nil && !usageRefreshDue(now, usage.FetchedAt, usage.ErrorAt) {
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
		updated, err := service.options.DesktopRefreshInBackground(ctx, account.ID)
		service.mutating.Unlock()
		if err == nil && ctx.Err() == nil {
			service.updateTray(updated)
			notify()
		}
	}
}

func usageRefreshDue(now, fetchedAt, errorAt time.Time) bool {
	if errorAt.After(fetchedAt) {
		fetchedAt = errorAt
	}
	return now.Sub(fetchedAt) >= core.DesktopRefreshInterval
}
