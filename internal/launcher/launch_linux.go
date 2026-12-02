//go:build linux

package launcher

import (
	"context"
	"fmt"
	"os/exec"
)

const SupportsGracefulQuit = false

func RequestQuit(context.Context) error { return fmt.Errorf("close Codex before switching") }

func Codex() error {
	for _, candidate := range [][]string{{"gtk-launch", "chatgpt"}, {"gtk-launch", "com.openai.ChatGPT"}} {
		if _, err := exec.LookPath(candidate[0]); err == nil {
			if err := exec.Command(candidate[0], candidate[1:]...).Start(); err == nil {
				return nil
			}
		}
	}
	return fmt.Errorf("could not locate a ChatGPT desktop launcher")
}
