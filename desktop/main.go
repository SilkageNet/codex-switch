package main

import (
	"context"
	"crypto/sha256"
	"embed"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/SilkageNet/codex-switch/desktop/internal/branding"
	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/SilkageNet/codex-switch/internal/atomicfile"
	"github.com/SilkageNet/codex-switch/internal/config"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed all:frontend/dist
var assets embed.FS

var version = "dev"

func init() {
	application.RegisterEvent[string]("account-selected")
	application.RegisterEvent[application.Void]("refresh-all-requested")
	application.RegisterEvent[string]("management-requested")
	application.RegisterEvent[application.Void]("usage-updated")
}

type DesktopService struct {
	options       core.Options
	foreground    sync.Mutex
	mutating      sync.Mutex
	updateTray    func(core.Dashboard)
	frameMu       sync.Mutex
	frameSeq      int
	setFrame      func(string, int) HUDPlacement
	moveFrame     func(int, int, int, int, bool)
	lastPlacement HUDPlacement
	preferences   func(string, bool)
	preferenceMu  sync.Mutex
	preferenceSeq int
	trayMode      atomic.Bool
	changeMode    func(bool) error
	hideWindow    func()
	quitApp       func()
}

func (service *DesktopService) TrayMode() bool { return service.trayMode.Load() }

func (service *DesktopService) SetTrayMode(enabled bool) error {
	service.preferenceMu.Lock()
	defer service.preferenceMu.Unlock()
	if service.TrayMode() == enabled {
		return nil
	}
	return service.changeMode(enabled)
}

func (service *DesktopService) HideHUD() { service.hideWindow() }

func (service *DesktopService) QuitApp() { service.quitApp() }

func (service *DesktopService) ApplyPreferences(language string, alwaysOnTop bool, sequence int) {
	service.preferenceMu.Lock()
	defer service.preferenceMu.Unlock()
	if sequence <= service.preferenceSeq {
		return
	}
	service.preferenceSeq = sequence
	service.preferences(language, alwaysOnTop)
}

func (service *DesktopService) SetHUDFrame(mode string, accountCount, sequence int) HUDPlacement {
	service.frameMu.Lock()
	defer service.frameMu.Unlock()
	if service.setFrame == nil || sequence <= service.frameSeq {
		return service.lastPlacement
	}
	service.frameSeq = sequence
	service.lastPlacement = service.setFrame(mode, accountCount)
	return service.lastPlacement
}

func (service *DesktopService) MoveHUD(drag, sequence, dx, dy int, finished bool) {
	service.frameMu.Lock()
	defer service.frameMu.Unlock()
	service.moveFrame(drag, sequence, dx, dy, finished)
}

func (service *DesktopService) Dashboard() (core.Dashboard, error) {
	view, err := service.options.DesktopDashboard()
	if err == nil && service.updateTray != nil {
		service.updateTray(view)
	}
	return view, err
}

func (service *DesktopService) Refresh(ctx context.Context, id string) (core.Dashboard, error) {
	var view core.Dashboard
	err := service.run(func() error {
		var err error
		view, err = service.options.DesktopRefresh(ctx, id)
		if err == nil {
			service.updateTray(view)
		}
		return err
	})
	return view, err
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
	service := &DesktopService{options: core.Options{Version: version}}
	presentationPath := filepath.Join(paths.Root, "desktop-presentation")
	if data, err := atomicfile.ReadLimited(presentationPath, 32); err == nil {
		service.trayMode.Store(strings.TrimSpace(string(data)) == "tray")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var window atomic.Pointer[application.WebviewWindow]
	var tray *application.SystemTray
	var visibilityEpoch atomic.Uint64
	show := func() {
		if active := window.Load(); active != nil {
			visibilityEpoch.Add(1)
			if service.TrayMode() {
				_ = tray.PositionWindow(active, 6)
			}
			active.Show()
			active.Restore()
			active.Focus()
		}
	}
	icon := branding.PNG(128, false)
	activationPolicy := application.ActivationPolicyRegular
	if service.TrayMode() {
		activationPolicy = application.ActivationPolicyAccessory
	}
	app := application.New(application.Options{
		Name:       "Codex Switch",
		Icon:       icon,
		Assets:     application.AssetOptions{Handler: application.BundledAssetFileServer(assets)},
		Services:   []application.Service{application.NewService(service)},
		OnShutdown: cancel,
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID:               fmt.Sprintf("net.silkage.codex-switch.%x", sha256.Sum256([]byte(paths.Root))),
			OnSecondInstanceLaunch: func(application.SecondInstanceData) { show() },
		},
		Mac: application.MacOptions{ActivationPolicy: activationPolicy, ApplicationShouldTerminateAfterLastWindowClosed: false},
	})
	w := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name: "main", Title: "Codex Switch", URL: "/", Width: railWindowWidth, Height: railWindowBaseHeight,
		Frameless: true, DisableResize: true, Hidden: service.TrayMode(),
		BackgroundType: application.BackgroundTypeTransparent,
		Mac: application.MacWindow{
			Backdrop:      application.MacBackdropTransparent,
			CornerType:    application.MacWindowCornerTypeSquare,
			DisableShadow: true,
		},
	})
	tray = app.SystemTray.New()
	configureHUDPlacement(app, w, tray, paths.Root, service)
	window.Store(w)
	service.hideWindow = func() {
		visibilityEpoch.Add(1)
		w.Hide()
	}
	service.quitApp = app.Quit
	if runtime.GOOS == "darwin" {
		tray.SetTemplateIcon(branding.PNG(36, true))
	} else {
		tray.SetIcon(icon)
	}
	tray.SetTooltip("Codex Switch")
	toggle := func() {
		if w.IsVisible() && (service.TrayMode() || w.IsFocused()) {
			service.hideWindow()
		} else {
			show()
		}
	}
	tray.OnClick(toggle)
	tray.OnRightClick(func() {
		if service.TrayMode() {
			toggle()
		} else {
			tray.ShowMenu()
		}
	})
	w.OnWindowEvent(events.Common.WindowLostFocus, func(*application.WindowEvent) {
		if !service.TrayMode() {
			return
		}
		epoch := visibilityEpoch.Load()
		// The tray click can briefly take focus away before its toggle runs.
		time.AfterFunc(180*time.Millisecond, func() {
			if ctx.Err() == nil && service.TrayMode() && visibilityEpoch.Load() == epoch && !w.IsFocused() {
				service.hideWindow()
			}
		})
	})
	var lastMenu string
	var lastStatus core.DesktopTrayStatus
	var trayMu sync.Mutex
	var trayView core.Dashboard
	var chinese bool
	var alwaysOnTop bool
	buildMenu := func(view core.Dashboard) {
		status := view.TrayStatus(chinese, time.Now())
		if status != lastStatus {
			tray.SetLabel(status.Label)
			tray.SetTooltip(status.Tooltip)
			if runtime.GOOS == "windows" &&
				(status.Available != lastStatus.Available || status.Remaining != lastStatus.Remaining) {
				if status.Available {
					tray.SetIcon(branding.QuotaPNG(status.Remaining))
				} else {
					tray.SetIcon(icon)
				}
			}
			lastStatus = status
		}
		if service.TrayMode() {
			if lastMenu != "tray" {
				lastMenu = "tray"
				tray.SetMenu(nil)
			}
			return
		}
		key := fmt.Sprint(chinese, view.CanSwitch, view.LiveState)
		for _, account := range view.Accounts {
			key += fmt.Sprint(account.ID, account.Active, core.DesktopTraySummary(account, chinese))
		}
		if lastMenu == key {
			return
		}
		lastMenu = key
		menu := app.NewMenu()
		label := func(en, zh string) string {
			if chinese {
				return zh
			}
			return en
		}
		menu.Add(label("Open Codex Switch", "打开 Codex Switch")).OnClick(func(*application.Context) { show() })
		menu.Add(label("Add account…", "添加账号…")).OnClick(func(*application.Context) {
			show()
			w.EmitEvent("management-requested", "add")
		})
		menu.Add(label("Settings…", "设置…")).OnClick(func(*application.Context) {
			show()
			w.EmitEvent("management-requested", "settings")
		})
		if len(view.Accounts) > 0 {
			menu.AddSeparator()
			accounts := menu.AddSubmenu(label("Accounts", "账号"))
			for _, account := range view.Accounts {
				accountLabel := core.DesktopTraySummary(account, chinese)
				if account.Active {
					accountLabel = "✓  " + accountLabel
				}
				accounts.Add(accountLabel).OnClick(func(*application.Context) {
					show()
					w.EmitEvent("account-selected", account.ID)
				})
			}
			menu.Add(label("Refresh all accounts", "刷新所有账号")).OnClick(func(*application.Context) {
				show()
				w.EmitEvent("refresh-all-requested")
			})
		}
		menu.AddSeparator()
		menu.Add(label("Hide window", "隐藏窗口")).OnClick(func(*application.Context) { service.hideWindow() })
		menu.Add(label("Quit Codex Switch", "退出 Codex Switch")).OnClick(func(*application.Context) { app.Quit() })
		tray.SetMenu(menu)
	}
	service.updateTray = func(view core.Dashboard) {
		trayMu.Lock()
		defer trayMu.Unlock()
		trayView = view
		buildMenu(view)
	}
	service.preferences = func(language string, onTop bool) {
		alwaysOnTop = onTop
		w.SetAlwaysOnTop(onTop && !service.TrayMode())
		trayMu.Lock()
		defer trayMu.Unlock()
		chinese = language == "zh-CN"
		buildMenu(trayView)
	}
	service.changeMode = func(enabled bool) error {
		mode := "window\n"
		if enabled {
			mode = "tray\n"
		}
		if err := atomicfile.Write(presentationPath, []byte(mode), 0o600); err != nil {
			return err
		}
		service.trayMode.Store(enabled)
		visibilityEpoch.Add(1)
		setDockVisible(!enabled)
		if w.IsVisible() {
			w.Focus()
		}
		w.SetAlwaysOnTop(alwaysOnTop && !enabled)
		trayMu.Lock()
		defer trayMu.Unlock()
		buildMenu(trayView)
		return nil
	}
	service.updateTray(core.Dashboard{})
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
		go func() {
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
