# Codex Switch

Switch between saved ChatGPT accounts for Codex while keeping one shared
`CODEX_HOME`. Your local projects, session history, plugins, and settings
stay in the same workspace.

- **Switch accounts** from the desktop tray or CLI.
- **Check usage without switching**. See quota, reset times, credits, and token activity for each saved account.
- **Plan a handoff**. Compare available accounts, see quota pace, and turn on optional desktop reminders.

[Download Codex Switch](https://github.com/SilkageNet/codex-switch/releases/latest)

<img src="desktop/docs/overview.png" width="354" alt="Codex Switch tray overview with three demo accounts and a token chart">

## Desktop

Available on macOS 13+ (Apple Silicon and Intel) and Windows x64 (WebView2).
Choose the matching `codex-switch-desktop_*` archive from the release page.

1. Launch **Codex Switch** from the menu bar or system tray.
2. Click **Add account** to import your current Codex login or sign in to another account.
3. Select an account to view usage. Use the switch icon in its header to make it active.

[Desktop guide](desktop/README.md)

## CLI

Release archives are available for macOS, Linux, and Windows, including WSL2.
To install from source:

```sh
go install github.com/SilkageNet/codex-switch/cmd/codex-switch@latest
```

```sh
codex-switch init --enable-file-store
codex-switch account import-current personal
codex-switch account add work --device-auth
codex-switch account usage --all
```

Quit Codex before running `codex-switch use work`, then reopen it. Use
`codex-switch doctor` to check your setup.

[CLI guide](docs/cli.md) · [Compatibility](docs/compatibility.md) · [Troubleshooting](docs/troubleshooting.md)

## Security

Saved accounts use an encrypted local vault backed by the OS credential store.
Codex reads the active login from `$CODEX_HOME/auth.json`. Treat that file like
a password.

[Security model](docs/security.md) · [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE). An independent project informed by [CC Switch](https://github.com/farion1231/cc-switch).
