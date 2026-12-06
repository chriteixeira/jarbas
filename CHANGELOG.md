# Changelog

All notable changes to Jarbas are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- First version of Jarbas, a terminal workspace for coding-agent sessions.
- Finds Claude Code and Codex sessions across projects. OpenCode support is experimental.
- Terminal UI with Home, Sessions, MCP servers, Skills, and Settings.
- Setup screen on the first start: choose which CLIs and features Jarbas may use. Nothing runs before you save.
- Open a session in the same terminal, in a new tmux window or split, or in a new iTerm2 tab or window.
- Local titles and notes for sessions, plus archive and remove.
- MCP servers and Skills areas: read-only lists of names and types.
- Commands for scripts: `sync`, `list`, `show`, `add`, `rename`, `archive`, `unarchive`, `remove`, and `config`.
- Settings has a Sync on start option, checked by default.

### Changed

- `q` quits only on Home; on other screens use Escape to go back.
- A page whose feature is off asks to turn it on, instead of pointing to Settings.
- Every page draws its content in green framed panels, with a green selection mark and a one-line description above the key hints.
- "Sync sessions" is now called "Read sessions", and the Settings panel is called Options.
- Home shows the session count right after the Sessions label.
- A session ID must have the form its CLI uses: a UUID for Claude Code and Codex, `ses_` and letters and digits for OpenCode. `add --session-id`, opening a session, and sync refuse any other ID.
- `--project` errors no longer show the typed path.
- Jarbas draws its first screen right away and syncs after it.

### Fixed

- Reading the catalog or config file can no longer hang when the file is replaced by a named pipe.
