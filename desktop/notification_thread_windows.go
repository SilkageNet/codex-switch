//go:build windows

package main

import (
	"context"
	"fmt"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Keep registration and every WinRT delivery on one OS thread. MTA usage
// makes COM available for Wails' eager class registration, before go-toast
// initializes WinRT on that same thread for the first send.
func newNotificationExecutor(ctx context.Context) func(func() error) error {
	combase := windows.NewLazySystemDLL("combase.dll")
	increment := combase.NewProc("CoIncrementMTAUsage")
	decrement := combase.NewProc("CoDecrementMTAUsage")
	type request struct {
		call func() error
		done chan error
	}
	requests := make(chan request)
	go func() {
		runtime.LockOSThread()
		// Let Go retire this thread when the worker exits, since Wails'
		// toast dependency owns the thread's explicit WinRT initialization.
		var cookie uintptr
		defer func() {
			if cookie != 0 {
				_, _, _ = decrement.Call(cookie)
			}
		}()
		for {
			select {
			case <-ctx.Done():
				return
			case request := <-requests:
				if cookie == 0 {
					hr, _, _ := increment.Call(uintptr(unsafe.Pointer(&cookie)))
					if int32(hr) < 0 {
						request.done <- fmt.Errorf("initialize Windows notification MTA: HRESULT 0x%08x", uint32(hr))
						continue
					}
				}
				request.done <- request.call()
			}
		}
	}()
	return func(call func() error) error {
		request := request{call: call, done: make(chan error, 1)}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case requests <- request:
		}
		return <-request.done
	}
}
