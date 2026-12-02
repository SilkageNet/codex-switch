package main

import (
	"encoding/json"
	"path/filepath"

	"github.com/SilkageNet/codex-switch/internal/atomicfile"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// hudInset matches the transparent inset around the CSS rail and panel.
const hudInset = 2
const railWindowWidth = 124 + 2*hudInset
const railWindowBaseHeight = 28 + 2*hudInset

// Keep the window's row sizing in sync with .rail-list and .rail-account.
const railRowHeight, railRowGap = 30, 3

type HUDPlacement struct {
	OnLeft     bool `json:"onLeft"`
	RailOffset int  `json:"railOffset"`
}

func hudSize(mode string, accountCount int) (width, height, railHeight int) {
	railHeight = railWindowBaseHeight
	if rows := min(6, accountCount); rows > 0 {
		railHeight += rows*railRowHeight + (rows+1)*railRowGap
	}
	switch mode {
	case "detail":
		return 576 + 2*hudInset, max(372+2*hudInset, railHeight), railHeight
	case "settings":
		return 432 + 2*hudInset, max(218+2*hudInset, railHeight), railHeight
	case "account-form":
		return 432 + 2*hudInset, max(218+2*hudInset, railHeight), railHeight
	default:
		return railWindowWidth, railHeight, railHeight
	}
}

func placeHUD(area application.Rect, rail application.Point, width, height, railHeight int) (application.Rect, HUDPlacement) {
	right := area.X + area.Width
	bottom := area.Y + area.Height
	rail.X = min(max(rail.X, area.X), max(area.X, right-railWindowWidth))
	rail.Y = min(max(rail.Y, area.Y), max(area.Y, bottom-railHeight))
	rightSpace := right - rail.X
	leftSpace := rail.X + railWindowWidth - area.X
	placement := HUDPlacement{OnLeft: width > rightSpace && leftSpace > rightSpace}
	x := rail.X
	if placement.OnLeft {
		width = min(width, leftSpace, area.Width)
		x -= width - railWindowWidth
	} else {
		width = min(width, rightSpace)
	}
	height = min(height, area.Height)
	y := min(rail.Y, bottom-height)
	placement.RailOffset = rail.Y - y
	return application.Rect{X: x, Y: y, Width: width, Height: height}, placement
}

func configureHUDPlacement(app *application.App, w *application.WebviewWindow, tray *application.SystemTray, root string, service *DesktopService) {
	file := filepath.Join(root, "desktop-window.json")
	var rail *application.Point
	if data, err := atomicfile.ReadLimited(file, 1024); err == nil {
		_ = json.Unmarshal(data, &rail)
	}
	var frame application.Rect
	var placement HUDPlacement
	inTray := false
	remember := func() {
		if frame.IsEmpty() {
			return
		}
		current := w.Bounds()
		if current.IsEmpty() || (current.X == frame.X && current.Y == frame.Y) {
			return
		}
		point := application.Point{X: current.X, Y: current.Y + placement.RailOffset}
		if placement.OnLeft {
			point.X += current.Width - railWindowWidth
		}
		if rail != nil && *rail == point {
			return
		}
		rail = &point
		if data, err := json.Marshal(point); err == nil {
			_ = atomicfile.Write(file, data, 0o600)
		}
	}
	service.setFrame = func(mode string, count int) HUDPlacement {
		if !inTray {
			remember()
		}
		inTray = mode == "tray"
		if inTray {
			width, height, _ := hudSize("detail", count)
			w.SetSize(width, height)
			_ = tray.PositionWindow(w, 6)
			return HUDPlacement{}
		}
		width, height, railHeight := hudSize(mode, count)
		screen := app.Screen.GetPrimary()
		if screen == nil {
			w.SetSize(width, height)
			return HUDPlacement{}
		}
		anchor := application.Point{X: screen.WorkArea.X + 10, Y: screen.WorkArea.Y + 44}
		if rail != nil {
			center := application.Point{X: rail.X + railWindowWidth/2, Y: rail.Y + 14}
			for _, candidate := range app.Screen.GetAll() {
				if candidate.Bounds.Contains(center) {
					screen, anchor = candidate, *rail
					break
				}
			}
		}
		frame, placement = placeHUD(screen.WorkArea, anchor, width, height, railHeight)
		w.SetBounds(frame)
		return placement
	}
	var drag, moveSequence int
	var start application.Rect
	service.moveFrame = func(id, sequence, dx, dy int, finished bool) {
		if inTray || service.TrayMode() || id < drag || (id == drag && sequence <= moveSequence) {
			return
		}
		if id != drag {
			drag = id
			start = w.Bounds()
		}
		moveSequence = sequence
		if start.IsEmpty() {
			return
		}
		moved := start
		moved.X += dx
		moved.Y += dy
		w.SetBounds(moved)
		if finished {
			remember()
		}
	}
}
