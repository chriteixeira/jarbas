# Mirante

Mirante (Portuguese for "lookout point") is a session workspace for native coding-agent CLIs. The goal is to find Claude Code and Codex conversations across projects, let you label and organise them, and open them in the real native CLI.

## Status

Early. Mirante keeps a local metadata catalog. You can register sessions by hand, and it can also find your existing Claude Code and Codex sessions for you (discovery, with your consent for each provider). A terminal UI lists your sessions and opens one in its native CLI, in the same terminal, when you ask it to, and either returns to the list afterwards or quits. Inside tmux it can also open a session in a new tmux window or split, and in iTerm2 on macOS in a new iTerm2 tab or window (the iTerm2 part is not yet verified on a real machine).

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

Running `mirante` with no command opens the terminal UI when stdin and stdout are a terminal, and prints help otherwise.

```sh
# Open the terminal UI (see below); the same as bare `mirante` on a terminal
mirante tui
mirante --catalog ./data/catalog.json tui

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

**What is stored.** Mirante saves metadata only: session ID, project path, title, times, git branch, and, for Claude Code, the size of the session file in bytes as the SDK reports it. It does not save prompts, previews, transcripts, Codex's own file paths, repository URLs, or commit hashes. Your answers are stored in the config file.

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

## Terminal UI

`mirante tui`, or `mirante` with no command on a terminal, shows your sessions on a full-screen page (the terminal's alternate screen, so your scrollback is left alone). It needs an interactive terminal: without one, `mirante tui` fails with `mirante tui needs an interactive terminal`.

On start it syncs exactly as `mirante list` does: only providers you consented to, only in sync mode `auto`, and it never asks the consent question. Sync problems and the "discovery is off" hint appear on the status line above the key hints, not on stderr.

The page has two rounded boxes, a status line, and a line with the keys that work right now:

```
╭─ Sessions ─────────────────────────────── 3/102 ─╮
│   Date            Agent   Title          Folder  │
│ ────────────────────────────────────────────── │
│   24/11/26 14:30  Claude  Fix login      shop    │
│ > 23/11/26 18:45  Claude  TUI layout     mirante │
╰──────────────────────────────────────────────────╯
╭─ Details ────────────────────────────────────────╮
│ Title    TUI layout                              │
│ Folder   ~/project/mirante                       │
│ Created  20/11/26 10:12   Updated 23/11/26 18:45 │
│ Size     1.4 MB           Agent   Claude         │
╰──────────────────────────────────────────────────╯
 status line, or the search while you type
 enter open · o open in · / search · a archived · r sync · ↑↓ jk pgup pgdn g/G move · q quit
```

The **Sessions** box takes the full width and all the height the rest leaves. Its top border shows your position (for example `3/102`), and before it the kept search (`search: log`) and `archived shown` when those apply. Under a bold cyan header line with the column names and a dim rule, each row has aligned columns: `Date` (the last activity in your local time zone as `dd/MM/yy HH:mm` on a 24 hour clock, for example `24/11/26 14:30`), `Agent` (`Claude` or `Codex`), `Title` (your title, else the provider's, else `Untitled`), and `Folder` (the project folder name only, never the branch), newest first. The `Folder` column takes up to 40 percent of the row, at most 40 characters and never more than its longest visible value; the title keeps at least 20 characters when the width allows. Apart from the header, only the `Agent` cell is coloured: `Claude` in Claude orange, `Codex` in your terminal's default colour. The selected row, marked with `>`, is drawn inverted for both agents. An archived session shows `[archived]` at the end of its title column. Missing sessions are never shown, archived ones only when you ask. Long rows are cut at the edge of the box, and only the rows that fit are drawn; the list scrolls as you move.

The **Details** box shows the selected session and follows the selection: its title, its full project folder (your home folder shortened to `~`; a long folder is cut at its start so the last folder names stay), when the native session was created and last active, its size (Claude Code only, `-` when unknown), and its agent. For a Claude Code session the last line also ends with `Branch`: the stored branch name, `detached` when git reported `HEAD` (no branch checked out), or `-` when no branch is stored. A Codex session shows no `Branch` label and no value, so the box keeps its four lines for every session. On a wide terminal the last line reads `Size     1.4 MB           Agent   Claude         Branch  main`. Every value stays on one line, and a long branch is cut with `…`. On a narrower terminal `Branch` is left out first (a terminal narrower than about 65 columns, a little less for a short branch), then `Updated` and `Agent` (a terminal narrower than 52 columns).

The status line under the boxes shows sync notices and the result of the last open, and while you search it shows what you type. On a short terminal the parts go in this order (with no menu open): the Details box first (below 15 lines), then the header (below 6), then the borders (below 5), then the status line (below 3), then the last list row (below 2). The key hints stay the longest.

The key hints line shows the keys in bold cyan and what they do in dim text, and only what applies in the current mode: while you search it shows `enter keep · esc clear · ↑↓ pgup pgdn move` (letters are text then, so only the arrows and page keys move), and with a kept search the list line adds `esc clear`. `a` reads `hide archived` while archived sessions are shown. When the full line does not fit, the movement hint shrinks to `↑↓ jk move` (`↑↓ move` while searching) before anything is dropped. On a narrower terminal whole hints are dropped, never cut: movement first, then `r`, `a`, `o`, `esc`, `/`, and `enter`, with `q quit` last. The full list line is 92 columns wide, so at 80 columns it uses the short movement form.

| Key | In the list | While searching |
| --- | --- | --- |
| Up, Down | move | move |
| `j`, `k` | move | typed as text |
| PageUp, PageDown | move a page | move a page |
| `g`, `G` | first, last | typed as text |
| `/` | start a search | typed as text |
| Backspace | | delete a character |
| Enter | open the selected session here | leave search, keep the filter |
| Ctrl+Enter | open here and quit Mirante after (only where the terminal reports it, see below) | ignored |
| Shift+Enter | open in a new tmux window or iTerm2 tab (only where the terminal reports it, see below) | ignored |
| `o` | open the "Open in" menu | typed as text |
| Escape | clear the search | leave search, clear the filter |
| `a` | show or hide archived sessions | typed as text |
| `r` | sync again and reload the list | typed as text |
| `q` | quit | typed as text |
| Ctrl+C | quit | quit |

In the list, only a single key press is a command: several characters that arrive together (a paste, for example) are ignored, and so are Ctrl and Alt combinations other than Ctrl+C, so pasted text never triggers a command.

The search matches, ignoring case, the displayed title, the project folder name, the branch, and the agent (the stored provider name, such as `claude-code`, or the label shown, `Claude` or `Codex`). It never matches the full project path or the session ID.

**What Enter does.** Enter is the same as the first item of the "Open in" menu below. Mirante leaves its screen and runs the session's own CLI in the same terminal, in the session's project directory:

- Claude Code: `claude --resume <session id>`
- Codex: `codex resume <session id>`

The program is the absolute path found on `PATH` (absolute `PATH` entries only, as for discovery). It is started directly with an argument list, never through a shell, with your environment unchanged and no other flags: Mirante never adds a permission flag. Ctrl+C while the CLI runs goes to the CLI, not to Mirante. When the CLI exits you are back in the list, with the same selection and search, and the status line shows its exit code or signal, for example `claude exited with code 0.`. Mirante does not read, capture, or store anything the CLI prints, and it never answers the CLI's own prompts (such as folder trust).

Mirante refuses to open, with a message on the status line, when the CLI is not found on `PATH`, when the project directory no longer exists or is not a directory, or when the session ID is not valid (for example one that starts with `-`). These messages never show the path or the session ID.

**The "Open in" menu.** `o` in the list opens a small menu for the selected session, in a box titled `Open in` that takes the place of the Details box. The list's keys are off while it is open. It has six items:

1. `Here, return to Mirante after`: exactly what Enter does.
2. `Here, quit Mirante after`: the same checks and the same refusal messages (the status line shows them and Mirante stays open). When they pass, Mirante leaves its screen completely first (the alternate screen, raw mode, and the cursor are restored), then runs the native CLI in the same terminal with the same rules as above, and exits when the CLI exits. You never see the list again, and Mirante prints nothing of its own.
3. `New tmux window`: opens the session in a new window of the tmux session you are in, named `mirante`, added after your last window, and takes you to it.
4. `New tmux split`: opens the session in a new pane next to the current one (a horizontal split, side by side), and takes you to it.
5. `New iTerm2 tab`: opens the session in a new tab of the current iTerm2 window (or a new window when iTerm2 has none). Not yet verified on a real machine, see below.
6. `New iTerm2 window`: opens the session in a new iTerm2 window. Not yet verified on a real machine, see below.

The two tmux items are available only when Mirante runs inside tmux: the `TMUX` environment variable is set and not empty, `TMUX_PANE` holds a pane ID such as `%3`, and `tmux` is found on `PATH` (absolute `PATH` entries only). Otherwise they are shown dim with the reason, `not inside tmux` or `tmux not found`, and cannot be confirmed. The new window is made in the session Mirante runs in and the new pane next to the pane Mirante runs in, in the session's project directory, and runs `claude --resume <session id>` or `codex resume <session id>` as above. Mirante asks tmux to start the CLI directly with an argument list, not through a shell, so tmux (not Mirante) starts the native CLI. They run the same checks and show the same refusal messages as Enter (CLI not found, project directory missing or not a directory, session ID not valid). The folder check matters here: tmux quietly starts in your home folder when it is given a folder that does not exist.

Mirante stays open on the list when you pick a tmux item, with the menu closed and one line on the status line: `Opened in a new tmux window.` or `Opened in a new tmux split.`. If tmux fails, or does not answer within 3 seconds, the line is `Cannot open in tmux: the new window could not be created.` (or `the new split`). Nothing tmux prints is shown. Mirante does not track the new window or pane: it does not know when the CLI ends, does not show its exit code, and does not close anything. The window or pane belongs to tmux from then on.

**The iTerm2 items (not yet verified on a real machine).** They were built and tested with fakes only: no test has sent an Apple Event to iTerm2 yet, so treat them as untried until you have opened a session with them once. They are available only on macOS inside iTerm2 (`LC_TERMINAL` is `iTerm2` or `TERM_PROGRAM` is `iTerm.app`; inside tmux in iTerm2 `TERM_PROGRAM` is `tmux` but `LC_TERMINAL` stays, so the tmux and iTerm2 items can both be available) and when `/usr/bin/osascript` exists. Otherwise they are shown dim with the reason `not in iTerm2`.

Mirante runs `/usr/bin/osascript` with a fixed AppleScript and two arguments: `tab` or `window`, and the command for the new session. Nothing is written into the script itself. The command is always `<node> <mirante entry> open-native <payload>` (in dev mode `<node> --import <repo>/node_modules/tsx/dist/loader.mjs <repo>/bin/mirante.ts open-native <payload>`), where the payload is the hex of the session's folder, agent, session ID, the absolute path of its CLI, and Mirante's `PATH`. Because iTerm2's command string has no documented quoting rules, that command may contain only letters, digits, `/`, `.`, `_`, `-`, and single spaces. If node or Mirante is installed in a path with any other character (a space, for example), the item refuses with `Cannot open in iTerm2: Mirante's install path is not supported.` In the new tab, `mirante open-native` (a hidden command) checks the request again (valid session ID, existing folder, an executable CLI named `claude` or `codex`) and runs `claude --resume <session id>` or `codex resume <session id>` in the session's folder, the same way as Enter. The tab closes or stays according to your iTerm2 profile when the CLI exits. The same checks and refusal messages as Enter run before anything is sent.

The first time, macOS asks whether your terminal (iTerm2 itself, or the app Mirante runs in) may control iTerm2. Allow it, or turn it on later in System Settings, Privacy & Security, Automation. Mirante stays open on the list after sending, with one line on the status line: `Opened in a new iTerm2 tab.` (or `window`). When osascript does not answer within 10 seconds (usually because the permission question is still waiting for an answer) the line is `Cannot open in iTerm2: allow Automation for iTerm2 in Privacy & Security.` Any other failure is `Cannot open in iTerm2: the new tab could not be created.` (or `window`). That includes a permission you refused earlier, which osascript reports like any other error, so check the Automation setting when you see either text. Nothing osascript prints is shown or read.

The new tab gets iTerm2's environment, not your shell's. Mirante passes the CLI's absolute path, so `PATH` does not matter for finding it, but a CLI installed with npm or nvm is a script that starts with `#!/usr/bin/env node`, and it needs `node` on the `PATH`. So the payload also carries Mirante's own `PATH` (at most 4096 characters, no control characters; a longer or unusual one makes the open fail with the generic failure text), and `mirante open-native` starts the CLI with its own environment where only `PATH` is replaced by that value. Nothing else of Mirante's environment is passed on. This is the one place where Mirante changes the environment of a native CLI.

`mirante open-native` is hidden from the help and accepts exactly one argument, the payload: `-h`, `--help`, any other option (`--catalog` and `--config` included), and any extra argument are refused with the same single line, `Cannot open: the request is not valid.`, and exit code 1. It runs only a program named `claude` or `codex`, with `--resume <session id>` or `resume <session id>`. That is a guard against a damaged or mistyped request, not a security boundary: anyone who can run `mirante open-native` can already run `claude` or `codex` as themselves.

In the menu, Up, Down, `j`, and `k` move, Enter confirms, a digit `1` to `9` picks that item at once, and Escape, `o`, or `q` closes the menu without opening anything (`q` here does not quit Mirante). Ctrl+C still quits. An item that cannot be used is shown dim with the reason and cannot be confirmed (the tmux items outside tmux, the iTerm2 items outside iTerm2). The key hints show the menu's own keys while it is open. On a short terminal the menu is placed before the Details box, the rule, the header, and the borders, so it can be used at any height.

**Direct keys: Ctrl+Enter and Shift+Enter.** In the list (not while searching and not in the menu):

- Ctrl+Enter does what `Here, quit Mirante after` does.
- Shift+Enter opens the session in a new tab without the menu: a new tmux window when that item is available, else a new iTerm2 tab, else the status line says `No new-tab target is available here.`

Most terminals send the same bytes for Enter, Ctrl+Enter, and Shift+Enter, so these keys work only where the terminal reports the modifier. Elsewhere they arrive as a plain Enter and open the session here, as usual. They are not in the key hints line for that reason. The menu shows them, dim at the right of the row each key opens, when there is room. Mirante asks the terminal for the kitty keyboard protocol when it starts; a terminal that supports it turns it on, and Mirante turns it off again before a native CLI gets the terminal and when it quits. Settings that are needed:

- iTerm2: Settings, Profiles, Keys, enable "Apps can change how keys are reported" (wording varies between versions).
- Inside tmux: add `set -s extended-keys always` and `set -s extended-keys-format csi-u` to your tmux configuration (tmux 3.5 or newer). With the default settings tmux sends both as a plain Enter.
- Terminal.app does not report them.

**Exit code of "quit after".** Mirante exits with the exit code of the native CLI. If a signal ended the CLI, the code is 128 plus the signal number (130 for Ctrl+C or SIGINT, 143 for SIGTERM, 137 for SIGKILL), as a shell reports it. If the program cannot be started, Mirante prints `claude could not be started.` (or `codex`) on stderr and exits with 1. Quitting the usual way (`q`, Ctrl+C) exits with 0.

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

- Metadata only. Mirante never copies conversation content. Only `mirante sync` and an automatic sync before `mirante list` ask a provider for session metadata, and only after you consent for that provider: the Claude Agent SDK for Claude Code, and the local `codex` app-server for Codex. Nothing else reads provider files. The only other programs Mirante starts are the native CLI, when you open a session from the terminal UI (Enter, Ctrl+Enter, or the first two `Open in` items, or `mirante open-native` in a new iTerm2 tab), `tmux`, to make a new window or split (the two tmux items, or Shift+Enter inside tmux), and `/usr/bin/osascript`, to ask iTerm2 for a new tab or window (the two iTerm2 items, or Shift+Enter in iTerm2). With tmux, tmux starts the native CLI; with iTerm2, iTerm2 starts `mirante open-native`, which starts the native CLI.
- Input is validated. Control characters and invisible formatting are rejected, session IDs cannot start with `-`, and project paths must be absolute directories that exist.
- The data directory is created with mode 0700 and the catalog and config with mode 0600, but only by a command that writes: `add`, a `sync` that changes something, or a `config` change. Commands that change an existing entry fail with "not found" without creating anything when the catalog is missing, and a sync that changes nothing writes nothing.
- Writes are atomic: a temporary file is written, synced, and renamed over the catalog, under an exclusive lock file. A held lock is never stolen.
- A catalog or config file that is a symlink or any other non-regular file is refused for both reads and writes. Writes through a symlinked data directory are refused; reads follow a symlinked data directory.
- An invalid or unsupported catalog or config is left unchanged and reported as an error.

## What Mirante never does

- It never copies or stores conversation content, prompts, or what a native CLI prints.
- It never opens a session on its own: only Enter, Ctrl+Enter, Shift+Enter, or the `Open in` menu in the terminal UI starts a native CLI, or asks tmux or iTerm2 to.
- It never adds permission flags, changes the environment, or answers a native CLI's prompts. The one exception is `mirante open-native` in a new iTerm2 tab, which replaces `PATH` of the CLI's environment with Mirante's own, see above.
- It never edits a native CLI's configuration, runs a background daemon, or starts a local server.

## Not implemented yet

- Rename and archive from inside the terminal UI
- Opening a session in a new tab or window of terminals other than iTerm2 (and tmux)
- A live check of the iTerm2 items on a real machine
