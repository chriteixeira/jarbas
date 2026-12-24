# Jarbas

<p align="center">
  <a href="https://github.com/chriteixeira/jarbas/actions/workflows/ci.yml"><img src="https://github.com/chriteixeira/jarbas/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://www.npmjs.com/package/jarbas"><img src="https://img.shields.io/npm/v/jarbas" alt="npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux-lightgrey" alt="Platform: macOS or Linux">
  <img src="https://img.shields.io/badge/status-alpha-orange" alt="Status: alpha">
</p>

Jarbas is a terminal workspace for your coding-agent sessions. It finds your Claude Code, Codex, and OpenCode sessions across projects, lets you label them, and opens them in the real native CLI.

<p align="center">
  <img src="docs/demo.gif" alt="Jarbas showing Home, the session list, MCP servers, Skills and Settings, with invented data" width="800">
</p>

Status: alpha. OpenCode support is experimental: it is tested only against a fake OpenCode.

## Quick start

You need Node.js 22.13 or newer, on macOS or Linux.

```sh
npm install -g jarbas
jarbas
```

The install is large (about 340 MB). The Claude Agent SDK dependency includes the native Claude Code binary, which Jarbas never runs.

The first time, Jarbas asks what it may do: the CLIs, and the options Read sessions, Read MCP servers, Read skills, Show running sessions, and Show usage limits. Show running sessions is checked by default: Jarbas then asks Claude Code which of its sessions run right now (`claude agents --json`) and marks them in Sessions as idle, busy, or waiting. Show usage limits is also checked by default: Jarbas then asks Claude Code and Codex for your plan and usage limits. Sync on start and Check for updates are checked by default too. With Sync on start, Jarbas syncs your sessions each time it starts, and with it unchecked only when you press `r`. With Check for updates, Jarbas asks the npm registry at most once an hour whether a newer Jarbas is out, and Home then shows the command to update. Choose, then press Enter. Nothing runs before you save.

Jarbas starts on Home, where you pick an area: Sessions, MCP servers, Skills, or Settings. Settings holds what Jarbas may do and, under Backup, the pages that create a backup and restore from one (experimental, see below). You can also select an agent (Claude, Codex, or OpenCode) and press Enter for its overview: how it is installed, its version, its sessions, and its MCP servers and skills. The keys of each screen are shown on its last line, and `?` explains the selected item. While Jarbas is busy, a spinner says what it waits for, and the last line shows only the keys that work then.

### From source

You also need pnpm.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
alias jarbas='node /path/to/jarbas/dist/bin/jarbas.js'   # use the real path of your clone
jarbas
```

To run from source, use `pnpm jarbas`. `pnpm jarbas:fresh` shows the first-run screen again, with an empty config and catalog in a temporary folder.

## Commands

You can use Jarbas in two ways. Run `jarbas` alone for the terminal UI, which is the main way. Or run one of the commands below for a single action, which is useful in scripts. Renaming, archiving, and removing an entry are done with commands for now.

| Command | What it does |
| --- | --- |
| `jarbas`, `jarbas tui` | Open the terminal UI. |
| `jarbas sync` | Find sessions of the checked CLIs. Needs a saved setup. |
| `jarbas list` | List entries. Hides archived ones unless `--all`. Syncs first in `auto` mode. |
| `jarbas show <id>` | Show one entry. IDs come from `list`. |
| `jarbas add` | Register a session by hand. Jarbas does not check it exists. |
| `jarbas rename <id> <title>` | Change the local title. |
| `jarbas archive <id>`, `unarchive <id>` | Hide or restore an entry. |
| `jarbas remove <id>` | Delete one entry. The native session is not touched. |
| `jarbas config show` | Print the config as JSON. |
| `jarbas config sync-mode <auto\|manual>` | Choose whether `list` syncs first and whether the UI syncs right after its first screen. Settings shows it as Sync on start. |
| `jarbas config update-check <on\|off>` | Choose whether the UI asks npm, at most once an hour, for a newer Jarbas. Settings shows it as Check for updates. Other commands never check. |
| `jarbas config include\|exclude <add\|remove> <path>` | Import only some projects, or leave some out. Exclude wins. |
| `jarbas config cli <name> <on\|off>` | Check or uncheck `claude-code`, `codex`, or `opencode`. |
| `jarbas config feature <name> <on\|off>` | Check or uncheck `sync` (Read sessions), `mcp`, `skills`, `running` (Show running sessions), or `limits` (Show usage limits). |
| `jarbas backup create <file>`, `backup verify <file>` | Experimental. Write your CLI sessions into one encrypted file, or check such a file. See below. |
| `jarbas backup list <file>`, `backup restore <file> --project <folder>` | Experimental. List the Claude Code projects in a backup, or put the ones you name back. See below. |

### Backup (experimental)

`jarbas backup create <file>` copies the session folders of Claude Code (`~/.claude`), Codex (`~/.codex`), and OpenCode (`~/.local/share/opencode`), and Jarbas's own catalog and config, into one file. Credentials, settings, plugins, caches, and logs are left out. The file is encrypted with a password you type twice (or read from `--password-file`), and a lost password cannot be recovered. Close the CLIs while it runs. `jarbas backup verify <file>` reads the whole file and checks every part of it. It prints counts and sizes only.

`jarbas backup list <file>` prints each Claude Code project in the backup: its folder, its number of sessions, and its size. `jarbas backup restore <file> --project <folder>` puts back the projects you name (repeat `--project` for more): their sessions, and Claude Code's file history and session environment of those sessions. With `--as <folder>`, one project goes into another folder (it moved, or it is gone), and its sessions are changed to name that folder. The folder must exist. Restore only adds files that are missing: a file that is already there is kept as it is, and nothing is written through a link. Your current sessions are never touched. `backup create` and `backup list` end with one line when the backup holds files of Codex, OpenCode, or Jarbas: only Claude Code sessions can be restored for now.

The Create page writes a backup in the UI: open Settings (`4` on Home), move down to `Create a backup` under Backup, and press Enter. The path starts as `~/jarbas-backup-<today>.jbk` in your home folder; change it if you like (from the folder Jarbas runs in, or `~/` for your home) and press Enter. Jarbas checks the file first, as `backup create` does, then asks for the password twice and asks you to close the CLIs before it writes. It then shows the same lines as `backup create`, and the same note about what can be restored. Escape stops the write (nothing is written), and otherwise goes back one step; from the first step and from the result it goes back to Settings. The password is never shown and is forgotten when you leave the page.

The Restore page does the same as `backup list` and `backup restore` in the UI: in Settings, move down to `Restore from a backup` under Backup, and press Enter. Type the path of the backup file (from the folder Jarbas runs in, or `~/` for your home) and its password, then check the projects to put back with Space or Enter. When a project's folder is not on this machine, Jarbas first asks whether to look for the project folders: on Yes it reads folder names under your home, 4 levels deep (never hidden folders, `Library`, `node_modules`, Desktop, Documents, Downloads, Pictures, Music, or Movies), and keeps nothing. A folder it finds shows as `as <folder> (found)`, unchecked, and when several are found the row says how many. It also tries the same move on the other missing projects: if one project moved from `~/old/` to `~/code/`, the others under `~/old/` are looked for under `~/code/`. On No, `f` asks again later. `e` opens a project's folder dialog: pick a folder found for it, keep its own folder, or type another (Tab completes a folder name). Once a project is checked, the `[ Restore N projects ]` button shows under the list: move down onto it and press Enter, and Jarbas asks before it restores. The status line says that only Claude Code sessions can be restored for now, which other stores have files in the backup, and how many projects have no readable folder. Escape stops a read, a search, or a restore while it runs (the files already restored stay), and otherwise goes back. Escape on the first step or on the list of projects goes back to Settings, with any change you made there and did not save still in place. The password is never shown and is forgotten when you leave the page. Press `r` on Home afterwards to sync, so the restored sessions show in Sessions (with Read sessions checked for Claude Code).

## Options

| Option | Applies to | What it does |
| --- | --- | --- |
| `--catalog <path>`, `--config <path>` | all | Use another catalog or config file. Defaults are in `~/.jarbas/`. `--config` does not follow `--catalog`. |
| `--global`, `--path <folder>` | `tui` | Show the whole machine, or this folder and below (it must exist). Not together. |
| `--search <text>` | `list` | Match text in the ID, provider, native ID, project path, titles, or purpose. |
| `--provider <provider>` | `list`, `add` | `claude-code`, `codex`, or `opencode`. Required for `add`. |
| `--project <dir>` | `list`, `add` | Existing project directory. Required for `add`. |
| `--all`, `--no-sync` | `list` | Include archived entries. Skip discovery and show the cached catalog. |
| `--json` | `list`, `show`, `sync` | Print JSON. |
| `--session-id <id>`, `--title <title>`, `--purpose <text>` | `add` | The native session ID and the local title are required. The purpose is a local note. |
| `--purge` | `config cli <name> off` | Also delete the entries that discovery added for that CLI. |
| `--password-file <path>` | `backup` commands | Read the password from the first line of this file instead of asking. |
| `--project <folder>`, `--as <folder>` | `backup restore` | The project to restore, by the folder `backup list` prints (repeatable). Restore that one project into another existing folder. |

## Privacy and safety

- Jarbas keeps session metadata only. It never copies conversations, except into the encrypted file `jarbas backup create` or the Create page in Settings writes when you run it, and back from it with `jarbas backup restore` or the Restore page in Settings (experimental).
- Nothing runs before you save the Setup screen, except `jarbas backup`, which you start yourself.
- An action needs both its CLI and its feature checked. Opening a session always starts its CLI.
- MCP servers reads names and types only, never commands, URLs, or secrets.
- Skills lists folder names only and never opens a file.
- The Restore page looks for moved project folders under your home only after you answer Yes, each time: folder names only, a few levels deep, never hidden or personal folders such as Documents, and nothing is kept.
- Show running sessions starts `claude agents --json` in the UI only, when it starts, when you open Sessions, on `r`, on Enter on a running session, and on the jump row of the `o` menu. It uses the session ID, the process ID, and the status, keeps them in memory only, and sends no prompt. Claude Code only for now. Enter on a running session first asks again, then switches to its tmux pane or brings its iTerm2 tab to the front (it asks the system which terminal the process uses with `ps`, then tmux for its panes or iTerm2 for its tabs), or asks before it opens a second copy. Press Escape to cancel while it looks. The `o` menu of a running session starts with the row "Session already running. Jump to it": it asks again with the same command, then switches the same way, but never asks and opens nothing (it says when it cannot switch). The other rows of the menu open a copy without asking.
- Check for updates is the only time Jarbas itself uses the network: one request to the npm registry for the newest version number, at most once an hour (when the UI starts and each time you come back to Home; on every such visit when its cache file cannot be written), in the UI only. npm sees your IP address. Nothing about your sessions or machine is sent.
- Show usage limits asks Claude Code, then Codex, for your account, plan, and usage limits, in the UI only: when it starts (after the sync), on `r` on Home or in Sessions (after the sync), when you come back from a session opened in this terminal, and after you save Settings. Never on a timer, never two at once. With it off, an overview of Claude Code or Codex asks its own CLI when it opens with nothing read yet. On an overview, `r` asks that CLI again. The answer, email and organisation included, stays in memory until you quit, is never written to disk, and is shown on that CLI's overview only. Home shows only the share used of the 5-hour and weekly windows in each CLI's row, with when they reset when the terminal is wide enough, and a red `!` when asking again failed. Sessions shows a window at 80% or more, with its share and when it resets, at the right end of its status line, beside a message or the busy spinner (the message is cut first, then the reset times go), or at the left when the line has nothing else to say. For Claude Code this uses an experimental SDK method, with your settings, hooks, and MCP servers not loaded, and it is not asked at all while `DEBUG_CLAUDE_AGENT_SDK` is set.

The full detail is in [docs/privacy.md](docs/privacy.md).

## Known limitations

- A new iTerm2 tab or window gets only your `PATH`, not `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, or proxy settings. A session may then run with another account or config. Open it in the same terminal in that case.
- A new tmux window or split gets the environment of the tmux server, which can differ from your pane.
- The request for a new iTerm2 tab (folder, session ID, and `PATH`), and the terminal name of a running session Jarbas brings to the front, are visible in the process list to other users of the machine. The first iTerm2 target or switch to an iTerm2 tab makes macOS ask for Automation permission. The iTerm2 targets and the switch to an iTerm2 tab are off over ssh.
- Ctrl+Enter (open here and quit) and Shift+Enter (open in a new tmux window or iTerm2 tab) need a terminal that reports these keys. They do not work reliably in iTerm2 yet.
- The tmux targets need tmux 3.0 or newer.
- Enter on a running session switches to it only when Jarbas runs inside the same tmux server as that session, or when the session runs directly in an iTerm2 tab or split (not over ssh). A session in tmux inside iTerm2 is reached only when Jarbas runs in that tmux. Elsewhere, and for the tab Jarbas runs in, it asks before it opens a second copy.
- OpenCode needs version 2.0 or newer, which is the `@opencode/cli` package. The `opencode-ai` package is 1.x and is not supported.
- If a command says the catalog is locked and no Jarbas is running, delete the lock file it names.

## Troubleshooting

### The tmux options fail with "Cannot open in tmux"

Jarbas opens a tmux window by running `tmux new-window`, which talks to your tmux server through a socket file. If that file was deleted or replaced while the server kept running, no tmux command can reach the server, although your open windows still work. On macOS this happens when the system cleans `/tmp`.

Check it in a tmux pane:

```sh
tmux ls
```

If it says `no server running`, tell the server to create its socket again. This keeps your sessions:

```sh
kill -USR1 "$(echo "$TMUX" | cut -d, -f2)"
tmux ls
```

To stop it from happening again, keep the socket out of `/tmp`. Add this to your shell profile, create the folder, and restart tmux:

```sh
export TMUX_TMPDIR="$HOME/.tmux-sockets"
```

## Config files

Jarbas keeps three files of its own, in `~/.jarbas/`. It never changes the files of a native CLI.

- `catalog.json`: the sessions Jarbas found, with your titles and notes. Metadata only.
- `config.json`: what you allowed on the Setup screen, the sync mode, the update check, the include and exclude lists, and which new options Home has already named.
- `update.json`: the newest version npm reported and when it was asked. It is written only with Check for updates on, next to `config.json` (it follows `--config`).

A `config.json` older than 0.0.1 has no setup. Jarbas then shows the Setup screen first and replaces the file when you save. An option added by an update starts checked for a setup saved before it existed. Today that is Check for updates (at most one request an hour to the npm registry), Show running sessions (starts `claude agents --json`), and Show usage limits (starts `claude` and `codex app-server` to ask for your plan and usage limits). Uncheck them in Settings, or with `jarbas config update-check off`, `jarbas config feature running off`, and `jarbas config feature limits off`. On the first start after such an update, Home names these options on one line, once, with the key that opens Settings. Before the first save, nothing runs.

## Feedback

Found a bug or have an idea? [Open an issue](https://github.com/chriteixeira/jarbas/issues/new/choose). Please leave out session titles, prompts, and folder paths. For a security problem, see [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).

Claude Code discovery uses the Claude Agent SDK, a separate dependency under Anthropic's own terms. Jarbas does not redistribute it.
