package main

import (
	"context"
	"crypto/sha256"
	"embed"
	"errors"
	"fmt"
	"log"
	"runtime"
	"sync"
	"sync/atomic"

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
	application.RegisterEvent[string]("account-selected")
	application.RegisterEvent[application.Void]("refresh-all-requested")
	application.RegisterEvent[application.Void]("usage-updated")
}

type DesktopService struct {
	options       core.Options
	foreground    sync.Mutex
	mutating      sync.Mutex
	updateTray    func(core.Dashboard)
	frameMu       sync.Mutex
	frameSeq      int
	setFrame      func(string, int)
	preferences   func(string, bool)
	preferenceMu  sync.Mutex
	preferenceSeq int
}

func (service *DesktopService) ApplyPreferences(language string, alwaysOnTop bool, sequence int) {
	service.preferenceMu.Lock()
	defer service.preferenceMu.Unlock()
	if sequence <= service.preferenceSeq {
		return
	}
	service.preferenceSeq = sequence
	service.preferences(language, alwaysOnTop)
}

func (service *DesktopService) SetHUDFrame(mode string, accountCount, sequence int) {
	service.frameMu.Lock()
	defer service.frameMu.Unlock()
	if service.setFrame == nil || sequence <= service.frameSeq {
		return
	}
	service.frameSeq = sequence
	service.setFrame(mode, accountCount)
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
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var window atomic.Pointer[application.WebviewWindow]
	show := func() {
		if active := window.Load(); active != nil {
			active.Show()
			active.Restore()
			active.Focus()
		}
	}
	icon := branding.PNG(128, false)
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
		Mac: application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: false},
	})
	// Match the CSS inset so the native frame leaves room for the rounded borders.
	const hudInset = 2
	w := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name: "main", Title: "Codex Switch", URL: "/", Width: 124 + 2*hudInset, Height: 28 + 2*hudInset,
		Frameless: true, DisableResize: true,
		BackgroundType: application.BackgroundTypeTransparent,
		Mac: application.MacWindow{
			Backdrop:      application.MacBackdropTransparent,
			CornerType:    application.MacWindowCornerTypeSquare,
			DisableShadow: true,
		},
	})
	setFrame := func(mode string, accountCount int) {
		width, height := 124, 28+34*min(6, max(0, accountCount))
		switch mode {
		case "preview":
			width, height = 356, max(height, 124)
		case "settings":
			width, height = 432, max(height, 174)
		case "action":
			width, height = 576, max(height, 244)
		case "pinned":
			width, height = 576, max(height, 372)
		}
		width += 2 * hudInset
		height += 2 * hudInset
		screen := app.Screen.GetPrimary()
		if screen == nil {
			w.SetSize(width, height)
			return
		}
		area := screen.WorkArea
		insetY := min(44, max(0, area.Height-86))
		width = min(width, max(1, area.Width-20))
		height = min(height, max(1, area.Height-insetY-10))
		w.SetBounds(application.Rect{X: area.X + 10, Y: area.Y + insetY, Width: width, Height: height})
	}
	service.setFrame = setFrame
	window.Store(w)
	tray := app.SystemTray.New()
	if runtime.GOOS == "darwin" {
		tray.SetTemplateIcon(branding.PNG(36, true))
	} else {
		tray.SetIcon(icon)
	}
	tray.SetTooltip("Codex Switch")
	tray.OnClick(func() {
		if w.IsVisible() && w.IsFocused() {
			w.Hide()
		} else {
			show()
		}
	})
	var lastMenu string
	var trayMu sync.Mutex
	var trayView core.Dashboard
	var chinese bool
	buildMenu := func(view core.Dashboard) {
		key := fmt.Sprint(chinese, view.CanSwitch, view.LiveState)
		for _, account := range view.Accounts {
			key += fmt.Sprint(account.ID, account.Active, core.DesktopTraySummary(account, chinese))
		}
		if lastMenu == key {
			return
		}
		lastMenu = key
		menu := app.NewMenu()
		tooltip := "Codex Switch"
		label := func(en, zh string) string {
			if chinese {
				return zh
			}
			return en
		}
		menu.Add(label("Open Codex Switch", "打开 Codex Switch")).OnClick(func(*application.Context) { show() })
		menu.Add(label("Hide window", "隐藏窗口")).OnClick(func(*application.Context) { w.Hide() })
		if len(view.Accounts) > 0 {
			menu.Add(label("Refresh all accounts", "刷新所有账号")).OnClick(func(*application.Context) {
				show()
				w.EmitEvent("refresh-all-requested")
			})
			menu.AddSeparator()
		}
		for _, account := range view.Accounts {
			label := core.DesktopTraySummary(account, chinese)
			if account.Active {
				tooltip += " · " + label
				label = "✓  " + label
			}
			menu.Add(label).OnClick(func(*application.Context) {
				show()
				w.EmitEvent("account-selected", account.ID)
			})
		}
		tray.SetTooltip(tooltip)
		menu.AddSeparator()
		menu.Add(label("Quit Codex Switch", "退出 Codex Switch")).OnClick(func(*application.Context) { app.Quit() })
		tray.SetMenu(menu)
	}
	service.updateTray = func(view core.Dashboard) {
		trayMu.Lock()
		defer trayMu.Unlock()
		trayView = view
		buildMenu(view)
	}
	service.preferences = func(language string, alwaysOnTop bool) {
		w.SetAlwaysOnTop(alwaysOnTop)
		trayMu.Lock()
		defer trayMu.Unlock()
		chinese = language == "zh-CN"
		buildMenu(trayView)
	}
	service.updateTray(core.Dashboard{})
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
		go service.refreshInBackground(ctx, func() { w.EmitEvent("usage-updated") })
	})
	w.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		event.Cancel()
		w.Hide()
	})
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
