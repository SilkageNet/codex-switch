//go:build !darwin || !cgo

package main

import (
	"runtime"

	"github.com/SilkageNet/codex-switch/desktop/internal/branding"
	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func newTray(app *application.App, toggle func()) trayController {
	tray := app.SystemTray.New()
	icon := branding.PNG(128, false)
	if runtime.GOOS == "darwin" {
		tray.SetTemplateIcon(branding.PNG(36, true))
	} else {
		tray.SetIcon(icon)
	}
	tray.SetTooltip("Codex Switch")
	tray.OnClick(toggle)
	tray.OnRightClick(toggle)
	return trayController{
		start: func() {},
		position: func(window *application.WebviewWindow) int {
			_ = tray.PositionWindow(window, 6)
			return 0
		},
		update: func(status core.DesktopTrayStatus) {
			tray.SetLabel(status.Label)
			tray.SetTooltip(status.Tooltip)
			if runtime.GOOS == "windows" {
				if status.Available {
					tray.SetIcon(branding.QuotaPNG(status.Remaining))
				} else {
					tray.SetIcon(icon)
				}
			}
		},
	}
}
