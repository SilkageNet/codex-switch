package app

import (
	"strings"
	"testing"
	"time"

	"github.com/SilkageNet/codex-switch/internal/codexusage"
)

func TestDesktopTrayStatusUsesTightestActiveQuota(t *testing.T) {
	now := time.Date(2026, 12, 2, 8, 0, 0, 0, time.UTC)
	week := int64(10080)
	hours := int64(300)
	usage := &usageView{FetchedAt: now, RateLimits: &codexusage.RateLimits{RateLimits: codexusage.RateLimitSnapshot{
		Primary:   &codexusage.RateLimitWindow{UsedPercent: 20, WindowDurationMins: &hours},
		Secondary: &codexusage.RateLimitWindow{UsedPercent: 74, WindowDurationMins: &week},
	}}}
	view := Dashboard{Accounts: []accountView{
		{Alias: "other", Usage: usage},
		{Alias: "current", Active: true, Usage: usage},
	}}
	status := view.TrayStatus(true, now, DesktopRefreshInterval)
	if !status.Available || status.Remaining != 26 || status.Label != "7天 26%" || !strings.Contains(status.Tooltip, "current") {
		t.Fatalf("unexpected active tray status: %+v", status)
	}
	usage.RateLimits.RateLimits.Secondary.UsedPercent = 100
	status = view.TrayStatus(false, now.Add(18*time.Minute), DesktopRefreshInterval)
	if !status.Available || status.Label != "7d 0%" || !strings.Contains(status.Tooltip, "Previous reading") {
		t.Fatalf("unexpected exhausted tray status: %+v", status)
	}
	view.Accounts[1].Active = false
	status = view.TrayStatus(false, now, DesktopRefreshInterval)
	if status.Available || status.Label != "" || status.Tooltip != "Codex Switch" {
		t.Fatalf("inactive accounts must not supply tray quota: %+v", status)
	}
}
