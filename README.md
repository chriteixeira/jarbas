# Mirante

<p align="center">
  <img src="assets/mirante.svg" alt="A lookout deck high above green mountains" width="160">
</p>

<p align="center">
  <a href="https://github.com/chriteixeira/mirante/actions/workflows/ci.yml"><img src="https://github.com/chriteixeira/mirante/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux-lightgrey" alt="Platform: macOS or Linux">
  <img src="https://img.shields.io/badge/status-alpha-orange" alt="Status: alpha">
</p>

Mirante is a terminal workspace for your coding-agent sessions. It finds your Claude Code, Codex, and OpenCode sessions across projects, lets you label them, and opens them in the real native CLI.

Status: alpha. The package is private and is not published to npm. OpenCode support is experimental: it is tested only against a fake OpenCode.

## Quick start

You need Node.js 22.13 or newer and pnpm, on macOS or Linux.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
alias mirante='node /path/to/mirante/dist/bin/mirante.js'   # use the real path of your clone
mirante
```

The first time, Mirante asks what it may read. Choose, then press Enter. Nothing runs before you save.

Mirante starts on Home, where you pick an area: Sessions, MCP servers, Skills, or Settings. The keys of each screen are shown on its last line, and `?` explains the selected item.

To run from source, use `pnpm mirante`. `pnpm mirante:fresh` shows the first-run screen again, with an empty config and catalog in a temporary folder.

## Commands

You can use Mirante in two ways. Run `mirante` alone for the terminal UI, which is the main way. Or run one of the commands below for a single action, which is useful in scripts. Renaming, archiving, and removing an entry are done with commands for now.

| Command | What it does |
| --- | --- |
| `mirante`, `mirante tui` | Open the terminal UI. |
| `mirante sync` | Find sessions of the checked CLIs. Needs a saved setup. |
| `mirante list` | List entries. Hides archived ones unless `--all`. Syncs first in `auto` mode. |
| `mirante show <id>` | Show one entry. IDs come from `list`. |
| `mirante add` | Register a session by hand. Mirante does not check it exists. |
| `mirante rename <id> <title>` | Change the local title. |
| `mirante archive <id>`, `unarchive <id>` | Hide or restore an entry. |
| `mirante remove <id>` | Delete one entry. The native session is not touched. |
| `mirante config show` | Print the config as JSON. |
| `mirante config sync-mode <auto\|manual>` | Choose whether `list` and the UI start-up sync first. |
| `mirante config include\|exclude <add\|remove> <path>` | Import only some projects, or leave some out. Exclude wins. |
| `mirante config cli <name> <on\|off>` | Check or uncheck `claude-code`, `codex`, or `opencode`. |
| `mirante config feature <name> <on\|off>` | Check or uncheck `sync`, `mcp`, or `skills`. |

## Options

| Option | Applies to | What it does |
| --- | --- | --- |
| `--catalog <path>`, `--config <path>` | all | Use another catalog or config file. Defaults are in `~/.mirante/`. `--config` does not follow `--catalog`. |
| `--global`, `--path <folder>` | `tui` | Show the whole machine, or this folder and below (it must exist). Not together. |
| `--search <text>` | `list` | Match text in the ID, provider, native ID, project path, titles, or purpose. |
| `--provider <provider>` | `list`, `add` | `claude-code`, `codex`, or `opencode`. Required for `add`. |
| `--project <dir>` | `list`, `add` | Existing project directory. Required for `add`. |
| `--all`, `--no-sync` | `list` | Include archived entries. Skip discovery and show the cached catalog. |
| `--json` | `list`, `show`, `sync` | Print JSON. |
| `--session-id <id>`, `--title <title>`, `--purpose <text>` | `add` | The native session ID and the local title are required. The purpose is a local note. |
| `--purge` | `config cli <name> off` | Also delete the entries that discovery added for that CLI. |

## Privacy and safety

- Mirante keeps session metadata only. It never copies conversations.
- Nothing runs before you save the Setup screen.
- An action needs both its CLI and its feature checked. Opening a session always starts its CLI.
- MCP servers reads names and types only, never commands, URLs, or secrets.
- Skills lists folder names only and never opens a file.

The full detail is in [docs/privacy.md](docs/privacy.md).

## Known limitations

- A new iTerm2 tab or window gets only your `PATH`, not `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, or proxy settings. A session may then run with another account or config. Open it in the same terminal in that case.
- A new tmux window or split gets the environment of the tmux server, which can differ from your pane.
- The request for a new iTerm2 tab (folder, session ID, and `PATH`) is visible in the process list to other users of the machine. The first iTerm2 target makes macOS ask for Automation permission. The iTerm2 targets are off over ssh.
- Ctrl+Enter (open here and quit) and Shift+Enter (open in a new tmux window or iTerm2 tab) need a terminal that reports these keys. They do not work reliably in iTerm2 yet.
- OpenCode needs version 2.0 or newer, which is the `@opencode/cli` package. The `opencode-ai` package is 1.x and is not supported.
- If a command says the catalog is locked and no Mirante is running, delete the lock file it names.

## Config files

Mirante keeps two files of its own, in `~/.mirante/`. It never changes the files of a native CLI.

- `catalog.json`: the sessions Mirante found, with your titles and notes. Metadata only.
- `config.json`: what you allowed on the Setup screen, the sync mode, and the include and exclude lists.

A `config.json` from an earlier version has no setup. Mirante then shows the Setup screen first and replaces the file when you save.

## License

MIT. See [LICENSE](LICENSE).

Claude Code discovery uses the Claude Agent SDK, a separate dependency under Anthropic's own terms. Mirante does not redistribute it.
