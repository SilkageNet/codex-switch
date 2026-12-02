# Codex Switch desktop

Click the menu-bar or tray icon to open Codex Switch directly to the current
login. A successful switch opens the newly signed-in account. Click outside
the panel or press Escape to hide it. Switch and reconnect are in an
account's header, and a switch may ask you to quit Codex.

The left rail shows the Overview logo, scrollable account avatars, Add account,
and Settings. A check identifies the current login. Codex Switch uses the
profile picture when the saved sign-in includes one and falls back to initials.
Overview compares remaining quota across accounts and combines their cached
token activity. Refresh all accounts from Overview or refresh one from its
details. Saved accounts also refresh in the background. Choose 5, 15, 30, or 60
minutes in Settings. The default is 15 minutes.

The macOS menu bar shows the current login's tightest remaining quota as a bar
and percentage. On Windows, a ring wraps the tray logo and its tooltip shows
the exact value. Settings includes theme, language, and Quit.

When a quota window may need to start, the account header shows a lightning
button. It runs the same isolated request as `codex-switch account wake` and
uses a small amount of usage. Enable Auto Wake in Settings to
send at most one request per account after a detected reset. It only runs
while Codex Switch is open, checks the main quota again first, and leaves
existing countdowns alone. Auto Wake is off by default.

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
