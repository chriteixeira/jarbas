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

- A Setup screen on the first start, where you check which CLIs Mirante may use and which features it may turn on. Nothing runs until you save it, and Home's `4 Settings` opens it again.
- Discovery of Claude Code, Codex, and OpenCode sessions, for the CLIs you checked. OpenCode support is experimental (a label on the Setup screen and Home): it passes the automated tests but has not been run against a real OpenCode yet.
- A Home screen, where Mirante starts: a small mountain in terminal art, Mirante's version, a table that shows for Claude Code, Codex, and OpenCode whether the program is installed, its version, how many sessions Mirante knows, and the last use, one line about the sync, and the areas to open (`1 Sessions`, `2 MCP servers`, `3 Skills`, `4 Settings`), with a short description of the focused area above the key hints. Home is read-only and stores nothing.
- A full-screen session list (the Sessions area) with search and a details panel.
- An MCP servers area that lists the user-level MCP servers of Claude Code and Codex, one row per server with its type and the CLIs that have it (`Claude, Codex`), once you check Read MCP servers in Settings (names and types only). It is read-only and stores nothing.
- A Skills area that lists the user-level skills of Claude Code and Codex, one row per skill name with the CLIs that have it (`Claude, Codex`) and where it comes from (`own`, `synced` from your claude.ai account, or `built-in` to Codex), once you check Read skills in Settings. It lists folder names only and never opens a skill file. When a name is in both CLIs and they have it from different places, the Source cell says `mixed` and `?` lists each CLI with its own sources. A scrolling list with a selection: the description bar explains where the selected skill comes from, and `?` opens the longer text. It is read-only and stores nothing.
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

To see the first-run Setup screen again without touching your real files, run `pnpm mirante:fresh`. It starts Mirante with a new, empty config and catalog in a temporary folder.

## Usage

Run `mirante` on a terminal to open the terminal UI. It is the same as `mirante tui`. It starts on Home. The first time, it shows the Setup screen (see First run). Afterwards, press Enter on an area, or its number, to open it, and Escape to come back to Home. A one-line description of the focused option sits between two dividers at the bottom of Home and Setup, and `?` opens the longer explanation as a popup above the hint line, with the screen still visible above it.

The Sessions area shows the sessions of the folder you started it in and everything below it. If that folder has none, it starts with all sessions and says so on the status line. `mirante --global` (or `mirante tui --global`) shows the entire machine, and `mirante --path <folder>` shows another folder and below. Press `s` to switch between that folder and all sessions. Sync is always for the whole machine; the folder only filters what the screen shows.

### First run

The first time, `mirante` shows the Setup screen. It starts with the same header as Home (the mountain art, Mirante's version, and the tagline) and a short welcome text that says what Mirante keeps (session metadata only, MCP server and skill names shown but not saved and never their contents, no copies of conversations, secrets, or tokens). The art goes first when the terminal is short, then the welcome text from its last line up. It has two lists:

- **CLIs**: Claude Code, Codex, and OpenCode (marked `experimental`). A CLI that is not on your `PATH` shows `(not found)` and can still be checked, so it works once it is installed.
- **Features**: Sync sessions, Read MCP servers, and Read skills.

Found, stable CLIs and Sync sessions start checked. OpenCode, Read MCP servers, and Read skills start unchecked. Space checks or unchecks, `?` explains the focused option, and Enter saves and goes to Home. `q` or Ctrl+C quits and saves nothing, and the screen comes back at the next start. Nothing runs before you save: no sync, no version check, no native CLI config file is read, and no skill folder is listed.

An action runs only when its CLI and its feature are both checked: sync needs the CLI and Sync sessions, the MCP servers area needs the CLI and Read MCP servers, the Skills area needs the CLI and Read skills. The version check on Home needs only the CLI. Opening a session is never gated by the setup. Unchecking something stops future runs and does not delete catalog entries.

To change your choices later, open `4 Settings` on Home. Escape leaves without saving, and Enter saves and refreshes Home. For scripts and terminals without the UI, `mirante config cli <name> on|off` and `mirante config feature <name> on|off` make the same choices, and `mirante sync` then syncs without asking anything. After the setup, `mirante list` and the UI start-up sync on their own while sync mode is `auto`. IDs for the CLI commands come from `mirante list`.

### Keys

Home:

| Key | What it does |
| --- | --- |
| Up, Down, `j`, `k` | Move between the areas |
| Enter | Open the selected area |
| `1` to `9` | Open that area directly (`1` Sessions, `2` MCP servers, `3` Skills, `4` Settings) |
| `?` | Show the details of the focused area in a popup; `?` or Escape closes it, and Up, Down, `j`, `k` scroll it |
| `r` | Sync, and run the version checks again |
| `q`, Ctrl+C | Quit |

The version checks run when Mirante starts (once the setup is saved) and again on `r`, and their results are kept in memory for that run. The MCP config files are read only when the MCP servers area opens. In the MCP servers area, Escape goes back to Home and `q` quits. The skill folders are listed only when the Skills area opens. In the Skills area, Up, Down, `j`, and `k` move the selection (the list scrolls), `?` opens the details of the selected skill (Escape or `?` closes them), Escape goes back to Home, and `q` quits.

Setup and Settings:

| Key | What it does |
| --- | --- |
| Up, Down, `j`, `k` | Move through both lists as one |
| Space | Check or uncheck |
| Enter | Save and go to Home |
| `?` | Show the details of the focused option in a popup; `?` or Escape closes it, and Up, Down, `j`, `k` scroll it |
| Escape | From Home's Settings, go back without saving. Nothing on the first start |
| `q`, Ctrl+C | Quit without saving |

Sessions area:

| Key | What it does |
| --- | --- |
| Up, Down, `j`, `k` | Move |
| PageUp, PageDown | Move a page |
| `g`, `G` | First, last |
| `/` | Search the title, folder name, branch, and agent (type `claude`, `codex`, or `opencode`). Enter keeps the filter, Escape clears it |
| Escape | Go back to Home (when there is no search or menu to cancel) |
| Enter | Open the session here, then return to the list |
| `o` | Open the "Open in" menu (here, here and quit, tmux window or split, iTerm2 tab or window) |
| `a` | Show or hide archived sessions |
| `s` | Switch between the folder and all sessions. The search and the archived toggle stay |
| `r` | Sync and reload the list, also in manual sync mode. It does not run the version checks again; Home's `r` does |
| `q`, Ctrl+C | Quit. While `r` is syncing, Ctrl+C waits up to 6 seconds for the write to finish; press it again to quit at once. |

In the "Open in" menu, Up, Down, `j`, and `k` move, a digit opens that item at once, Enter confirms, and Escape closes it. Escape in the list first clears a kept search, then goes back to Home. Going back to Home keeps the list's archived toggle, scope, and selection. The search is not kept: Escape clears it first, which also puts the selection on the first row. Renaming, archiving, and removing are CLI only.

Ctrl+Enter (open here and quit) and Shift+Enter (open in a new tmux window or iTerm2 tab) need a terminal that reports these keys. Known issue: they do not work reliably in iTerm2 yet.

## Commands

| Command | What it does |
| --- | --- |
| `mirante tui` | Open the terminal UI for the current folder and below. Bare `mirante` on a terminal does the same, also with `--global` or `--path`. |
| `mirante sync` | Find Claude Code, Codex, and OpenCode sessions and add them to the catalog. Asks nothing: it needs a saved setup (the Setup screen, or `mirante config cli` and `mirante config feature`) and syncs the CLIs that are checked together with Sync sessions. Without a saved setup it prints one line that says to run `mirante`, and exits with a non-zero code. Never imports projects in temporary directories. |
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
| `mirante config cli <name> <on\|off>` | Check or uncheck a CLI (`claude-code`, `codex`, or `opencode`), the same choice as the Setup screen. The first such command saves the setup with only what it names. Unchecking keeps the catalog entries. |
| `mirante config feature <name> <on\|off>` | Check or uncheck a feature: `sync` (Sync sessions), `mcp` (Read MCP servers), or `skills` (Read skills). |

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
| `--provider <provider>` | `add` | Required. `claude-code`, `codex`, or `opencode`. |
| `--session-id <id>` | `add` | Required. The native session ID. |
| `--purge` | `config cli <name> off` | Also delete the catalog entries that discovery added for that CLI. Entries you added with `mirante add` are kept. |
| `--project <dir>` | `add` | Required. The project directory. It must exist. |
| `--title <title>` | `add` | Required. The local title. |
| `--purpose <text>` | `add` | A local note about the session. |

Relative paths are resolved from the directory where you run the command.

## Privacy and safety

- **Metadata only.** Mirante stores the session ID, project folder, title, times, git branch, and session file size. It never copies conversation content.
- **Titles come from the provider.** A title that repeats your first prompt is dropped. This check is a best effort, not a proof. OpenCode titles are stored as OpenCode reports them.
- **Your choice first.** Mirante starts or reads nothing for a provider until you save the Setup screen, and then only for a CLI you checked, for the feature you checked. The one exception is opening a session: it always starts its CLI, whatever the setup says. `mirante config cli <name> off` withdraws a CLI. Add `--purge` to also delete the entries that discovery added.
- **The MCP servers screen reads two config files, only when you check Read MCP servers.** Without it no config file is opened, and the block says `MCP servers: not checked. Check a CLI and Read MCP servers in Settings.` A file is read only for a CLI that is checked too. With both checked, each time the MCP servers screen opens (never on Home) Mirante reads `~/.claude.json` (the user-level `mcpServers` only) and `~/.codex/config.toml` (the `mcp_servers` table only), or the same files in the folders named by `CLAUDE_CONFIG_DIR` and `CODEX_HOME` when those are set to absolute paths. Those files can hold secrets and account data, so only the server name, its type (`stdio`, `http`, `sse`, `ws`, `sdk`, or `unknown`), and whether a Codex server is `enabled = false` are taken from them. Commands, arguments, URLs, environment values, headers, tokens, project entries, and everything else are never shown, stored, or logged, and the files are never written. Server names are shown as written (terminal control characters replaced, cut to 40 cells). An entry whose `type` is not one of the known ones shows `unknown`. Per-project servers, plugin servers, claude.ai connectors, and OpenCode are not covered. `mirante config feature mcp off` turns it off.
- **The Skills area lists skill folders, only when you check Read skills.** Without it no skill folder is listed, and the area says `Skills: not checked. Check a CLI and Read skills in Settings.` Folders are listed only for a CLI that is checked too. With both checked, each time the Skills area opens (never on Home) Mirante lists `~/.claude/skills` and `~/.claude/skills/synced` for Claude Code (or the `skills` folder inside `CLAUDE_CONFIG_DIR` when that is an absolute path), and `~/.agents/skills`, `~/.codex/skills`, and `~/.codex/skills/.system` for Codex (the last two inside `CODEX_HOME` when that is an absolute path). It uses only directory listings and file-type checks: it checks that a `SKILL.md` is there and never opens it, so there is no description, and it keeps and shows only the folder name (terminal control characters replaced, cut to 40 cells) and where the skill comes from. No path, link target, or other folder name is shown. The listing is limited to 2000 ms and stops when you leave the area. Plugin skills, project skills, admin skills, Claude Code's bundled skills, and OpenCode are not covered. `mirante config feature skills off` turns it off.
- **Programs it starts.** The native CLI, to open a session, list sessions (`codex app-server`, `opencode api`), or read its version (`--version`, when Mirante starts and on `r` at Home, and only for a CLI you checked). `tmux` and `/usr/bin/osascript` for the tmux and iTerm2 targets. Always by absolute path, with an argument list, without a shell, and without added permission flags.
- **A check before opening.** A Claude Code or OpenCode session that the provider says no longer exists is not opened.
- **Your setup stays untouched.** Mirante never edits a native CLI's config. It runs no server and no background daemon, and leaves no port open. OpenCode itself may create or upgrade its own database when Mirante starts it.
- **Private files.** `~/.mirante/` is created with mode 0700 and its files with mode 0600.

## Known limitations

- **A new iTerm2 tab or window gets only your `PATH`, not the rest of your shell environment.** If you rely on variables such as `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `ANTHROPIC_BASE_URL`, `AWS_PROFILE`, or a proxy setting, a session opened there does not see them. It may not be found, or it may run with a different account, endpoint, or config folder. Open the session in the same terminal in that case.
- A new tmux window or split gets the tmux server's environment, which can differ from the pane you started Mirante in.
- The request for a new iTerm2 tab (project folder, session ID, and `PATH`) is visible in the process list to other users of the same machine.
- The first iTerm2 target makes macOS ask for Automation permission. Allow it in System Settings, Privacy & Security, Automation. The iTerm2 targets are off over ssh.
- If a command says the catalog is locked and no Mirante is running, delete the lock file it names.

## Files

- `~/.mirante/catalog.json`: your sessions and their labels.
- `~/.mirante/config.json`: the setup (whether it was saved, the checked CLIs and features, and when), sync mode, and the include and exclude lists. A config file from an earlier version has no setup, so the Setup screen comes first, and the first write to it (the first save, or any `mirante config` change) replaces it with the new format.

## License

MIT. See [LICENSE](LICENSE).

Discovery of Claude Code sessions uses the Claude Agent SDK, which is a separate dependency under Anthropic's own terms. Mirante does not redistribute it.
