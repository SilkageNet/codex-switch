# Codex Switch desktop

Click the menu bar or tray icon to see the current account's remaining quota
and token usage. Select a saved account to inspect it. Refresh updates the
selected account; Switch opens a confirmation and may ask you to quit Codex.
Right-click the icon for the native menu, including cached quota and Quit.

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

For frontend development with synthetic data, start `npm --prefix frontend run
dev` and visit `/?preview`. This preview is excluded from the native app's
production build. Run `npm --prefix frontend test` for quota-display tests.
