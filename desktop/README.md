# Codex Switch desktop

Download the matching `codex-switch-desktop_*` archive from
[GitHub Releases](https://github.com/SilkageNet/codex-switch/releases/latest).
Use `desktop-checksums.txt` to verify the archive.

| Platform | Archive suffix | Requirements |
| --- | --- | --- |
| macOS, Apple Silicon | `darwin_arm64.zip` | macOS 13+ |
| macOS, Intel | `darwin_amd64.zip` | macOS 13+ |
| Windows x64 | `windows_amd64.zip` | WebView2 and the standalone Codex CLI |

The app runs in the menu bar on macOS and the system tray on Windows.
[CLI setup](../docs/cli.md) covers Linux and WSL2.

## Accounts and usage

1. Open the tray and choose **Add account** to import the current login or sign in.
2. Hover or select an avatar to inspect its quota. Select the logo for an overview.
3. Use the switch icon in the account header to make it active. Codex may need to close.

<img src="docs/account-usage.png" width="354" alt="Example account with quota bars, reset times, credits, and token activity">

The app refreshes saved accounts in the background. Each quota bar shows remaining
quota, and a thin marker shows remaining time once the window is running. The
refresh icon carries details if the last read failed.

## Updates

Settings shows the desktop version and lets you check for and install new stable
releases. The app also checks shortly after launch and every 12 hours while it
runs. Enable **Automatic updates** to install and restart Codex Switch when the
tray is closed and account operations have finished.

The desktop updater verifies the SHA-256 reported by GitHub for the matching
release package. Update the standalone CLI separately with `codex-switch update`.

## Handoff, alerts, and reports

- **Handoff** appears when the current account is low and another eligible account
  has fresh quota. Choose candidates in Settings. After a successful desktop
  switch, the account panel can take you back to the previous login.
- **Quota alerts** are optional and cover low quota, backup quota recovery,
  and expiring reset credits. Click a notification to open its account.
- **Reset reminders** can follow the current account or all accounts. These
  silent notifications confirm weekly quota resets and 5-hour resets after the
  previous allowance was exhausted. Click to highlight the reset quota bars.
- **Quick switch** opens from Overview. Enable the global shortcut in Settings
  for Option–Command–K on macOS or Ctrl–Alt–K on Windows.
- **Weekly report** opens from the Overview chart. Export a PNG with seven days
  of recorded token activity and no account identifiers.

**Auto Wake** is optional. It sends one small Codex request after a detected
reset to start the window, using a small amount of quota.

[Setup troubleshooting](../docs/troubleshooting.md) · [Build and test](../CONTRIBUTING.md#desktop)
