# Mirante

Mirante (Portuguese for "lookout point") is a session workspace for native coding-agent CLIs. The goal is to find Claude Code and Codex conversations across projects, let you label and organise them, and open them in the real native CLI.

## Status

Early. Only the manual metadata catalog exists today. You register a native session by hand, and Mirante stores a local label for it. Mirante does not read, validate, or launch anything native.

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

The catalog commands are top level. Running `mirante` with no command prints help.

```sh
# Register metadata for a native session (the session is not looked up)
mirante add --provider codex --session-id native-123 --project . --title "Auth work" --purpose "Fix login"

# List entries (archived ones are hidden unless --all is set)
mirante list
mirante list --search login --provider codex --project . --json
mirante list --all

# Show one entry by its Mirante catalog UUID
mirante show <id>
mirante show <id> --json

# Change the local title
mirante rename <id> "New title"

# Hide or restore an entry (local metadata only)
mirante archive <id>
mirante unarchive <id>
```

Providers are `claude-code` and `codex`. `--project` must be an existing directory; it is resolved to its real path and relative paths are resolved from the directory where you run the command.

## Catalog file

The default catalog is `~/.mirante/catalog.json`. Use `--catalog <path>` to use another file. It is a program-level option, so it works before or after the command:

```sh
mirante --catalog ./data/catalog.json list
mirante list --catalog ./data/catalog.json
```

A relative `--catalog` path is resolved from the directory where you run the command. An empty path is rejected.

## Catalog safety

- Metadata only. The catalog never reads provider session files and never starts a provider.
- Input is validated. Control characters and invisible formatting are rejected, session IDs cannot start with `-`, and project paths must be absolute directories that exist.
- The data directory is created with mode 0700 and the catalog with mode 0600, but only by `add`. Commands that change an existing entry fail with "not found" without creating anything when the catalog is missing.
- Writes are atomic: a temporary file is written, synced, and renamed over the catalog, under an exclusive lock file. A held lock is never stolen.
- A catalog file that is a symlink or any other non-regular file is refused for both reads and writes. Writes through a symlinked data directory are refused; reads follow a symlinked data directory.
- An invalid or unsupported catalog is left unchanged and reported as an error.

## Not implemented yet

- Discovery of native Claude Code and Codex sessions
- Opening or resuming a session in the native CLI
- A terminal UI
