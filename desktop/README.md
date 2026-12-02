# Codex Switch desktop

[Download the latest release](https://github.com/SilkageNet/codex-switch/releases/latest).
Pick the desktop archive for your platform and verify it against
`desktop-checksums.txt`.

| Platform | Archive suffix | Requirements |
| --- | --- | --- |
| macOS on Apple Silicon | `darwin_arm64.zip` | macOS 13 or later |
| macOS on Intel | `darwin_amd64.zip` | macOS 13 or later |
| Windows x64 | `windows_amd64.zip` | WebView2 |

Desktop archives start with `codex-switch-desktop_`. macOS builds are ad-hoc
signed. Linux and WSL use the [CLI](../README.md#install-the-cli).

## Get started

1. Extract the archive and launch Codex Switch. It runs from the menu bar on
   macOS and the system tray on Windows.
2. Click **Add account**. Use **Import current** to save your existing Codex
   login or **Browser sign-in** to add another account. Existing CLI profiles
   are available automatically. Account switching uses the Codex file
   credential store. Follow the setup prompt if the store needs to be enabled.
3. Open the tray and use the **Switch account** icon in the account header.
   Codex may need to close before switching.

Live usage and browser sign-in require an official Codex CLI that the app can
launch. On Windows, use the [standalone Codex CLI](https://learn.chatgpt.com/docs/codex/cli)
if the CLI bundled in the Microsoft Store app is inaccessible. The Windows
desktop app manages Windows accounts. Use the CLI inside WSL for WSL accounts.

## Quota and settings

Click the menu-bar or tray icon to open the current account. On macOS the
status item shows its tightest remaining quota as a percentage and progress bar.
On Windows the icon has a quota ring, with the exact value in its tooltip.
Click outside the panel or press Escape to dismiss it.

The account rail shows the current login first and marks it with a check.
Hover or click another avatar to inspect its usage. Click the logo for the
overview across accounts. The detail view shows reset times and credits when
available. Token charts can switch between 7 and 14 days.

<img src="docs/account-usage.png" width="354" alt="An example Codex account showing 5-hour and weekly quota, reset times, credits, and token activity"> <img src="docs/settings.png" width="354" alt="Codex Switch settings for language, appearance, refresh interval, and Auto Wake">

Both screenshots use synthetic account and usage data.

Use **Refresh** for one account or refresh all accounts from **Overview**.
Background refresh can run every 5, 15, 30, or 60 minutes while Codex Switch
is open. The default is 15 minutes.

The lightning icon appears in the account header when a quota window may need
to start. **Wake** sends one minimal Codex request and uses a small amount of
quota. **Auto Wake** is off by default. If enabled, it rechecks a detected
reset and sends at most one request per account for that reset.

## Build locally

Use the Go toolchain declared in `desktop/go.mod` and Node 24 on the target OS.
On macOS, install Xcode Command Line Tools.

```sh
cd desktop
npm --prefix frontend ci --ignore-scripts
node build.mjs
node package.mjs
```

`build.mjs` regenerates the Wails bindings and creates `bin/Codex Switch.app`
or `bin/Codex Switch.exe`. `package.mjs` archives the app with its dependency
license notices. The separate desktop Go module keeps Wails dependencies
outside the CLI dependency graph.

The macOS build enables Wails' `private_mac_apis` tag so the desktop can show
through the transparent area around the tray panel.

For frontend development or screenshots with synthetic data, start
`npm --prefix frontend run dev` and visit `/?preview`. The preview is excluded
from the native app's production build. Run `npm --prefix frontend test` for
quota-display tests.
