//go:build darwin && cgo

package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework AppKit
#import <AppKit/AppKit.h>

static void setDockVisible(int visible) {
    [NSApp setActivationPolicy:visible ? NSApplicationActivationPolicyRegular : NSApplicationActivationPolicyAccessory];
}
*/
import "C"

import "github.com/wailsapp/wails/v3/pkg/application"

func setDockVisible(visible bool) {
	mode := C.int(0)
	if visible {
		mode = 1
	}
	application.InvokeSync(func() { C.setDockVisible(mode) })
}
