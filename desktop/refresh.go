package main

import (
	"context"
	"errors"
	"log"
	"os"
	"strconv"
	"strings"
	"time"

	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/SilkageNet/codex-switch/internal/atomicfile"
)

const backgroundAccountGap = 3 * time.Second

func validRefreshMinutes(minutes int) bool {
	switch minutes {
	case 5, 15, 30, 60:
		return true
	default:
		return false
	}
}

func loadRefreshMinutes(path string) int {
	raw, err := atomicfile.ReadLimited(path, 32)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		log.Printf("load refresh interval: %v", err)
	}
	minutes, err := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err == nil && validRefreshMinutes(minutes) {
		return minutes
	}
	return int(core.DesktopRefreshInterval / time.Minute)
}

func (service *DesktopService) RefreshMinutes() int {
	return int(service.refreshMins.Load())
}

func (service *DesktopService) refreshInterval() time.Duration {
	if minutes := service.RefreshMinutes(); minutes > 0 {
		return time.Duration(minutes) * time.Minute
	}
	return core.DesktopRefreshInterval
}

func (service *DesktopService) SetRefreshMinutes(minutes int) error {
	if !validRefreshMinutes(minutes) {
		return errors.New("unsupported background refresh interval")
	}
	service.preferenceMu.Lock()
	defer service.preferenceMu.Unlock()
	if minutes == service.RefreshMinutes() {
		return nil
	}
	if err := atomicfile.Write(service.refreshPath, []byte(strconv.Itoa(minutes)+"\n"), 0o600); err != nil {
		return err
	}
	service.refreshMins.Store(int32(minutes))
	service.signalRefresh()
	return nil
}

func (service *DesktopService) signalRefresh() {
	select {
	case service.refreshChange <- struct{}{}:
	default:
	}
}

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
		var wakeTimer *time.Timer
		var wakeTick <-chan time.Time
		if delay := service.nextWakeRefresh(time.Now()); delay > 0 {
			wakeTimer = time.NewTimer(delay)
			wakeTick = wakeTimer.C
		}
		select {
		case <-ctx.Done():
		case <-ticks.C:
		case <-service.refreshChange:
		case <-wakeTick:
		}
		if wakeTimer != nil {
			wakeTimer.Stop()
		}
		if ctx.Err() != nil {
			return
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
		refresh := usage == nil || usageRefreshDue(now, usage.FetchedAt, usage.ErrorAt, service.refreshInterval())
		lastAttempt := time.Time{}
		if usage != nil {
			lastAttempt = usage.FetchedAt
			if usage.ErrorAt.After(lastAttempt) {
				lastAttempt = usage.ErrorAt
			}
		}
		probe := !refresh && service.usageTools.resetProbe(account.ID, account.Active, now, lastAttempt, false)
		confirmWake := account.WakePending && service.wakeRefreshDue(account.ID, now, false)
		if !refresh && !probe && !confirmWake && !service.autoWake.enabled() {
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
		if probe {
			refresh = service.usageTools.resetProbe(account.ID, account.Active, now, lastAttempt, true)
		}
		if confirmWake {
			confirmWake = service.wakeRefreshDue(account.ID, time.Now(), true)
		}
		queried := service.refreshAndMaybeWake(ctx, view, account.ID, refresh, confirmWake, notify)
		service.mutating.Unlock()
		if queried {
			// Leave foreground actions free to run between background accounts.
			select {
			case <-ctx.Done():
				return
			case <-time.After(backgroundAccountGap):
			}
		}
	}
}

func (service *DesktopService) refreshAndMaybeWake(ctx context.Context, view core.Dashboard, id string, refresh, confirmWake bool, notify func()) bool {
	if refresh || confirmWake {
		updated, err := service.options.DesktopRefreshInBackground(ctx, id)
		if err != nil || ctx.Err() != nil {
			if confirmWake && ctx.Err() == nil {
				notify()
			}
			return true
		}
		view = updated
		_, _ = service.dashboardResult(view, nil)
		notify()
		if confirmWake {
			service.recordWakeObservation(view, id)
			return true
		}
	}
	if !service.autoWake.enabled() || ctx.Err() != nil || service.wakeRefreshPending(id, time.Now(), time.Time{}) {
		return refresh
	}
	candidate := wakeReadingFrom(view, id)
	due, err := service.autoWake.observe(id, candidate)
	if err != nil {
		log.Printf("record auto wake observation: %v", err)
	}
	if len(due) == 0 {
		return refresh
	}
	// A fresh read can catch a user request that has already started the
	// new window or confirm that the server deadline is still provisional.
	rechecked, err := service.options.DesktopRefreshInBackground(ctx, id)
	if err != nil || ctx.Err() != nil {
		return true
	}
	_, _ = service.dashboardResult(rechecked, nil)
	notify()
	if !confirmedIdle(due, candidate, wakeReadingFrom(rechecked, id)) || !service.autoWake.enabled() || ctx.Err() != nil {
		return true
	}
	if _, err := service.wakeAccount(ctx, id); err != nil {
		log.Printf("auto wake: %v", err)
		_, _ = service.Dashboard()
	}
	notify()
	return true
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

func usageRefreshDue(now, fetchedAt, errorAt time.Time, interval time.Duration) bool {
	if errorAt.After(fetchedAt) {
		fetchedAt = errorAt
	}
	return now.Sub(fetchedAt) >= interval
}
