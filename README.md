# codex-switch

`codex-switch` is a small, cross-platform account manager for local Codex clients.
It keeps one shared `CODEX_HOME` and switches only the active authentication
projection, so projects, sessions, plugins, skills, MCP configuration, and local
UI state stay in place.

> [!IMPORTANT]
> This is an independent compatibility tool, not an OpenAI product. The active
> credential is projected to the officially supported file store at
> `$CODEX_HOME/auth.json`. Treat that file like a password.

## Why

Codex supports cached ChatGPT login credentials, but exposes one active login at
a time. Logging out and completing the browser flow for every account switch is
slow. `codex-switch` stores multiple profiles in an encrypted local vault and
atomically projects the selected profile into the existing Codex home.

## Security model

- A random 256-bit vault key is stored in macOS Keychain, Windows Credential
  Manager, Linux Secret Service, or Windows DPAPI when running inside WSL2.
- Account bundles are encrypted at rest with XChaCha20-Poly1305.
- Only the active account is present in the Codex plaintext file store.
- Tokens are never printed by commands, JSON output, or diagnostics.
- Switches use a cross-process lock, compare-before-replace checks, and a
  recovery journal.
- The tool fails closed when the operating-system credential store is
  unavailable. It never falls back to a plaintext multi-account store.

The threat model trusts the current operating-system user. It reduces accidental
leaks, cross-user access, and unsafe writes; it cannot protect credentials from a
malicious process already running as the same user.

## Desktop app

[Download Codex Switch](https://github.com/SilkageNet/codex-switch/releases/latest)
for macOS 13+ (Apple Silicon or Intel) or Windows x64 (WebView2).

<img src="desktop/docs/overview.png" width="354" alt="Codex Switch desktop overview with three demo accounts, quota bars, and a token activity chart">

The screenshot uses synthetic account and usage data.

The tray shows the current Codex account's remaining quota. Open it to switch
accounts or check quota, reset times, credits, and token activity across saved
accounts. Use the logo for the overview. Settings includes the refresh interval,
language, appearance, and optional Auto Wake. The desktop app shares the CLI's
encrypted vault and local project recovery.

See the [desktop guide](desktop/README.md) for setup, screenshots, and platform
requirements. On Linux and WSL, use the CLI.

## Install the CLI

[Release archives](https://github.com/SilkageNet/codex-switch/releases/latest)
are available for macOS, Linux, and Windows. CLI checksums are in
`checksums.txt`. You can also install from source:

```bash
go install github.com/SilkageNet/codex-switch/cmd/codex-switch@latest
codex-switch version
```

Adding accounts and querying live usage require an official Codex CLI that this
process can launch. On macOS, `codex-switch` checks `PATH` first and then the
official Codex and ChatGPT application bundles in `/Applications` and
`~/Applications`, including the nested CLI layout used by current ChatGPT.app
releases. On Windows, install the
[standalone Codex CLI](https://learn.chatgpt.com/docs/codex/cli); the executable
bundled inside the Codex desktop app's WindowsApps package cannot be launched by
external processes. Verify the installation with `codex --version` before using
those commands. `CODEX_BINARY` and `--codex-binary` remain explicit overrides.

WSL2 is supported by the Linux archive. It uses the Windows user's DPAPI
protection through the built-in `powershell.exe`; a Linux desktop Secret Service
session is not required.

## Quick start

```bash
# Initialize the encrypted vault and enable Codex's file credential store.
codex-switch init --enable-file-store

# Preserve the login already active in Codex.
codex-switch account import-current personal

# Add another account through the official Codex login flow.
codex-switch account add work --device-auth

# Inspect and switch. Close Codex before switching, then restart it.
codex-switch account list
codex-switch account usage work
codex-switch account wake work
codex-switch use work
codex-switch current

# Detect or reconcile a login performed directly in Codex.
codex-switch sync --check
codex-switch sync

# Inspect Codex's local project migration after an app update.
codex-switch project status
```

Use `codex-switch doctor` before reporting a problem. Machine-readable output is
available on commands with `--json`.

## Usage without switching

`codex-switch` can inspect every saved account through the official Codex App
Server without making that account active:

```bash
# Query the active managed account now.
codex-switch account usage

# Query one saved account, or all accounts in a reliable sequence.
codex-switch account usage work
codex-switch account usage --all

# Refresh all rows in the compact account table.
codex-switch account list --refresh

# Work offline with the last successful snapshots.
codex-switch account list --cached
codex-switch account usage work --cached
```

Normal `account list` calls refresh only missing snapshots or snapshots older
than five minutes. Explicit `--refresh` queries every account. Failed queries
are retried up to three times with backoff, and multi-account refreshes run in a
reliable sequence instead of starting several Codex App Servers at once. Each
query runs in an isolated temporary `CODEX_HOME`; it does
not switch `$CODEX_HOME/auth.json`, sessions, plugins, or UI state. The cache
contains usage numbers and public account metadata only, never tokens.

The compact list preserves the last successful values when a refresh fails,
shows an error summary in the `ERROR` column, and prints the complete redacted
error below the table. The last failure is retained in the local usage cache so
`--cached` remains diagnostic after the failing process exits.

The compact list shows the next automatic reset for each quota window and a
`CREDITS` column with the remaining credit balance when Codex provides it. Its
`RESETS` column is separate: it reports earned manual rate-limit resets and the
nearest known expiration. `account usage <alias>` shows the exact credit balance,
local reset times, and each returned earned-reset grant and expiry.
The authoritative earned-reset count can be present even when the service omits
or caps its detail rows.

To start an idle quota window without switching accounts, explicitly send one
minimal request:

```bash
codex-switch account wake work
# Equivalent, more descriptive spelling:
codex-switch account start-window work
```

The command always targets exactly one saved alias and intentionally consumes a
small amount of that account's Codex allowance. It does not retry the model
request. Codex runs with a fixed short prompt, low reasoning, no persisted
session, an empty temporary workspace, a read-only sandbox, and no user config,
rules, plugins, or MCP servers. After the request completes, `codex-switch`
refreshes the usage snapshot so the returned reset time can be inspected. The
service, not `codex-switch`, remains authoritative about when a window starts.

## Commands

```text
codex-switch init
codex-switch current
codex-switch status
codex-switch sync [--check] [--prefer-live] [--as <alias>]
codex-switch doctor
codex-switch project status
codex-switch project repair [--force]
codex-switch use <alias>
codex-switch deactivate
codex-switch select

codex-switch account add <alias>
codex-switch account import-current <alias>
codex-switch account list [--refresh|--cached]
codex-switch account usage [alias] [--all] [--cached]
codex-switch account wake <alias>
codex-switch account show <alias>
codex-switch account rename <old> <new>
codex-switch account reauth <alias>
codex-switch account remove <alias>

codex-switch vault export --output backup.cxs
codex-switch vault import --input backup.cxs
codex-switch vault rotate-key
codex-switch update [--check]
```

## Logins changed outside codex-switch

The live `$CODEX_HOME/auth.json` is the source of truth for the active account.
`current`, `status`, `account list`, `account show`, and the default
`account usage` selection inspect that live identity instead of trusting the
last account recorded by `codex-switch`.

If you log in directly through Codex, inspect and safely adopt the change with:

```bash
codex-switch sync --check
codex-switch sync
```

When the live login belongs to another saved profile, `sync` repairs the active
pointer and adopts only a provably newer credential generation. An unmanaged
login can be preserved with `codex-switch sync --as <alias>`. If generations
cannot be ordered, the tool leaves both sides unchanged until you explicitly
run `codex-switch sync --prefer-live`.

Running `codex-switch use <alias>` when that alias is already live performs the
same safe reconciliation without rewriting `auth.json`, closing Codex, or
requiring a restart. A real switch to a different account still requires Codex
to be stopped.

Recent Codex desktop releases moved canonical thread-to-project membership into
the App Server state database while the desktop still consumes a local project
catalog during startup. `codex-switch` keeps a credential-free shared catalog
under `CODEX_SWITCH_HOME`. A normal `use` captures that catalog when it is
healthy and restores it when an account change removes the desktop projection;
it then reconciles any pending legacy IDs through the official App Server
protocol. No separate `project repair` is required in the normal closed-app
switch flow. Every desktop-state change is backed up before replacement.

## What a switch changes

Normal account switches modify only:

- `$CODEX_HOME/auth.json`
- `codex-switch`'s own state and encrypted vault

When Codex reports an incomplete or missing local-project projection, a switch
performed while Codex is closed may additionally restore the credential-free
desktop project catalog, restore `threads.project_id` through the official App
Server, and update the backed-up desktop migration checkpoint. It does not copy
projects or sessions into per-account homes.

An account-usage query may persist an officially refreshed credential generation
back to the encrypted vault. If the queried profile is active, the same
generation is safely reconciled into `$CODEX_HOME/auth.json`; no account selection
or Codex-owned state changes.

`account wake` has the same credential-isolation behavior, but additionally
creates one ephemeral Codex turn for the selected saved profile and records its
`lastUsedAt` timestamp. It never replaces the selected live account or writes a
session into the shared `CODEX_HOME`.

Initialization may make a one-time, backed-up change to
`$CODEX_HOME/config.toml` to set `cli_auth_credentials_store = "file"`.
`codex-switch` does not rewrite rollout/session history or Codex configuration
during a switch.

## Documentation

- [Architecture](docs/architecture.md)
- [Security](docs/security.md)
- [Compatibility](docs/compatibility.md)
- [Troubleshooting](docs/troubleshooting.md)

The design was informed by the MIT-licensed
[CC Switch](https://github.com/farion1231/cc-switch), especially its handling of
Codex CLI refresh-token rotation. This project is an independent, narrower
implementation and does not include CC Switch's provider routing or proxy stack.

## License

MIT
