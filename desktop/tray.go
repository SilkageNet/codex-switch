package main

import (
	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/wailsapp/wails/v3/pkg/application"
)

type trayController struct {
	start    func()
	position func(*application.WebviewWindow) int
	update   func(core.DesktopTrayStatus)
}
