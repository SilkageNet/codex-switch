//go:build windows

package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
	"unsafe"

	"git.sr.ht/~jackmordaunt/go-toast/v2/wintoast"
	"github.com/go-ole/go-ole"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

func TestWindowsUsageNotificationActivation(t *testing.T) {
	if os.Getenv("CODEX_SWITCH_WINDOWS_SMOKE") != "1" {
		t.Skip("enable on a Windows test account")
	}
	name := fmt.Sprintf("Codex Switch notification test %d", os.Getpid())
	appKey := notifications.ToastRegistryPath + name
	t.Cleanup(func() {
		key, err := registry.OpenKey(registry.CURRENT_USER, appKey, registry.QUERY_VALUE)
		if err == nil {
			guid, _, _ := key.GetStringValue(notifications.ToastRegistryGuidKey)
			_ = key.Close()
			if guid != "" {
				class := `Software\Classes\CLSID\` + guid
				_ = registry.DeleteKey(registry.CURRENT_USER, class+`\LocalServer32`)
				_ = registry.DeleteKey(registry.CURRENT_USER, class)
			}
		}
		_ = registry.DeleteKey(registry.CURRENT_USER, appKey)
	})
	app := application.New(application.Options{Name: name})
	service := &DesktopService{
		app: app, usageTools: loadUsageTools(filepath.Join(t.TempDir(), "usage.json")),
		notifications: notifications.New(), alertWake: make(chan struct{}, 1),
		executeNotification: newNotificationExecutor(t.Context()),
	}
	clicked := make(chan string, 1)
	service.notifications.OnNotificationResponse(func(result notifications.NotificationResult) {
		select {
		case clicked <- usageNotificationAccount(result):
		default:
		}
	})
	if err := service.SetUsageAlerts(true); err != nil {
		t.Fatalf("enable Windows quota alerts: %v", err)
	}
	if !service.usageTools.view().Alerts {
		t.Fatal("Windows quota alerts were not enabled")
	}

	const account = "synthetic-backup"
	if os.Getenv("CODEX_SWITCH_WINDOWS_CLICK_TOAST") == "1" {
		// Interactive Windows smoke test. Click the actual toast to continue.
		if err := service.sendUsageAlert(usageAlert{
			Kind: usageAlertRecovered, Account: account, Until: time.Now().Add(time.Hour).Unix(),
		}); err != nil {
			t.Fatalf("send Windows toast: %v", err)
		}
	} else {
		// Headless CI exercises the native COM handler with the same activation
		// payload the Windows shell passes when the notification is clicked.
		payload, err := json.Marshal(notifications.NotificationPayload{
			Action:  notifications.DefaultActionIdentifier,
			Options: notifications.NotificationOptions{Data: map[string]interface{}{"accountId": account}},
		})
		if err != nil {
			t.Fatal(err)
		}
		encoded := base64.StdEncoding.EncodeToString(payload)
		if err := service.executeNotification(func() error {
			object, err := ole.CreateInstance(wintoast.GUID_ImplNotificationActivationCallback, wintoast.IID_INotificationActivationCallback)
			if err != nil {
				return err
			}
			defer object.Release()
			target := (*wintoast.INotificationActivationCallback)(unsafe.Pointer(object))
			appID, err := windows.UTF16PtrFromString(name)
			if err != nil {
				return err
			}
			args, err := windows.UTF16PtrFromString(encoded)
			if err != nil {
				return err
			}
			hr, _, _ := syscall.SyscallN(target.VTable.Activate, uintptr(unsafe.Pointer(target)),
				uintptr(unsafe.Pointer(appID)), uintptr(unsafe.Pointer(args)), 0, 0)
			if int32(hr) < 0 {
				return ole.NewError(hr)
			}
			return nil
		}); err != nil {
			t.Fatalf("activate Windows quota toast: %v", err)
		}
	}
	select {
	case got := <-clicked:
		if got != account {
			t.Fatalf("notification opens %q, want %q", got, account)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("Windows activation did not reach the account router")
	}
}
