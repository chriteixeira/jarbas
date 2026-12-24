# Changelog

All notable changes to Jarbas are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `jarbas backup create <file>` and `jarbas backup verify <file>` (experimental): copy your Claude Code, Codex, and OpenCode sessions, without credentials, into one file encrypted with your password, and check it.
- `jarbas backup list <file>` and `jarbas backup restore <file> --project <folder>` (experimental): see the Claude Code projects in a backup, and put back the ones you name, also into another folder with `--as`. Restore only adds files that are missing and never changes one that is there. `backup create` and `backup list` end with one line saying that only Claude Code sessions can be restored for now, when the backup holds files of other stores.
- Create a backup, a new row under Backup in Settings (experimental): it opens the Create page, which does what `jarbas backup create` does. The path starts as `~/jarbas-backup-<today>.jbk`; type the password twice and confirm after closing the CLIs. Escape stops the write and nothing is written.
- Restore from a backup, a new row under Backup in Settings (experimental): it opens the Restore page. Type the path of a backup file and its password, check the Claude Code projects to put back (Space or Enter), and restore them with the Restore button under the list after you confirm. For a project that moved, Jarbas can look for its folder under your home after you say Yes (folder names only, 4 levels, never hidden or personal folders such as Documents), or you pick or type another one (Tab completes it). The same rules as `jarbas backup restore`; Escape stops it and keeps what was restored, and from the first step goes back to Settings with your unsaved changes there kept.

### Changed

- The update check now also runs each time you return to Home, and asks npm at most once an hour instead of once a day.

## [0.1.1] - 2026-12-14

### Added

- Show usage limits, a new option in Settings (`jarbas config feature limits`): Jarbas asks Claude Code and Codex for your plan and usage limits when it starts, on `r`, after you save Settings, and when you come back from a session. The answer, email included, stays in memory until you quit. It is on by default, also for a setup saved before it existed.
- After an update that adds options which start checked, Home names them once, on one line, with the key that opens Settings to turn them off.
- Home shows each CLI's 5-hour and weekly usage in its row of the CLI table, in green, amber from 80%, and red from 95%, with when each resets when the terminal is wide enough. Never your email or organisation.
- Sessions warns on its status line when a 5-hour or weekly limit is at 80% or more, with the share and when it resets, at the right end of the line beside a message or the busy spinner (the message is cut first).

### Changed

- The Claude Code and Codex overviews no longer ask for your account each time they open: they show what Jarbas already read, and `r` there asks again. The account stays in memory until you quit, never on disk.
- When asking for the usage limits again fails, Home and the overview keep the last numbers: Home marks the CLI with a red `!`, and the overview says in red when the refresh failed.
- Home's CLI table no longer has the Installed and Last used columns. A CLI that is not installed shows `not found` as its version.
- On a short terminal (24 rows) the first Setup screen leaves out the logo, so the CLIs and Options frames and the welcome text still fit.

- Enter on a running session, and the jump row of the `o` menu, now say "Looking for the running session..." while they look, and Escape cancels the wait.
- While Jarbas is busy (a sync, an open, a save, or that wait), the status line shows a spinner and the key hints list only the keys that work then.
- A wrong value for `jarbas config` (such as `sync-mode sometimes`) now names the allowed values and no longer repeats what you typed.

### Fixed

- In the `o` menu, Enter pressed right after a move (in the same instant) opens the row the move reached, not the one before it.
- An empty Sessions list says to press `r` to sync, instead of telling you to quit and run `jarbas sync`.
- On an empty Sessions list the key hints no longer offer `enter open` and `o open in`, which had nothing to open.
- A search longer than the Sessions status line keeps its end and the cursor visible.

### Security

- A session opened in a new iTerm2 tab or window starts only when its CLI is the one Jarbas finds on that tab's `PATH`.
- Claude Code is not asked for your account while `DEBUG_CLAUDE_AGENT_SDK` is set: the SDK would write to the terminal and log the program's path.

## [0.1.0] - 2026-12-10

### Added

- Home says when a newer Jarbas is on npm, with the command to update. It checks at most once a day, and only with Check for updates on (`jarbas config update-check`).
- Home: select a CLI and press Enter to see its overview: how it is installed, its version, sessions, MCP servers, and skills.
- The Codex and Claude Code overviews show your account, plan, and usage limits in their own panels, filled in as they are read, with a status line while they load.
- Sessions marks the Claude Code sessions running right now as idle, busy, or waiting, and Home counts them. While Jarbas asks, a spinner says so and `r` does nothing until it ends. Turn it off with Show running sessions.
- Enter on a running Claude Code session switches to its tmux pane when Jarbas runs in the same tmux, or brings its iTerm2 tab to the front when it runs directly in iTerm2, and otherwise asks before it opens a second copy. In the `o` menu, a session that runs gets a first row, "Session already running. Jump to it", which does the same switch but never asks (it says so when it cannot switch); the other rows still open a copy without asking.

### Changed

- An option added by an update now starts checked for a setup you saved before: after upgrading from 0.0.1, Check for updates (one request a day to npm) and Show running sessions (starts `claude agents --json`) are on. Uncheck them in Settings or with `jarbas config`.
- A `config.json` or `catalog.json` written by a newer Jarbas no longer stops this one: settings, fields, and sessions of CLIs it does not know are ignored, and kept when it saves.
- `jarbas config show` prints the settings as they count, so an option that starts checked for an older setup shows as on.

### Fixed

- The Sessions list no longer says "Sync finished." for a sync that ran before you opened it. It says so only after `r` in the list.

## [0.0.1] - 2026-12-07

First version of Jarbas, a terminal workspace for coding-agent sessions.

### Added

- Finds Claude Code and Codex sessions across projects and keeps their metadata only. OpenCode support is experimental.
- Setup screen on the first start: choose which CLIs Jarbas may use and what it may read. Nothing runs before you save.
- Terminal UI with Home, Sessions, MCP servers, Skills, and Settings. Home is drawn right away, and the sync runs after it.
- Sessions: search, and open a session in the same terminal, in a new tmux window or split, or in a new iTerm2 tab or window.
- MCP servers and Skills: read-only lists of names and types.
- A page whose option is off asks to turn it on.
- Settings: the CLIs, and the options Read sessions, Read MCP servers, Read skills, and Sync on start (checked by default).
- Local titles and notes for sessions, plus archive and remove.
- Commands for scripts: `sync`, `list`, `show`, `add`, `rename`, `archive`, `unarchive`, `remove`, and `config`.
- A session ID must have the form its CLI uses: a UUID for Claude Code and Codex, `ses_` and letters and digits for OpenCode. `add --session-id`, opening a session, and sync refuse any other ID.
