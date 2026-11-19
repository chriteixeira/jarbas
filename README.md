# Mirante

Mirante (Portuguese for "lookout point") is a session workspace for native coding-agent CLIs. The goal is to find Claude Code and Codex conversations across projects, let you label and organise them, and open them in the real native CLI.

## Status

Early. Mirante keeps a local metadata catalog. You can register sessions by hand, and it can also find your existing Claude Code sessions for you (discovery, with your consent). Codex discovery, launching a session, and a terminal UI are not built yet. Mirante never launches anything native.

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
# With discovery on, this first syncs your Claude Code sessions. --no-sync skips that.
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

# Find native Claude Code sessions (asks for consent the first time)
mirante sync
mirante sync --yes

# Discovery settings
mirante config show
mirante config sync-mode <auto|manual>
mirante config include <add|remove> <path>
mirante config exclude <add|remove> <path>
mirante config consent <grant|revoke>
```

Providers are `claude-code` and `codex`. `--project` must be an existing directory; it is resolved to its real path and relative paths are resolved from the directory where you run the command.

## Discovery

`mirante sync` finds your existing Claude Code sessions across all projects and adds them to the catalog, so you do not have to `add` them by hand.

**Consent.** The first sync explains what it will do and asks. Mirante then calls the official Claude Agent SDK listing function (`listSessions`), which may read the beginning and end of your Claude Code conversation files to build its metadata. Mirante saves metadata only: session ID, project path, title, times, and git branch. The saved title is the session's title as Claude Code reports it, which is either the one you set with `/rename` or one that Claude generated from the conversation. Mirante does not save prompts or other conversation content. Your answer is stored in the config file. When consent is not already granted and the shell is not a terminal, `mirante sync` does nothing and exits with an error unless you pass `--yes`. A declined answer is remembered, and `mirante sync` asks again the next time.

**Automatic sync.** After you consent, `mirante list` syncs first (sync mode `auto`). It never prompts. With no stored consent it prints a one-line hint on stderr. If a sync fails, or the catalog is locked, `mirante list` prints a one-line warning on stderr and still shows the cached catalog. The listing, the project path resolution, and the filter resolution share a 5 second budget. When it runs out, Mirante abandons the listing and shows the cached list. It does not cancel the underlying call. A provider error is reported as a fixed message with the error name and code, never the provider's own message text, because that text could quote your conversation. Warnings and hints never go to stdout, so `--json` output stays parseable. Use `mirante list --no-sync` to skip it, or `mirante config sync-mode manual` to sync only when you run `mirante sync`.

**What a discovered entry holds.** The provider's title (the title you gave with `/rename`, or the one Claude generated), created and last-activity times, and git branch are refreshed on every sync. A session with no such title is shown as `Untitled`, with its project directory name and the date of its last activity. Your own title, purpose, and archive flag are never overwritten by a sync. `firstSeenAt` is set once, when a sync first sees the session, and never moves. A session that Mirante saw before and that is no longer reported is marked `missing`. A session that was continued into a new one may show as missing, because Claude Code stops listing it. If a provider lists no sessions at all while the catalog holds entries of it that were seen, nothing is marked missing and both `mirante sync` and `mirante list` warn about it on stderr. Entries are never deleted by a sync. `mirante list` sorts by last native activity, newest first.

**Filters.** Programmatic sessions (SDK and headless runs) and projects inside a temporary directory are never imported. `TMPDIR` defines the temporary directory that is always excluded, in addition to `/tmp`, `/private/tmp`, `/var/folders`, and `/private/var/folders`. Use `mirante config include add <path>` to import only some projects, and `mirante config exclude add <path>` to leave some out. A project matches when it is the path or inside it, and exclude wins over include. Paths are stored absolute, and at sync time each path is also matched by its real path when it exists then, so a symlinked path or one created after you added it still works. A session you already have in the catalog is still refreshed even when a filter would now exclude it.

## Config file

The default config is `~/.mirante/config.json`. Use `--config <path>` to use another file. It does not follow `--catalog`. It holds your consent answer, the sync mode, and the include and exclude lists. Reading it never creates it. It is written with the same safeguards as the catalog.

## Catalog file

The default catalog is `~/.mirante/catalog.json`. Use `--catalog <path>` to use another file. It is a program-level option, so it works before or after the command:

```sh
mirante --catalog ./data/catalog.json list
mirante list --catalog ./data/catalog.json
```

A relative `--catalog` path is resolved from the directory where you run the command. An empty path is rejected. The catalog is version 2. A version 1 catalog is read as is and converted when Mirante next writes it.

## Catalog safety

- Metadata only. Mirante never copies conversation content. Only `mirante sync` and an automatic sync before `mirante list` ask the Claude Agent SDK for session metadata, and only after you consent. Nothing else reads provider files, and Mirante never starts a provider or launches a session.
- Input is validated. Control characters and invisible formatting are rejected, session IDs cannot start with `-`, and project paths must be absolute directories that exist.
- The data directory is created with mode 0700 and the catalog and config with mode 0600, but only by a command that writes: `add`, a `sync` that changes something, or a `config` change. Commands that change an existing entry fail with "not found" without creating anything when the catalog is missing, and a sync that changes nothing writes nothing.
- Writes are atomic: a temporary file is written, synced, and renamed over the catalog, under an exclusive lock file. A held lock is never stolen.
- A catalog or config file that is a symlink or any other non-regular file is refused for both reads and writes. Writes through a symlinked data directory are refused; reads follow a symlinked data directory.
- An invalid or unsupported catalog or config is left unchanged and reported as an error.

## Not implemented yet

- Discovery of native Codex sessions
- Opening or resuming a session in the native CLI
- A terminal UI
