# Contributing

1. Create a focused branch.
2. Never use real Codex credentials in fixtures or tests.
3. Run `pre-commit run --all-files`.
4. Run `go test -race ./...` and `go build ./...`.
5. Document user-visible behavior and compatibility changes.

Authentication format changes must fail closed, preserve unknown JSON fields,
and include redacted fixtures. New logging must be reviewed for credential
exposure.

## Desktop

Use the Go version declared in `desktop/go.mod` and Node 24. macOS builds use
Xcode Command Line Tools.

```sh
cd desktop
npm --prefix frontend ci --ignore-scripts
npm --prefix frontend test
node build.mjs
go test ./...
node package.mjs
```

The build regenerates Wails bindings. Commit binding changes with their Go
service definitions. For visual checks with synthetic data, run
`npm --prefix frontend run dev` and open `/?preview&low-quota` or `/?preview&many`.

### Release versions

The release workflow passes the Git tag version to the desktop build and
packaging scripts. Local builds use a `-dev` suffix. Stable builds expose the
same version in Settings and in the platform's application metadata. Desktop
releases publish both the install archives and the matching
`codex-switch-update_*` payloads. CI publishes the draft once all packages
and their attestations are ready.

### Windows notifications

The Windows CI job runs a native COM activation test under a synthetic app name.
It enables alerts, registers the toast class, submits a real WinRT notification
and routes a COM activation to the expected synthetic account.

On a Windows test account with desktop notifications enabled, run this in
`desktop` and click the test toast within 30 seconds:

```powershell
$env:CODEX_SWITCH_WINDOWS_SMOKE = "1"
$env:CODEX_SWITCH_WINDOWS_CLICK_TOAST = "1"
go test -run '^TestWindowsUsageNotificationActivation$' -count=1 -v
```

For a packaged-app check, enable **Quota alerts**, trigger an alert using test
data, then click it from Windows Notification Center. Confirm the tray opens
on the account named by the fixture, including after reopening the app.
