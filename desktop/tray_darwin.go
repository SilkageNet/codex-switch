//go:build darwin && cgo

package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework AppKit
#include <stdlib.h>

void createStatusItem(const void *bytes, size_t length);
void setStatusQuota(int remaining, const char *label, const char *tooltip);
int positionTrayPanel(void *window);
*/
import "C"

import (
	"fmt"
	"unsafe"

	"github.com/SilkageNet/codex-switch/desktop/internal/branding"
	core "github.com/SilkageNet/codex-switch/internal/app"
	"github.com/wailsapp/wails/v3/pkg/application"
)

var toggleMacTray func()

//export macTrayClicked
func macTrayClicked() {
	go toggleMacTray()
}

func newTray(_ *application.App, toggle func()) trayController {
	toggleMacTray = toggle
	return trayController{
		start: func() {
			image := branding.PNG(64, true)
			application.InvokeSync(func() {
				C.createStatusItem(unsafe.Pointer(&image[0]), C.size_t(len(image)))
			})
		},
		position: func(window *application.WebviewWindow) int {
			var anchor int
			application.InvokeSync(func() {
				if handle := window.NativeWindow(); handle != nil {
					anchor = int(C.positionTrayPanel(handle))
				}
			})
			return anchor
		},
		update: func(status core.DesktopTrayStatus) {
			remaining, label := -1, ""
			if status.Available {
				remaining, label = status.Remaining, fmt.Sprintf("%d%%", status.Remaining)
			}
			title, tooltip := C.CString(label), C.CString(status.Tooltip)
			defer C.free(unsafe.Pointer(title))
			defer C.free(unsafe.Pointer(tooltip))
			application.InvokeSync(func() {
				C.setStatusQuota(C.int(remaining), title, tooltip)
			})
		},
	}
}
