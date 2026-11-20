# Mirante

Mirante (Portuguese for "lookout point") is a session workspace for native coding-agent CLIs. The goal is to find Claude Code and Codex conversations across projects, let you label and organise them, and open them in the real native CLI.

## Status

Early. Mirante keeps a local metadata catalog. You can register sessions by hand, and it can also find your existing Claude Code and Codex sessions for you (discovery, with your consent for each provider). Launching a session and a terminal UI are not built yet. Mirante never launches a session.

## Requirements

- Node.js 22.13 or newer
- pnpm

## Install and build

```sh
pnpm install --ignore-scripts
pnpm build
node dist/bin/mirante.js --help
```

During development you can run the TypeScript source directly with `pnpm mirante <command>`. The package is private and not published to npm.

## Commands

Running `mirante` with no command prints help.

```sh
# Register metadata for a native session (the session is not looked up)
mirante add --provider codex --session-id native-123 --project . --title "Auth work" --purpose "Fix login"

# List entries (archived ones are hidden unless --all is set)
# With discovery on, this first syncs the providers you consented to. --no-sync skips that.
mirante list
mirante list --search login --provider codex --project . --json
mirante list --all
mirante list --no-sync

# Show one entry by its Mirante catalog UUID
mirante show <id>
mirante show <id> --json

# Change the local title
mirante rename <id> "New title"

# Hide or restore an entry (local metadata only)
mirante archive <id>
mirante unarchive <id>

# Find native Claude Code and Codex sessions (asks for consent once per provider)
# Prints one line per provider, then the totals
mirante sync
mirante sync --yes
mirante sync --json

# Discovery settings
mirante config show
mirante config sync-mode <auto|manual>
mirante config include <add|remove> <path>
mirante config exclude <add|remove> <path>
mirante config consent <grant|revoke> [provider]
```

Providers are `claude-code` and `codex`. `--project` must be an existing directory; it is resolved to its real path and relative paths are resolved from the directory where you run the command.

## Discovery

`mirante sync` finds your existing Claude Code and Codex sessions across all projects and adds them to the catalog, so you do not have to `add` them by hand.

**Per-provider consent.** Each provider has its own consent, asked once. The first `mirante sync` explains what it will do for each provider that has no stored answer and asks. Your answers are stored in the config file. A stored `declined` is not asked again: `mirante sync` reports it and tells you how to change your mind, `mirante config consent grant <provider>`. `mirante sync --yes` grants every provider that has no stored answer and never overrides a stored `declined`. Without a terminal and without `--yes`, `mirante sync` syncs the providers that are already granted and reports the others as skipped. When none is granted it does nothing, says why, and exits with an error. Only providers with granted consent are listed, by `mirante sync` and by the automatic sync before `mirante list`. `mirante config consent <grant|revoke> [provider]` changes the answer for one provider, or for all of them when no provider is named.

**Claude Code.** Mirante calls the official Claude Agent SDK listing function (`listSessions`), which may read the beginning and end of your Claude Code conversation files to build its metadata. The saved title is the session's title as Claude Code reports it, which is either the one you set with `/rename` or one that Claude generated from the conversation. It does not need the `claude` program to be installed.

**Codex.** Mirante starts the local `codex` program in its app-server mode with plugins switched off (`codex app-server -c features.plugins=false`) and asks it for its session index. Mirante does not read Codex's conversation files itself, no prompt is sent, and no model is called. Codex may update its own housekeeping files in `~/.codex` when it is started. The saved title is the thread name Codex reports. A title that only repeats the first prompt is dropped, and the preview (the first prompt) is never saved. Only interactive sessions (started from the CLI or the VS Code extension) are imported. Sub-agent, ephemeral, and `exec` sessions are skipped. Archived Codex threads are not imported. Codex is asked for them only so that an entry you already have is not marked missing when you archive the thread in Codex. The program that is started is the absolute path found on `PATH`, never a bare name. Only absolute `PATH` entries are searched, so an empty or relative entry such as `.` never makes Mirante run a program from the current directory. The whole Codex listing has a 3 second deadline. If Codex does not answer, Mirante stops it at once (SIGTERM, then SIGKILL 0.3 seconds later), and the whole worst case, including every wait, stays under the 5 second budget per provider. As a last safeguard, if Mirante itself exits while `codex` is still running, it kills it. If Codex reports more sessions than Mirante reads (50 pages of 100), or repeats a page cursor, the sessions read so far are still added and refreshed, but nothing of Codex is marked missing, and Mirante warns: `codex returned more sessions than Mirante reads; missing sessions were not checked`.

**What is stored.** Mirante saves metadata only: session ID, project path, title, times, and git branch. It does not save prompts, previews, transcripts, Codex's own file paths, repository URLs, or commit hashes. Your answers are stored in the config file.

**The provider report.** `mirante sync` prints one line per provider before the totals, with the provider ID first:

```
claude-code: CLI found, 55 sessions
codex: CLI not found, skipped
```

The other forms are `codex: CLI found, consent declined, skipped (enable with: mirante config consent grant codex)`, `codex: CLI found, no consent yet, skipped` (no terminal and no `--yes`), and `codex: CLI found, listing failed (<error name and code>)`. The session count is the number of sessions the provider reported that could be stored, before project filters. `CLI found` means an executable named `claude` or `codex` was found in an absolute `PATH` directory. Mirante checks this without starting anything, and it does not report the path or a version. A check that fails or takes longer than 2 seconds counts as not found.

- Codex needs its program, so when `codex` is not found the provider is skipped, no consent question is asked, and the sync does not fail. If `codex` disappears between the check and the start, it is reported the same way.
- Claude Code does not need its program, so it is still listed, and still asked about, when `claude` is not found. The report only says the CLI was not found.
- A skipped or declined provider is not a failure and does not change the exit code. A provider that fails to list is reported, and the command exits with an error as before.

`mirante sync --json` prints one JSON object instead of the lines and the totals. It has `providers`, an array of `{ provider, cli, status, sessions?, detail? }`, `counts` with the totals, and `warnings`, an array of the same fixed warning texts that go to stderr (empty when there are none). `cli` is `found` or `not-found`, and `status` is one of `synced`, `not-installed`, `declined`, `no-consent`, or `failed`. `sessions` is present for `synced`. `detail` is present for `failed` only and holds the fixed reason (the error name and code, or the timeout), never a provider message. Nothing else goes to stdout. The consent text and the warnings also stay on stderr.

**Automatic sync.** After you consent, `mirante list` syncs first (sync mode `auto`). It never prompts and never prints the provider report. With no stored answer for any provider it prints a one-line hint on stderr. A granted provider whose CLI is needed and not found is skipped silently. If a sync fails, or the catalog is locked, `mirante list` prints a one-line warning on stderr and still shows the cached catalog. The listing, the project path resolution, and the filter resolution share a 5 second budget per provider. When it runs out, Mirante abandons the listing and shows the cached list. It does not cancel the underlying call. Before listing, only a provider that needs its CLI (Codex) is checked for it. A provider error is reported as a fixed message with the error name and code, never the provider's own message text, because that text could quote your conversation. Warnings and hints never go to stdout, so `--json` output stays parseable. Use `mirante list --no-sync` to skip it, or `mirante config sync-mode manual` to sync only when you run `mirante sync`.

**What a discovered entry holds.** The provider's title, created and last-activity times, and git branch are refreshed on every sync. A session with no such title is shown as `Untitled`, with its project directory name and the date of its last activity. Your own title, purpose, and archive flag are never overwritten by a sync. `firstSeenAt` is set once, when a sync first sees the session, and never moves. A session that Mirante saw before and that is no longer reported is marked `missing`. A session that was continued into a new one may show as missing, because Claude Code stops listing it. If a provider lists no sessions at all while the catalog holds entries of it that were seen, nothing is marked missing and both `mirante sync` and `mirante list` warn about it on stderr. Entries are never deleted by a sync. `mirante list` sorts by last native activity, newest first.

**Filters.** Programmatic sessions (SDK and headless runs) and projects inside a temporary directory are never imported. `TMPDIR` defines the temporary directory that is always excluded, in addition to `/tmp`, `/private/tmp`, `/var/folders`, and `/private/var/folders`. Use `mirante config include add <path>` to import only some projects, and `mirante config exclude add <path>` to leave some out. A project matches when it is the path or inside it, and exclude wins over include. Paths are stored absolute, and at sync time each path is also matched by its real path when it exists then, so a symlinked path or one created after you added it still works. A session you already have in the catalog is still refreshed even when a filter would now exclude it.

## Config file

The default config is `~/.mirante/config.json`. Use `--config <path>` to use another file. It does not follow `--catalog`. It holds your consent answer for each provider, the sync mode, and the include and exclude lists. The config is version 2. A version 1 config is read as is, its consent answer becomes the `claude-code` answer, and it is converted when Mirante next writes it. Reading it never creates it. It is written with the same safeguards as the catalog.

## Catalog file

The default catalog is `~/.mirante/catalog.json`. Use `--catalog <path>` to use another file. It is a program-level option, so it works before or after the command:

```sh
mirante --catalog ./data/catalog.json list
mirante list --catalog ./data/catalog.json
```

A relative `--catalog` path is resolved from the directory where you run the command. An empty path is rejected. The catalog is version 2. A version 1 catalog is read as is and converted when Mirante next writes it.

## Catalog safety

- Metadata only. Mirante never copies conversation content. Only `mirante sync` and an automatic sync before `mirante list` ask a provider for session metadata, and only after you consent for that provider: the Claude Agent SDK for Claude Code, and the local `codex` app-server for Codex. Nothing else reads provider files or starts a provider program, and Mirante never launches a session.
- Input is validated. Control characters and invisible formatting are rejected, session IDs cannot start with `-`, and project paths must be absolute directories that exist.
- The data directory is created with mode 0700 and the catalog and config with mode 0600, but only by a command that writes: `add`, a `sync` that changes something, or a `config` change. Commands that change an existing entry fail with "not found" without creating anything when the catalog is missing, and a sync that changes nothing writes nothing.
- Writes are atomic: a temporary file is written, synced, and renamed over the catalog, under an exclusive lock file. A held lock is never stolen.
- A catalog or config file that is a symlink or any other non-regular file is refused for both reads and writes. Writes through a symlinked data directory are refused; reads follow a symlinked data directory.
- An invalid or unsupported catalog or config is left unchanged and reported as an error.

## Not implemented yet

- Opening or resuming a session in the native CLI
- A terminal UI
