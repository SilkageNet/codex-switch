# CLI guide

Install a CLI archive from [GitHub Releases](https://github.com/SilkageNet/codex-switch/releases/latest)
and verify it against `checksums.txt`. Installing from source uses
`go install github.com/SilkageNet/codex-switch/cmd/codex-switch@latest`.

Adding accounts and querying usage require a launchable official Codex CLI.
See [compatibility](compatibility.md) for supported authentication and
[troubleshooting](troubleshooting.md#account-usage-is-unavailable) for executable
discovery on macOS, Windows, and WSL2.

## List and switch accounts

| Command | Purpose |
| --- | --- |
| `codex-switch init --enable-file-store` | Initialize the vault and enable Codex's file credential store. |
| `codex-switch account import-current <alias>` | Save the active Codex login. |
| `codex-switch account add <alias> --device-auth` | Add a login through the official device flow. |
| `codex-switch account list` | List saved accounts and the live selection. |
| `codex-switch use <alias>` | Switch after closing Codex. |
| `codex-switch select` | Choose a saved account interactively. |
| `codex-switch account reauth <alias>` | Renew a saved login. |
| `codex-switch sync --check` | Inspect a login changed directly in Codex. |
| `codex-switch sync` | Reconcile a managed live login. |

See `codex-switch --help` and its subcommand help for backups, shell
completion, updates, and other account operations.

Normal closed-app switches reconcile the shared project catalog when required.
Use `codex-switch project status` to inspect it and see
[project troubleshooting](troubleshooting.md#projects-are-empty-or-change-after-switching-accounts)
when a manual login or a Codex update causes drift.

## Read usage

```sh
codex-switch account usage          # Active saved account
codex-switch account usage work     # One saved account
codex-switch account usage --all    # All saved accounts
codex-switch account list --refresh # Refresh every row
codex-switch account list --cached  # Read the cache without requests
```

Usage uses the official Codex App Server and an isolated temporary home for
each account. A refresh failure preserves the last successful snapshot and
records a redacted diagnostic. Detail output distinguishes subscription quota,
credit balance, and earned reset grants.

## Start an idle quota window

```sh
codex-switch account wake work
```

Wake sends one minimal Codex request for the named account and uses a small
amount of quota. The turn runs in an isolated, read-only workspace with no
persistent session. Codex reports the resulting window status. The active
account selection stays in place.
