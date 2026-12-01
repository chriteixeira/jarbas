# Mirante

<p align="center">
  <img src="assets/mirante.svg" alt="A lookout deck high above green mountains" width="160">
</p>

<p align="center">
  <a href="https://github.com/chriteixeira/mirante/actions/workflows/ci.yml"><img src="https://github.com/chriteixeira/mirante/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <img src="https://img.shields.io/badge/version-0.0.0-blue" alt="Version 0.0.0">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux-lightgrey" alt="Platform: macOS or Linux">
  <img src="https://img.shields.io/badge/status-alpha-orange" alt="Status: alpha">
</p>

Mirante is a terminal workspace for your coding-agent sessions. It finds your Claude Code, Codex, and OpenCode sessions across projects, lets you label and organise them, and opens them in the real native CLI.

Status: alpha. The package is private and is not published to npm.

## Features

- Discovery of Claude Code, Codex, and OpenCode sessions, with consent asked once per provider. OpenCode support is experimental: it passes the automated tests but has not been run against a real OpenCode yet.
- A full-screen session list with search and a details panel.
- An Inventory screen (`i`) that shows, for Claude Code, Codex, and OpenCode, whether the program is installed, its version, how many sessions Mirante knows, and the last use. It is read-only and stores nothing.
- Open a session in place, open it and quit Mirante, open it in a new tmux window or split, or in a new iTerm2 tab or window.
- Labels: rename a session and archive or unarchive it.
- Metadata only. Mirante does not copy conversation content.

## Requirements

- Node.js 22.13 or newer and pnpm
- macOS or Linux. Windows is not tested.
- `claude`, `codex`, or `opencode` on your `PATH` to open a session. `codex` on your `PATH` for Codex discovery, and `opencode` 2.0 or newer for OpenCode discovery. OpenCode 2.x is the `@opencode/cli` package (the `opencode-ai` package is 1.x). With pnpm its install script must run, or `opencode` is only a placeholder.
- macOS and iTerm2 for the iTerm2 targets. Running inside tmux for the tmux targets.

## Install

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
node dist/bin/mirante.js --help
```

To get a `mirante` command, add an alias to your shell profile. Use the real path of your clone:

```sh
alias mirante='node /path/to/mirante/dist/bin/mirante.js'
```

During development you can run the TypeScript source with `pnpm mirante <command>`.

## Usage

Run `mirante` on a terminal to open the terminal UI. It is the same as `mirante tui`.

The UI shows the sessions of the folder you started it in and everything below it. If that folder has none, it starts with all sessions and says so on the status line. `mirante --global` (or `mirante tui --global`) shows the entire machine, and `mirante --path <folder>` shows another folder and below. Press `s` to switch between that folder and all sessions. Sync is always for the whole machine; the folder only filters what the screen shows.

The first time, run `mirante sync`. It asks for your consent for each provider, then adds the sessions it finds to the catalog. After that, `mirante list` and the UI start-up sync on their own while sync mode is `auto`. IDs for the CLI commands come from `mirante list`.

### Keys

| Key | What it does |
| --- | --- |
| Up, Down, `j`, `k` | Move |
| PageUp, PageDown | Move a page |
| `g`, `G` | First, last |
| `/` | Search the title, folder name, branch, and agent (type `claude`, `codex`, or `opencode`). Enter keeps the filter, Escape clears it |
| Enter | Open the session here, then return to the list |
| `o` | Open the "Open in" menu (here, here and quit, tmux window or split, iTerm2 tab or window) |
| `a` | Show or hide archived sessions |
| `s` | Switch between the folder and all sessions. The search and the archived toggle stay |
| `i` | Open the Inventory screen. `i` or Escape goes back to the list as it was |
| `r` | Sync and reload the list, also in manual sync mode |
| `q`, Ctrl+C | Quit. While `r` is syncing, Ctrl+C waits up to 6 seconds for the write to finish; press it again to quit at once. |

In the "Open in" menu, Up, Down, `j`, and `k` move, a digit opens that item at once, Enter confirms, and Escape closes it. Escape in the list also clears a kept search. Renaming, archiving, and removing are CLI only.

Ctrl+Enter (open here and quit) and Shift+Enter (open in a new tmux window or iTerm2 tab) need a terminal that reports these keys. Known issue: they do not work reliably in iTerm2 yet.

## Commands

| Command | What it does |
| --- | --- |
| `mirante tui` | Open the terminal UI for the current folder and below. Bare `mirante` on a terminal does the same, also with `--global` or `--path`. |
| `mirante sync` | Find Claude Code, Codex, and OpenCode sessions and add them to the catalog. Asks for consent once per provider. Never imports projects in temporary directories. |
| `mirante list` | List catalog entries. Archived ones are hidden unless you use `--all`. Syncs first when sync mode is `auto`. |
| `mirante show <id>` | Show one entry by its Mirante ID. |
| `mirante add` | Register a session by hand. Mirante does not check that the native session exists. |
| `mirante rename <id> <title>` | Change the local title. |
| `mirante archive <id>` | Hide an entry. This changes local metadata only. |
| `mirante unarchive <id>` | Restore a hidden entry. |
| `mirante remove <id>` | Delete one catalog entry. The native session is not touched. A later sync adds it again. |
| `mirante config show` | Print the current config as JSON. |
| `mirante config sync-mode <auto\|manual>` | Choose whether `mirante list` and the UI start-up sync first. `r` in the UI always syncs. |
| `mirante config include <add\|remove> <path>` | Import only the listed projects. Applies to new sessions. |
| `mirante config exclude <add\|remove> <path>` | Leave the listed projects out. Exclude wins over include. Applies to new sessions. |
| `mirante config consent <grant\|revoke> [provider]` | Change consent for one provider, or for all when none is named. Revoking alone keeps the entries. |

Providers are `claude-code`, `codex`, and `opencode`.

## Options

| Option | Applies to | What it does |
| --- | --- | --- |
| `--catalog <path>` | all commands | Use another catalog file. Default `~/.mirante/catalog.json`. |
| `--config <path>` | all commands | Use another config file. Default `~/.mirante/config.json`. It does not follow `--catalog`. |
| `--global` | `tui` | Show the sessions of the entire machine, not only the current folder. Cannot be used with `--path`. |
| `--path <folder>` | `tui` | Show the sessions of this folder and below. The folder must exist. |
| `--search <text>` | `list` | Match text in the Mirante ID, provider, native session ID, project path, your title, the provider title, or the purpose. Ignores case. It does not match the branch. |
| `--provider <provider>` | `list` | Show only `claude-code`, `codex`, or `opencode`. |
| `--project <dir>` | `list` | Show only one project. The directory must exist. |
| `--all` | `list` | Include archived entries. |
| `--no-sync` | `list` | Skip discovery and show the cached catalog. |
| `--json` | `list`, `show`, `sync` | Print JSON. |
| `--yes` | `sync` | Grant consent to every provider with no stored answer, without asking. A stored "declined" is kept. |
| `--provider <provider>` | `add` | Required. `claude-code`, `codex`, or `opencode`. |
| `--session-id <id>` | `add` | Required. The native session ID. |
| `--purge` | `config consent revoke` | Also delete the catalog entries that discovery added for the provider (for all providers when none is named). Entries you added with `mirante add` are kept. |
| `--project <dir>` | `add` | Required. The project directory. It must exist. |
| `--title <title>` | `add` | Required. The local title. |
| `--purpose <text>` | `add` | A local note about the session. |

Relative paths are resolved from the directory where you run the command.

## Privacy and safety

- Mirante stores metadata only: session ID, project path, title, times, git branch, and session file size. It does not copy conversation content.
- The title comes from the provider. It can be your own `/rename` title or one the provider generated from the conversation. A title that repeats the first prompt is dropped. This check is a heuristic, not a proof. OpenCode gives no first prompt to compare with, so its titles are stored as OpenCode reports them.
- It reads a provider's sessions only after you consent for that provider. Revoking consent keeps the entries already in the catalog. Use `mirante config consent revoke --purge` (it deletes only entries that discovery added, never the ones you added with `mirante add`) or `mirante remove <id>` to delete them.
- It starts these programs, always by absolute path with an argument list and no shell: the native CLI (`claude`, `codex`, or `opencode`), `codex app-server` during Codex discovery, `opencode --version` and `opencode api ... --standalone` during OpenCode discovery and before opening an OpenCode session, `tmux` for the tmux targets, and `/usr/bin/osascript` for the iTerm2 targets. The Inventory screen also runs `<program> --version` for each found native CLI whose provider you gave consent to, and for no other (each provider's consent text names this run). It never adds permission flags.
- Before it opens a Claude Code or OpenCode session it asks the provider whether the session still exists, and refuses only when the provider says it does not. For OpenCode it also refuses when `opencode --version` shows the program is not version 2 or newer, and otherwise runs `opencode api session.get --standalone`. This check runs for any catalog entry of that provider, including one you added with `mirante add` or kept after revoking consent without `--purge`, because opening the session starts that CLI anyway. A timeout or a failure to start does not block the open. Nothing from the answer is stored.
- It never edits a native CLI's config. Mirante runs no server and leaves no port open, and it runs no background daemon. Every OpenCode `api` and `--session` call has `--standalone` (only `opencode --version`, which runs first, does not), so its own private server lives only for the duration of one command and OpenCode's background service is never started. OpenCode may create or update its own database and log files, and its first 2.x start can upgrade a 1.x database. A version 1 `opencode` gets a notice and is not listed.
- Mirante creates `~/.mirante/` with mode 0700 and writes its files with mode 0600. If the default directory is yours and has group or other permissions, the next write tightens it to 0700. A directory you choose with `--catalog` or `--config` is never changed.
- Writes use a lock file next to the data file (`catalog.json.lock`). It records the process ID and the time. A lock left by a process that is gone, or created before the machine last booted, is replaced on its own. A lock held by a running process is never taken. If a command says the catalog is locked and no Mirante is running, delete that lock file. In the UI a lock or a config or catalog that cannot be used shows a short fixed line on the status line (`Sync skipped: ... Run mirante sync`), never a path; `mirante sync` and `mirante list` print the full message with the path. A lock path that is not a regular file is never opened or removed. The next write removes leftover temporary files of an unfinished write once they are a minute old.
- The first iTerm2 target makes macOS ask for Automation permission. Allow it in System Settings, Privacy & Security, Automation.
- A new iTerm2 tab does not carry your shell environment, only `PATH`.
- The iTerm2 targets are off over ssh.

## Files

- `~/.mirante/catalog.json`: your sessions and their labels.
- `~/.mirante/config.json`: consent per provider, sync mode, and the include and exclude lists.

## License

MIT. See [LICENSE](LICENSE).

Discovery of Claude Code sessions uses the Claude Agent SDK, which is a separate dependency under Anthropic's own terms. Mirante does not redistribute it.
