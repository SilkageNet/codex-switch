//go:build darwin

package launcher

import (
	"context"
	"os/exec"
)

const SupportsGracefulQuit = true

func RequestQuit(ctx context.Context) error {
	return exec.CommandContext(ctx, "/usr/bin/osascript", "-e", `if application id "com.openai.codex" is running then`, "-e", `tell application id "com.openai.codex" to quit`, "-e", "end if").Run()
}

func Codex() error {
	return exec.Command("open", "-b", "com.openai.codex").Run()
}
