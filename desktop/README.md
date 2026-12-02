# Codex Switch desktop

The account rail starts at the left edge of the primary screen. Use its grip
or the detail header to move it. Each ring shows the tightest remaining quota.
Hover to open the account details and click to pin them. Reconnect and Switch
are in the detail header and open their controls inline. Press Escape to close
the inline controls, then press it again to collapse the details. Switching
may ask you to quit Codex.

While the app runs, saved accounts are refreshed in the background about every
15 minutes, including when its window is hidden. You can still refresh a single
account from its details or refresh all accounts from the native menu.

Click the menu bar or tray icon to bring the window forward. Click it again
while the window has focus to hide it, or use Hide window from the right-click
menu. That menu also opens Add account, Settings and the Accounts submenu.
The plus button in the rail opens the same add form, with browser sign-in and
import options. Settings let you choose the language and appearance and opt in
to keeping the window on top. Preferences are saved on this device.

Choose Tray only under Display mode to hide the floating window. The menu bar
or tray icon opens a single panel with accounts, usage, refresh, adding and
settings. Clicking away hides the panel, and Quit is in Settings. The macOS
menu bar shows the active account's tightest remaining quota next to the icon.
On Windows, the tray icon shows a quota ring and the tooltip shows the exact
value. A tooltip also marks an older reading when refresh is overdue.

The app reads the CLI's vault and usage cache. Existing users can open the app
directly. To get started with a new vault, add an account through the official
browser sign-in or import the current Codex file-based login. The setup action
can enable the Codex file store after Codex is closed. Windows may require the
standalone Codex CLI for sign-in and fresh usage, because the Store app's
bundled executable is private to that package.

On GitHub Releases, the `codex-switch-desktop_*.zip` archives use the separate
`desktop-checksums.txt` checksum file. macOS 13+ packages have an ad-hoc
signature. Windows x64 packages require WebView2. These are preview packages
without macOS notarization, Windows publisher signing, or desktop auto-update.
The Windows app manages Windows accounts. For accounts in WSL, run the existing
CLI inside the corresponding distribution.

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
through the gaps around the rail and its panels.

For frontend development with synthetic data, start `npm --prefix frontend run
dev` and visit `/?preview`. This preview is excluded from the native app's
production build. Run `npm --prefix frontend test` for quota-display tests.
