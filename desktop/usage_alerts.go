package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"time"
)

type usageAlertKind string

const (
	usageAlertLow    usageAlertKind = "low"
	usageAlertCredit usageAlertKind = "credit"
	usageAlertReset  usageAlertKind = "reset"
)

type usageAlert struct {
	Kind    usageAlertKind       `json:"kind"`
	Account string               `json:"account"`
	Until   int64                `json:"until"`
	Cycle   int64                `json:"cycle,omitempty"`
	Alias   string               `json:"alias,omitempty"`
	Windows [2]resetWindowNotice `json:"windows,omitzero"`
}

func (alert usageAlert) id() string {
	if alert.Kind == usageAlertReset {
		return fmt.Sprintf("codex-switch-reset-%s-%d-%d", alert.Account, alert.Cycle, alert.Windows[0].Minutes)
	}
	return fmt.Sprintf("codex-switch-%s-%s-%d", alert.Kind, alert.Account, alert.Until)
}

func (store *usageTools) pending(now time.Time) ([]usageAlert, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	count := len(store.state.Pending)
	store.state.Pending = slices.DeleteFunc(store.state.Pending, func(alert usageAlert) bool {
		if alert.Until <= now.Unix() {
			return true
		}
		switch alert.Kind {
		case usageAlertReset:
			return !resetReminderEnabled(store.state.ResetReminder, true)
		case usageAlertLow, usageAlertCredit:
			return !store.state.Alerts
		default:
			return true
		}
	})
	store.dirty = store.dirty || len(store.state.Pending) != count
	if store.dirty {
		// Persist the event and its observation before any native delivery.
		if err := store.save(); err != nil {
			return nil, err
		}
	}
	return slices.Clone(store.state.Pending), nil
}

func (store *usageTools) acknowledge(alert usageAlert) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	store.state.Pending = slices.DeleteFunc(store.state.Pending, func(pending usageAlert) bool {
		return pending == alert
	})
	store.dirty = true
	// Keep the in-process acknowledgment if this write fails. The next
	// delivery pass retries the write before performing any more sends.
	return store.save()
}

func (store *usageTools) deliver(ctx context.Context, now func() time.Time, send func(usageAlert) error) error {
	pending, err := store.pending(now())
	if err != nil {
		return err
	}
	var failures []error
	for _, alert := range pending {
		if ctx.Err() != nil {
			break
		}
		store.mu.Lock()
		queued := slices.Contains(store.state.Pending, alert)
		store.mu.Unlock()
		if !queued || alert.Until <= now().Unix() {
			continue
		}
		if err := send(alert); err != nil {
			failures = append(failures, err)
			continue
		}
		if err := store.acknowledge(alert); err != nil {
			failures = append(failures, err)
			break
		}
	}
	return errors.Join(failures...)
}

func (service *DesktopService) wakeUsageAlerts() {
	select {
	case service.alertWake <- struct{}{}:
	default:
	}
}

func (service *DesktopService) runUsageAlerts(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for ctx.Err() == nil {
		if err := service.usageTools.deliver(ctx, time.Now, service.sendUsageAlert); err != nil && ctx.Err() == nil {
			log.Printf("deliver usage notifications: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-service.alertWake:
		}
	}
}
