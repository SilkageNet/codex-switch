//go:build !windows

package main

import "context"

func newNotificationExecutor(ctx context.Context) func(func() error) error {
	return func(call func() error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		return call()
	}
}
