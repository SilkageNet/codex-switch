//go:build windows

package launcher

import (
	"context"
	"os/exec"
)

const SupportsGracefulQuit = true

func RequestQuit(ctx context.Context) error {
	return exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", `Get-Process -Name Codex,ChatGPT -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -like '*\WindowsApps\OpenAI.Codex_*\*' } | ForEach-Object { [void]$_.CloseMainWindow() }`).Run()
}

func Codex() error {
	return exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command", `$app = Get-StartApps | Where-Object { $_.AppID -like 'OpenAI.Codex_*' } | Select-Object -First 1; if (-not $app) { throw 'Codex application not found' }; Start-Process explorer.exe ("shell:AppsFolder\" + $app.AppID)`).Run()
}
