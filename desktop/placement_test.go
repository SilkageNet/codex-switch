package main

import (
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestCollapsedHUDFitsRailRows(t *testing.T) {
	for count, want := range map[int]int{0: 32, 1: 68, 2: 101, 3: 134, 6: 233, 7: 233} {
		_, height, _ := hudSize("collapsed", count)
		if height != want {
			t.Errorf("collapsed height with %d accounts = %d, want %d", count, height, want)
		}
	}
}

func TestExpandedHUDKeepsRailAtAnchor(t *testing.T) {
	area := application.Rect{X: -1440, Y: 24, Width: 1440, Height: 880}
	for _, tc := range []struct {
		name   string
		anchor application.Point
		left   bool
		offset int
	}{
		{"opens right on secondary display", application.Point{X: -1300, Y: 68}, false, 0},
		{"opens left near display edge", application.Point{X: -138, Y: 68}, true, 0},
		{"raises the panel near the bottom", application.Point{X: -138, Y: 754}, true, 226},
	} {
		t.Run(tc.name, func(t *testing.T) {
			width, height, railHeight := hudSize("detail", 3)
			frame, placement := placeHUD(area, tc.anchor, width, height, railHeight)
			if placement.OnLeft != tc.left || placement.RailOffset != tc.offset {
				t.Fatalf("unexpected placement: %+v", placement)
			}
			if frame.Width != width || frame.Height != height {
				t.Fatalf("window size altered: %+v", frame)
			}
			rail := application.Point{X: frame.X, Y: frame.Y + placement.RailOffset}
			if placement.OnLeft {
				rail.X += frame.Width - railWindowWidth
			}
			if rail != tc.anchor || frame.Intersect(area) != frame {
				t.Fatalf("rail moved or window is outside the work area: anchor %+v, frame %+v", rail, frame)
			}
		})
	}
}
