package main

import (
	"context"
	"crypto/sha256"
	"embed"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	"github.com/SilkageNet/codex-switch/desktop/internal/branding"
	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/SilkageNet/codex-switch/internal/config"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed all:frontend/dist
var assets embed.FS

var version = "dev"

func init() {
	application.RegisterEvent[int]("tray-opened")
	application.RegisterEvent[application.Void]("usage-updated")
}

type DesktopService struct {
	options       core.Options
	foreground    sync.Mutex
	mutating      sync.Mutex
	updateTray    func(core.Dashboard)
	preferences   func(string)
	preferenceMu  sync.Mutex
	preferenceSeq int
	hideWindow    func()
	quitApp       func()
	trayAnchor    atomic.Int32
	autoWake      *autoWake
	refreshPath   string
	refreshMins   atomic.Int32
	refreshChange chan struct{}
}

func (service *DesktopService) TrayAnchor() int { return int(service.trayAnchor.Load()) }

func (service *DesktopService) HideHUD() { service.hideWindow() }

func (service *DesktopService) QuitApp() { service.quitApp() }

func (service *DesktopService) ApplyPreferences(language string, sequence int) {
	service.preferenceMu.Lock()
	defer service.preferenceMu.Unlock()
	if sequence <= service.preferenceSeq {
		return
	}
	service.preferenceSeq = sequence
	service.preferences(language)
}

func (service *DesktopService) Dashboard() (core.Dashboard, error) {
	view, err := service.options.DesktopDashboard()
	return service.dashboardResult(view, err)
}

func (service *DesktopService) Refresh(ctx context.Context, id string) (core.Dashboard, error) {
	var view core.Dashboard
	err := service.run(func() error {
		var err error
		view, err = service.options.DesktopRefresh(ctx, id)
		view, err = service.dashboardResult(view, err)
		return err
	})
	return view, err
}

func (service *DesktopService) Wake(ctx context.Context, id string) (core.Dashboard, error) {
	var view core.Dashboard
	err := service.run(func() error {
		var err error
		view, err = service.options.DesktopWake(ctx, id)
		view, err = service.dashboardResult(view, err)
		return err
	})
	return view, err
}

func (service *DesktopService) dashboardResult(view core.Dashboard, err error) (core.Dashboard, error) {
	if err != nil {
		return view, err
	}
	now := time.Now()
	interval := service.refreshInterval()
	for i := range view.Accounts {
		account := &view.Accounts[i]
		if usage := account.Usage; usage != nil && usage.Error == "" {
			readAge := now.Sub(usage.FetchedAt)
			if readAge >= 0 && readAge <= interval+2*time.Minute {
				account.WakeNotNeeded = newWakeReading(usage.FetchedAt, usage.RateLimits).wakeNotNeeded(now.Unix())
			}
		}
	}
	if service.updateTray != nil {
		service.updateTray(view)
	}
	return view, nil
}

func (service *DesktopService) AutoWakeEnabled() bool {
	return service.autoWake.enabled()
}

func (service *DesktopService) SetAutoWake(enabled bool) error {
	return service.autoWake.setEnabled(enabled)
}

func (service *DesktopService) Switch(ctx context.Context, id string, requestQuit bool) (core.DesktopSwitch, error) {
	var result core.DesktopSwitch
	err := service.run(func() error {
		var err error
		result, err = service.options.DesktopSwitchAccount(ctx, id, requestQuit)
		return err
	})
	return result, err
}

func (service *DesktopService) Login(ctx context.Context, alias, id string) error {
	return service.run(func() error { return service.options.DesktopLogin(ctx, alias, id) })
}

func (service *DesktopService) Import(alias string) error {
	return service.run(func() error { return service.options.DesktopImport(alias) })
}

func (service *DesktopService) EnableSwitching() error {
	return service.run(service.options.DesktopEnableSwitching)
}

func (service *DesktopService) run(action func() error) error {
	if !service.foreground.TryLock() {
		return errors.New("another operation is in progress")
	}
	defer service.foreground.Unlock()
	service.mutating.Lock()
	defer service.mutating.Unlock()
	return action()
}

func main() {
	paths, err := config.ResolvePaths("")
	if err != nil {
		log.Fatal(err)
	}
	wakeSettings, err := loadAutoWake(filepath.Join(paths.Root, "desktop-wake.v1.json"))
	if err != nil {
		log.Printf("load auto wake settings: %v", err)
	}
	service := &DesktopService{
		options:       core.Options{Version: version},
		autoWake:      wakeSettings,
		refreshPath:   filepath.Join(paths.Root, "desktop-refresh-minutes"),
		refreshChange: make(chan struct{}, 1),
	}
	service.refreshMins.Store(int32(loadRefreshMinutes(service.refreshPath)))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var visibilityEpoch atomic.Uint64
	var showPanel atomic.Pointer[func()]
	openPanel := func() {
		if show := showPanel.Load(); show != nil {
			(*show)()
		}
	}
	app := application.New(application.Options{
		Name:       "Codex Switch",
		Icon:       branding.PNG(128, false),
		Assets:     application.AssetOptions{Handler: application.BundledAssetFileServer(assets)},
		Services:   []application.Service{application.NewService(service)},
		OnShutdown: cancel,
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID:               fmt.Sprintf("net.silkage.codex-switch.%x", sha256.Sum256([]byte(paths.Root))),
			OnSecondInstanceLaunch: func(application.SecondInstanceData) { openPanel() },
		},
		Mac: application.MacOptions{ActivationPolicy: application.ActivationPolicyAccessory},
	})
	w := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name: "main", Title: "Codex Switch", URL: "/", Width: 354, Height: 260,
		Frameless: true, DisableResize: true, Hidden: true,
		AlwaysOnTop: true, BackgroundType: application.BackgroundTypeTransparent,
		Mac: application.MacWindow{
			Backdrop:      application.MacBackdropTransparent,
			CornerType:    application.MacWindowCornerTypeSquare,
			DisableShadow: true,
			WindowLevel:   application.MacWindowLevelPopUpMenu,
		},
	})
	service.hideWindow = func() {
		visibilityEpoch.Add(1)
		w.Hide()
	}
	service.quitApp = app.Quit
	toggle := func() {
		if w.IsVisible() {
			service.hideWindow()
		} else {
			openPanel()
		}
	}
	tray := newTray(app, toggle)
	show := func() {
		visibilityEpoch.Add(1)
		anchor := tray.position(w)
		service.trayAnchor.Store(int32(anchor))
		w.Show()
		w.Focus()
		w.EmitEvent("tray-opened", anchor)
	}
	showPanel.Store(&show)
	w.OnWindowEvent(events.Common.WindowLostFocus, func(*application.WindowEvent) {
		epoch := visibilityEpoch.Load()
		// Let a status-item click finish toggling before handling focus loss.
		time.AfterFunc(180*time.Millisecond, func() {
			if ctx.Err() == nil && visibilityEpoch.Load() == epoch && !w.IsFocused() {
				service.hideWindow()
			}
		})
	})
	var trayMu sync.Mutex
	var trayView core.Dashboard
	var lastStatus core.DesktopTrayStatus
	var chinese bool
	refreshStatus := func() {
		status := trayView.TrayStatus(chinese, time.Now(), service.refreshInterval())
		if status != lastStatus {
			tray.update(status)
			lastStatus = status
		}
	}
	service.updateTray = func(view core.Dashboard) {
		trayMu.Lock()
		defer trayMu.Unlock()
		trayView = view
		refreshStatus()
	}
	service.preferences = func(language string) {
		trayMu.Lock()
		defer trayMu.Unlock()
		chinese = language == "zh-CN"
		refreshStatus()
	}
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
		go func() {
			trayMu.Lock()
			tray.start()
			lastStatus = core.DesktopTrayStatus{}
			refreshStatus()
			trayMu.Unlock()
			_, _ = service.Dashboard()
			service.refreshInBackground(ctx, func() { w.EmitEvent("usage-updated") })
		}()
	})
	w.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		event.Cancel()
		service.hideWindow()
	})
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
