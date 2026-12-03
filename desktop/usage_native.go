package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"image/png"
	"log"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/SilkageNet/codex-switch/internal/atomicfile"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

func (service *DesktopService) startUsageNotifications() error {
	service.alertsMu.Lock()
	defer service.alertsMu.Unlock()
	if service.alertsStarted {
		return nil
	}
	if err := service.executeNotification(func() error {
		return service.notifications.ServiceStartup(context.Background(), application.ServiceOptions{})
	}); err != nil {
		return err
	}
	service.alertsStarted = true
	return nil
}

func (service *DesktopService) authorizeUsageNotifications() error {
	if err := service.startUsageNotifications(); err != nil {
		return err
	}
	service.nativePrompt.Store(true)
	defer service.nativePrompt.Store(false)
	return service.executeNotification(func() error {
		allowed, err := service.notifications.RequestNotificationAuthorization()
		if err != nil {
			return err
		}
		if !allowed {
			return errors.New("notification permission is disabled in your system settings")
		}
		return nil
	})
}

func (service *DesktopService) SetUsageAlerts(enabled bool) error {
	service.usagePreferenceMu.Lock()
	defer service.usagePreferenceMu.Unlock()
	if enabled {
		if err := service.authorizeUsageNotifications(); err != nil {
			return err
		}
	}
	if err := service.usageTools.setAlerts(enabled); err != nil {
		return err
	}
	if enabled {
		service.wakeUsageAlerts()
	}
	return nil
}

func (service *DesktopService) SetResetReminder(scope string) error {
	service.usagePreferenceMu.Lock()
	defer service.usagePreferenceMu.Unlock()
	if resetReminderEnabled(scope, true) {
		if err := service.authorizeUsageNotifications(); err != nil {
			return err
		}
	}
	return service.usageTools.setResetReminder(scope, time.Now())
}

func (service *DesktopService) sendUsageAlert(alert usageAlert) error {
	if err := service.startUsageNotifications(); err != nil {
		return err
	}
	options := usageNotificationOptions(alert, service.chinese.Load())
	return service.executeNotification(func() error {
		return service.notifications.SendNotification(options)
	})
}

func usageNotificationOptions(alert usageAlert, chinese bool) notifications.NotificationOptions {
	title, body := usageAlertText(alert, chinese)
	data := map[string]any{"accountId": alert.Account}
	if alert.Kind == usageAlertReset {
		var windows []string
		for _, window := range alert.Windows {
			if window.Minutes != 0 {
				windows = append(windows, strconv.FormatInt(window.Minutes, 10))
			}
		}
		data["resetWindows"] = strings.Join(windows, ",")
		data["resetAt"] = strconv.FormatInt(alert.Cycle, 10)
	}
	return notifications.NotificationOptions{
		ID: alert.id(), Title: title, Body: body, Data: data,
		Sound: &notifications.NotificationSound{Silent: true},
	}
}

func usageNotificationOpening(result notifications.NotificationResult) TrayOpening {
	if result.Error != nil || result.Response.ActionIdentifier != notifications.DefaultActionIdentifier {
		return TrayOpening{}
	}
	id, _ := result.Response.UserInfo["accountId"].(string)
	opening := TrayOpening{AccountID: id}
	if id == "" {
		return opening
	}
	cycle, _ := result.Response.UserInfo["resetAt"].(string)
	opening.ResetAt, _ = strconv.ParseInt(cycle, 10, 64)
	payload, _ := result.Response.UserInfo["resetWindows"].(string)
	for _, part := range strings.Split(payload, ",") {
		switch part {
		case "300":
			opening.ResetWindows = append(opening.ResetWindows, quotaResetShort)
		case "10080":
			opening.ResetWindows = append(opening.ResetWindows, quotaResetWeekly)
		}
	}
	return opening
}

func usageAlertText(alert usageAlert, chinese bool) (title, body string) {
	switch alert.Kind {
	case usageAlertReset:
		account := notificationAlias(alert.Alias)
		var windows []string
		for _, window := range alert.Windows {
			switch window.Minutes {
			case quotaResetShort:
				if chinese {
					windows = append(windows, fmt.Sprintf("5 小时剩余 %d%%", window.Remaining))
				} else {
					windows = append(windows, fmt.Sprintf("5-hour quota %d%% left", window.Remaining))
				}
			case quotaResetWeekly:
				if chinese {
					windows = append(windows, fmt.Sprintf("7 天剩余 %d%%", window.Remaining))
				} else {
					windows = append(windows, fmt.Sprintf("7-day quota %d%% left", window.Remaining))
				}
			}
		}
		if account != "" {
			windows = append([]string{account}, windows...)
		}
		if chinese {
			return "额度回来了 ✨", strings.Join(windows, " · ")
		}
		return "Your quota is back ✨", strings.Join(windows, " · ")
	case usageAlertLow:
		if chinese {
			return "Codex 额度偏低", "打开 Codex Switch 查看可接力的账号。"
		}
		return "Codex quota is low", "Open Codex Switch to check another account."
	case usageAlertRecovered:
		if chinese {
			return "备用账号额度已恢复", "打开 Codex Switch 查看剩余额度。"
		}
		return "Backup Codex quota is back", "Open Codex Switch to see the remaining quota."
	default:
		if chinese {
			return "Codex 重置券即将到期", "打开 Codex Switch 查看重置券详情。"
		}
		return "A Codex reset credit expires soon", "Open Codex Switch to check your reset credits."
	}
}

func (service *DesktopService) SetQuickSwitch(enabled bool) error {
	service.usagePreferenceMu.Lock()
	defer service.usagePreferenceMu.Unlock()
	old := service.app.GlobalShortcut.IsRegistered(quickSwitchBinding)
	if err := service.applyQuickSwitch(enabled); err != nil {
		return err
	}
	if err := service.usageTools.setShortcut(enabled); err != nil {
		if rollbackErr := service.applyQuickSwitch(old); rollbackErr != nil {
			log.Printf("restore quick switch shortcut: %v", rollbackErr)
		}
		return err
	}
	return nil
}

func (service *DesktopService) applyQuickSwitch(enabled bool) error {
	manager := service.app.GlobalShortcut
	if manager.IsRegistered(quickSwitchBinding) == enabled {
		return nil
	}
	if enabled {
		return manager.Register(quickSwitchBinding, service.openQuickSwitch)
	}
	return manager.Unregister(quickSwitchBinding)
}

func (service *DesktopService) SaveWeeklyCard(encoded string) (bool, error) {
	const maxEncodedBytes = 1 << 20
	if len(encoded) > maxEncodedBytes {
		return false, errors.New("weekly card image is too large")
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return false, errors.New("invalid weekly card image")
	}
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width != 720 || config.Height != 420 {
		return false, errors.New("invalid weekly card image")
	}
	service.nativePrompt.Store(true)
	defer service.nativePrompt.Store(false)
	path, err := service.app.Dialog.SaveFile().AttachToWindow(service.window).
		SetFilename("codex-switch-weekly.png").AddFilter("PNG", "*.png").PromptForSingleSelection()
	if err != nil || path == "" {
		return false, err
	}
	if !strings.EqualFold(filepath.Ext(path), ".png") {
		return false, errors.New("choose a filename ending in .png")
	}
	return true, atomicfile.Write(path, data, 0o600)
}
