# Privacy and safety

This page says exactly what Jarbas reads, where it reads it, what it keeps, and what it never does. The short version is in the [README](../README.md#privacy-and-safety).

## Your choice comes first

- Jarbas starts or reads nothing for a CLI until you save the Setup screen. The one exception is `jarbas backup`, which you run yourself (see Backup below).
- After that, an action runs only when its CLI and its feature are both checked. The Create and Restore pages in Settings are the exceptions, whatever is checked (see Backup below): the Create page reads the session folders of every CLI when you type a backup file and its password there and confirm, as `jarbas backup create` does; the Restore page writes into Claude Code's session folder when you type a backup file and its password there and confirm, and it looks for project folders under your home when you answer Yes to its question.
  - Sync needs the CLI and Read sessions.
  - The MCP servers screen needs the CLI and Read MCP servers.
  - The Skills screen needs the CLI and Read skills.
  - An agent's overview (Enter on its row on Home) counts its MCP servers and skills under these same two rules, for that one CLI, each time it opens.
  - The running marks in Sessions need Claude Code and Show running sessions.
  - The version check on Home needs only the CLI.
  - Show usage limits asks Claude Code and Codex for your account, plan, and usage limits. Each needs its CLI and Show usage limits.
  - Claude Code's and Codex's overviews ask that one CLI when they open with nothing read yet, and on `r` there. Each needs only its CLI.
  - The update check needs Check for updates (see below). It is not tied to a CLI.
- An option added by an update starts checked for a setup saved before it existed. Today that is Check for updates (at most one request an hour to the npm registry), Show running sessions (starts `claude agents --json`), and Show usage limits (starts `claude` and `codex app-server` to ask for your account and limits). Uncheck them in Settings, or with `jarbas config update-check off`, `jarbas config feature running off`, and `jarbas config feature limits off`. On the first start after such an update, Home names these options on one line, once, with the key that opens Settings. Jarbas records that it named them in `config.json` (`announced`), which changes no option.
- Opening a session is never gated by the setup. It always starts that session's CLI, because you asked for it.
- Unchecking something stops future runs. It deletes nothing from the catalog.
- `jarbas config cli <name> off` does the same from the command line. Add `--purge` to also delete the entries that discovery added for that CLI. Entries you added with `jarbas add` are kept. Native sessions are never touched.
- Before you save, the only thing Jarbas does is look for the CLIs on your `PATH`. It starts nothing to do that.

## Session listing

Sync runs for each CLI that is checked together with Read sessions. It runs at start-up when Sync on start is checked (`auto` sync mode), on `r`, and with `jarbas sync`. Sync always covers the whole machine. The folder you start in only filters what the screen shows.

Jarbas skips sessions in projects inside temporary folders.

- **Claude Code.** Jarbas asks the official Claude Agent SDK for the session list. To build it, the SDK may read the beginning and end of your Claude Code conversation files. Jarbas keeps only the metadata it gets back. Sessions that Claude Code marks as archived are not imported.
- **Codex.** Jarbas starts `codex app-server` with plugins switched off and asks it for its session index. It does not read conversation files. No prompt is sent and no model is called. Archived Codex sessions are not imported. Starting Codex may update its own housekeeping files in `~/.codex`. The preview text of a session is never kept.
- **OpenCode (experimental).** Jarbas first runs `opencode --version`. Only version 2.0 or newer is used. Then it runs `opencode api session.list` with `--standalone`. With that flag OpenCode does not start its background service. According to OpenCode's documentation, it then uses a private, password-protected server on a local port that lives only for that one command. Jarbas has not verified this, and it never sets or reads that password. Jarbas itself opens no port. It does not read conversation files. Child (subagent) sessions and archived sessions are not imported. Starting OpenCode may create or upgrade its own database. If you only used OpenCode 1.x before, this can upgrade the database to the 2.x format.

Every program is started by its absolute path, with an argument list, and without a shell. It gets your environment unchanged, with two exceptions: the Claude Agent SDK, which starts `claude` for the account read, changes a few variables of its own (it sets `CLAUDE_CODE_ENTRYPOINT` when it is not set, removes `NODE_OPTIONS` and `DEBUG`, and turns off Bun's crash reports unless you set them yourself), and a session opened in a new iTerm2 tab or window gets the `PATH` Jarbas had in place of the tab's. The `codex` and `opencode` programs start with your home folder as the working directory, so no project file can change how they behave.

## Version checks

On Home, Jarbas runs `<program> --version` once for each CLI you checked and that it found. It does this when it starts (once the setup is saved) and again on `r`. The result is shown on Home and kept in memory only. Only the version number is used. Other output is dropped.

Before that, Jarbas looks for every CLI on your `PATH`, checked or not, and follows the links of each program it finds to tell how it was installed (Homebrew, npm, nvm, or a native installer). This starts nothing, and only that label is kept and shown, never the path.

A check that fails or runs past 2 seconds shows `unknown`. A CLI you did not check shows `not checked`, and nothing is started for it.

## Running sessions

With Claude Code and Show running sessions checked, the terminal UI asks Claude Code which of its sessions are running right now, and Sessions marks them as `[idle]`, `[busy]`, or `[waiting]`. Home adds the count to the Sessions line, such as `(15, 3 running)`.

- Jarbas starts the `claude` it found with `agents --json`, a documented Claude Code command that prints the running sessions and exits. No prompt is sent and no model is called.
- It runs only in the terminal UI: once after the first screen is drawn, each time you open Sessions from Home, on `r`, when you press Enter on a running session, and when you pick the jump row of the `o` menu (see below), never twice at once. There is no timer. Commands such as `jarbas list` or `jarbas sync` never ask.
- From the answer Jarbas uses only the session ID, the process ID, and the status. The folder, the session name, and everything else are dropped as they are read.
- Nothing is stored. The answer lives in memory while Jarbas runs, and the next answer replaces it. The process ID is not shown.
- A running session that is not in the catalog is ignored.
- An older Claude Code without the command, an error, a bad answer, or a run past 5 seconds shows no mark and no message. Quitting stops it.
- A setup saved before this option existed (version 0.0.1) gets it checked.
- OpenCode and Codex are not covered yet.

When you press Enter (or Ctrl+Enter, or Shift+Enter) on a session marked as running, Jarbas asks once more which sessions run, with the same command. If the session no longer runs, it opens as before. If it runs:

- Only when Jarbas itself runs inside tmux, or in iTerm2 where the iTerm2 targets are available (macOS, not over ssh), Jarbas asks the system which terminal that process uses, by starting `ps -o tty= -p <process ID>`, once.
- Inside tmux, Jarbas first asks tmux for the terminal and ID of its panes (`tmux list-panes -a`). It then tells tmux to switch to the pane of that terminal (`tmux switch-client`), and Jarbas stays open where it was.
- Otherwise, in iTerm2, Jarbas runs one fixed AppleScript with `/usr/bin/osascript`. It looks through the iTerm2 windows, tabs, and splits for the one on that terminal, selects it, and brings iTerm2 to the front. The terminal name and the ID of the iTerm2 session Jarbas runs in (from `ITERM_SESSION_ID`) are passed as arguments, so they are visible in the process list to other users of the machine while it runs, as for the iTerm2 targets. The script prints one fixed word, and nothing else it prints is read. The first time, macOS may ask you to allow Automation for iTerm2.
- Where it cannot switch (no pane or iTerm2 tab found, the pane or tab Jarbas runs in, or a session in tmux when Jarbas is not in that tmux), Jarbas asks before it opens a second copy of the session.
- The process ID, the terminal name, the pane ID, and the iTerm2 session ID are used for that one action and then dropped. Nothing is stored, logged, or shown, and what `ps`, tmux, and `osascript` print besides that is not kept.
- The `o` menu of a session marked as running has a first row, "Session already running. Jump to it". Picking it does the same fresh read and switch, but never asks and never opens a copy: where it cannot switch, it says so. Its other rows do none of this: they open the session where you choose, as before, without asking.
- With Show running sessions or Claude Code unchecked, Enter opens as before and neither `ps`, tmux, nor `osascript` is asked.

Uncheck it in Settings, or run `jarbas config feature running off`.

## Update check

This is the only network request Jarbas itself makes. With Check for updates checked, the terminal UI asks the npm registry for the newest version of Jarbas: one GET of `https://registry.npmjs.org/jarbas/latest`.

- It runs only in the terminal UI: when it starts, after Home is drawn, and each time you come back to Home from another page. It asks at most once an hour. There is no timer. When its file (`update.json`, below) cannot be written, it asks on each of those visits. Commands such as `jarbas list` or `jarbas sync` never check.
- It never runs before you save the Setup screen. A setup saved before this option existed (version 0.0.1) gets it checked.
- It does not run while the `CI` or `NO_UPDATE_NOTIFIER` environment variable is set.
- Jarbas adds no header. Node.js sends only its standard ones, which name neither you nor your machine. npm sees your IP address, as any website does. Nothing about your sessions, projects, or CLIs is sent.
- A redirect is refused, the request stops after 3 seconds, and quitting stops it.
- Only the `version` field of the answer is used, and only when it is a plain release number such as `1.2.3`. Nothing else from the answer is shown, stored, or logged.
- The version and the time of the check are kept in `update.json`, next to the config file. A failed check updates only the time, so Jarbas waits an hour before it asks again. A damaged `update.json` is ignored.
- When the version is newer than yours, Home shows one line with the command to update: `npm install -g jarbas@latest` or `pnpm add -g jarbas@latest`, depending on where Jarbas is installed. Run from a source clone, it shows the version only. To decide this, Jarbas looks at the path of its own code, and that path is never shown or stored.
- A failure (offline, a timeout, a bad answer) shows nothing.
- Jarbas never updates itself.

Uncheck it in Settings, or run `jarbas config update-check off`.

## Account and usage limits

With Show usage limits checked, the terminal UI asks Claude Code and Codex for your account, plan, and usage limits. Each CLI must be checked too. Each CLI's overview (Enter on its row on Home) shows the answer. Home shows in each CLI's row of the CLI table only the share used of the 5-hour and weekly windows, when they reset (when the terminal is wide enough), and a red `!` when asking again failed: never the email, the organisation, or the plan. Sessions shows on its status line, at the right end beside a message or the busy spinner (or at the left when the line has nothing else to say), each of these windows at 80% or more with its share and when it resets, and nothing more.

- It asks when the terminal UI starts, once the start-up sync has ended (never beside it: the sync starts `codex app-server` too), after the sync of `r` on Home or in Sessions, after you save Settings (once its sync has ended), and when you come back from a session opened in this terminal ("Here"). There is no timer. Commands such as `jarbas list` or `jarbas sync` never ask.
- It asks Claude Code first, then Codex, one after the other: never two of these programs at once. Each answer shows as soon as it is in.
- A sync or an open stops it. Before Jarbas hands the terminal to a session, before "Here, quit Jarbas after", and when you quit, it is stopped and Jarbas waits until the program has ended.
- An overview that opens with nothing read for its CLI asks that one CLI, also with Show usage limits unchecked: this needs only the CLI checked. Leaving the page before the answer stops that read. While the read of every CLI is still on its way to this one, the page waits for it instead.
- On an overview, `r` asks that one CLI again. The page keeps the values it had until the new answer is in. When a later read fails, Home and the overview keep the values read before. Home marks the CLI's row with a red `!`, and the overview shows the time they were read and says in red when the refresh failed (a fixed text with the time only, never what the CLI said); the next good read clears both. A read that fails with nothing read before shows the failure line below.
- The answers, your email and organisation included, stay in memory until you quit Jarbas. They are never written to disk (not the catalog, not the config, no other file), never logged, never printed by a command, and shown only on that CLI's overview (Home and Sessions show the shares and reset times above, and Home the `!`, nothing else).
- A setup saved before this option existed gets it checked.

Uncheck it in Settings, or run `jarbas config feature limits off`.

## Codex account and usage limits

When Jarbas asks Codex (see above), it starts `codex app-server` with plugins switched off and asks it for the account (`account/read`). For a ChatGPT login it then asks for the usage limits (`account/rateLimits/read`). Codex contacts OpenAI over the network to answer. No prompt is sent and no model is called. This happens only when Codex is checked in Settings.

Jarbas takes only these things from the answers:

- the account type (a ChatGPT login, an API key, or another kind)
- for a ChatGPT login: the email, the workspace name, and the plan
- for each of the two usage windows: how much is used, how long the window is, and when it resets

It ignores user and account IDs, credits, and everything else. It never asks Codex to refresh your login, and it calls nothing else.

The page shows the email, the workspace name, the plan, and a bar with the share used for each window. An email or workspace name with a terminal control character, or longer than 80 characters, is left out. With an API key there are no plan limits, so the page shows only `API key`.

These values stay in memory until you quit Jarbas. They are never stored in the catalog, the config, or any other file, never logged, and never shown anywhere but Codex's overview, except the shares and reset times in Home's Codex row.

If the read fails for any reason (Codex is missing, does not answer in time, is not logged in, or the network is down) with nothing read before, the account fields stay empty (`-`) and the status line at the bottom of the page says: "The account and usage limits could not be read." It never shows what Codex said. The other lines of the page show as usual.

## Claude Code account and usage limits

When Jarbas asks Claude Code (see "Account and usage limits" above), it starts the `claude` program that it found on your `PATH`, through the official Claude Agent SDK. It never starts the program bundled with the SDK. It asks for the account (`accountInfo`) and then, unless the account uses Amazon Bedrock, Google Vertex AI, or another cloud provider, for the usage limits. Claude Code contacts Anthropic over the network to answer. No prompt is sent and no model is called. This happens only when Claude Code is checked in Settings. While the `DEBUG_CLAUDE_AGENT_SDK` environment variable is set, Jarbas does not ask at all and the read fails (the SDK would write to the terminal and log the program's path to a debug file).

The usage request is an experimental method of the SDK. It may change or stop working in a later version of the SDK or of Claude Code. The page then shows the failure line below.

Claude Code is started so that it runs nothing of yours:

- none of your own settings files are loaded (user, project, and local), so none of your hooks, plugins, permission rules, or CLAUDE.md files. Settings your organisation manages on the machine are still read by Claude Code; Jarbas cannot turn those off;
- no MCP servers;
- no tools, and a permission mode that denies anything not approved in advance;
- no session file is written;
- it runs in your home folder, never in the folder Jarbas runs in;
- its error output is not even read.

Claude Code may still update its own files in `~/.claude` or `~/.claude.json` when it starts, as it does on any start. Jarbas has not checked this.

The usage request always asks Claude Code to skip its scan of your local transcripts (`skipBehaviors`), so it does not read your past conversations for this.

Jarbas takes only these things from the answers:

- the kind of login (a Claude subscription, an API key, Amazon Bedrock, Google Vertex AI, or another kind)
- the email, the organisation name, and the plan
- for each of the 5-hour, weekly, weekly Opus, and weekly Sonnet windows: how much is used and when it resets

It ignores the token and key sources, session costs, other usage windows, extra usage credits, and everything else.

The page shows these the same way as for Codex, with the same length and control character rules. An API key, Amazon Bedrock, or Google Vertex AI shows only that name. Another kind of login shows only its email, when there is one. A subscription whose limits Claude Code cannot give shows the account and the plan, and `-` for the usage limits. These values stay in memory until you quit Jarbas. They are never stored, never logged, and never shown anywhere but Claude Code's overview, except the shares and reset times in Home's Claude Code row, and the shares at 80% or more with their reset times in the Sessions warning.

If the read fails for any reason (Claude Code is missing, does not answer within 5 seconds, is not logged in, does not know the usage request, or the network is down) with nothing read before, the page shows the same line at the bottom, and never what Claude Code said.

## What a session entry keeps

The catalog keeps session metadata only:

- the session ID
- the project folder
- the title
- times
- the git branch (not for OpenCode)
- the session file size (Claude Code)

It never keeps the first or last prompt, the preview, or any conversation content.

Titles come from the CLI. A title can be generated from the conversation, so it can reflect what was discussed. Jarbas drops a title that repeats your first prompt. This check is a best effort, not a proof. Jarbas cannot make it for OpenCode, so OpenCode titles are kept as OpenCode reports them. For Claude Code, Jarbas keeps only the title you set with `/rename` or the one Claude generated, and ignores the summary, which can fall back to prompt text.

## MCP servers

Jarbas opens these files only when the MCP servers screen opens, or an agent's overview (then only that agent's file), never on Home, and only for a CLI that is checked, with Read MCP servers checked:

- `~/.claude.json`, or `.claude.json` inside the folder `CLAUDE_CONFIG_DIR` names
- `~/.codex/config.toml`, or `config.toml` inside the folder `CODEX_HOME` names

An environment variable moves a file only when its value is an absolute path. Otherwise it is ignored. No other file and no other variable is used.

These files can hold secrets and account data. Jarbas takes only these things from them:

- the server name, from the user-level `mcpServers` in Claude Code, and from the `mcp_servers` table in Codex
- the server type: `stdio`, `http`, `sse`, `ws`, `sdk`, or `unknown`
- for Codex, whether the server has `enabled = false`

The type is the entry's own `type` when it is one of the known ones, and `unknown` for any other value. An entry with no `type` is `stdio` if it has a `command` and `http` if it has a `url`. Jarbas checks only that those keys exist, never their values.

Jarbas never shows, stores, or logs commands, arguments, URLs, environment values, headers, tokens, project entries, or anything else in these files. It never writes to them. Server names are shown as written, with terminal control characters replaced and cut to 40 cells.

Limits:

- A file is read at most up to 32 MiB (Claude Code) or 1 MiB (Codex). It must be a regular file with valid UTF-8 text. A missing file shows `no config file`. Any other problem shows `unreadable`, with no detail.
- The read stops after 2 seconds.
- Not covered: per-project servers, plugin servers, claude.ai connectors, and OpenCode.

## Skills

Jarbas lists these folders only when the Skills screen opens, or an agent's overview (then only that agent's folders), never on Home, and only for a CLI that is checked, with Read skills checked:

- Claude Code: `~/.claude/skills`, and `~/.claude/skills/synced` for skills that claude.ai syncs. `CLAUDE_CONFIG_DIR` moves them when it is an absolute path.
- Codex: `~/.agents/skills`, `~/.codex/skills`, and `~/.codex/skills/.system` for the skills Codex bundles. `CODEX_HOME` moves the last two when it is an absolute path.

Jarbas uses only folder listings and file-type checks. It checks that a `SKILL.md` is there and never opens it. So it shows no description. It keeps and shows only the folder name (terminal control characters replaced, cut to 40 cells), the CLI, and where the skill comes from. No path, link target, or other name is shown.

How skills are found:

- Claude Code: each folder in `skills`, or a link to a folder, that holds a `SKILL.md`. Hidden names, `synced`, and plugin folders are left out. Synced skills are two levels down, and links are not followed there.
- Codex own skills: each folder under the two user folders that holds a `SKILL.md`. Hidden folders are skipped. The walk goes at most 6 levels deep, looks at at most 2000 folders and 20,000 entries per root, and then stops without a message. Links to folders are followed wherever they point.
- Codex bundled skills: direct entries of `.system` that hold a `SKILL.md`.

Limits:

- A folder that does not exist means no skills, with no message. A top folder that exists but cannot be listed shows `unreadable` for that CLI. The skills found are still shown.
- The listing stops after 2 seconds, and when you leave the screen.
- Not covered: plugin skills, project skills, admin skills, Claude Code's bundled skills (they are not on disk), and OpenCode.

## Programs Jarbas starts

- The native CLI: to open a session, to list sessions (`codex app-server`, `opencode api`), to read its version (`--version`), to read the account on its overview (`claude` through the Claude Agent SDK, `codex app-server`), or to ask which Claude Code sessions run (`claude agents --json`).
- `tmux`, for the tmux targets and the switch to a running session's pane.
- `/usr/bin/osascript`, for the iTerm2 targets and the switch to a running session's iTerm2 tab.
- `ps`, for the terminal of a running session.

Each one is started by its absolute path, with an argument list, without a shell, and without added permission flags. Jarbas never starts a native CLI with a permission bypass.

## Before a session opens

Jarbas checks that the entry is not marked missing, that the CLI is found, that the project folder exists, and that the session ID has the form its CLI uses (a UUID for Claude Code and Codex, `ses_` and letters and digits for OpenCode). A sync does not store a session with any other ID. For Claude Code and OpenCode, it also asks the provider whether the session still exists. If the provider says it does not, the session is not opened. If the check fails or times out, Jarbas opens it anyway.

The OpenCode check runs the same version check first. If OpenCode is older than 2.0, the session is not opened.

## Stored files

- `~/.jarbas/catalog.json` and `~/.jarbas/config.json`, or the paths you give with `--catalog` and `--config`.
- `update.json` next to the config file, only with Check for updates checked: the newest version npm reported and the time of the check.
- The default folder `~/.jarbas` is created with mode 0700, and its files with mode 0600.
- With `--catalog` or `--config`, Jarbas does not change the permissions of a file or folder that already exists. But each save replaces that file with a new private file (mode 0600), and any missing folders on the way to it are created private (mode 0700).
- A write is atomic and uses a lock file next to the target. Leftover temporary files older than 60 seconds are removed on the next write.
- The results of the `--version` checks, the running sessions, MCP servers, skills, and the account and usage limits are never stored.

## Backup (experimental)

`jarbas backup create <file>` and `jarbas backup restore <file>`, and the Create and Restore pages of the UI, and only these, copy your session transcripts. They run only when you type them, never by themselves and never on a timer. The commands need no saved setup; the pages open from Settings (Backup, `Create a backup` and `Restore from a backup`), which the first-start Setup screen does not show, so only after you saved the Setup screen, and they need no option there.

- `create` and the Create page copy the session folders of Claude Code, Codex, and OpenCode, and Jarbas's catalog and config, into the one file you name, and nowhere else. They only read those folders.
- It never copies credentials (`~/.claude/.credentials.json`, `~/.codex/auth.json`, OpenCode's `auth.json`), `~/.claude.json`, settings, plugins, caches, or logs. Links are never followed.
- The file is encrypted with your password (scrypt and AES-256-GCM) and written with mode 0600. Jarbas never stores, prints, or logs the password, and a lost password cannot be recovered.
- `create` prints only counts and sizes per CLI and the file's size and name, never a path, a title, or file contents. `jarbas backup verify <file>` checks the file and prints the same.
- The Create page does what `create` does: it shows the same counts, sizes, and file name, and the path of the file as you typed it. It checks the file before it asks for the password (it must not exist, its folder must, and it cannot go inside a folder that is backed up), asks for the password twice, shown as one `*` per character, kept only while the page is open and forgotten when you leave it, and writes nothing before you confirm. Escape stops the write, and then nothing is written.
- `jarbas backup list <file>` and `jarbas backup restore <file>` print the folder of each project, its number of sessions or files, and sizes, never a session ID, a title, or file contents.
- `jarbas backup restore` writes into Claude Code's session folder (`~/.claude`) only the projects you name, and only files that are not there: it never changes or replaces a file, and never writes through a link. With `--as`, it changes the folder named in those sessions to the new one.
- The Restore page does what `backup list` and `backup restore` do, for the projects you check: it shows the same folders, counts, and sizes, and the backup file's name, never a session ID, a title, or file contents. The password is typed there, shown as one `*` per character, kept only while the page is open, and forgotten when you leave it. After reading the backup it checks whether each project's folder exists on this machine. It writes nothing before you confirm (the Restore button under the projects asks first), and it never starts a sync. `backup list`, `backup create`, the Create page, and the Restore page name the stores whose files are in the backup but cannot be restored yet, and nothing else about them.
- When a project's folder is not on this machine, the Restore page asks whether to look for the project folders. Only after you answer Yes, each time (the answer is never remembered; `f` on the list asks again), it reads folder names under your home folder, at most 4 levels deep: it never opens a file, never follows a link, skips hidden folders, `Library`, `node_modules`, `Desktop`, `Documents`, `Downloads`, `Pictures`, `Music`, `Movies`, `Applications`, and `Public`, and does not go inside a folder that holds `.git`. It stops after 20 000 folders, and Escape stops it at once. The folders it finds are shown on the page and kept nowhere: nothing is stored, logged, or sent.
- In the page's folder dialog, Tab completes the folder you type: it lists the names of the folders in that one folder, only when you press Tab.
- They start no program and make no network request.

## What Jarbas never does

- It never copies conversations, prompts, previews, secrets, or tokens, except the transcripts `jarbas backup create` or the Create page copies into your encrypted file and `jarbas backup restore` or the Restore page copy back (see above).
- It never edits a native CLI's config or skills.
- It never runs a server or a background daemon, and it leaves no port open.
- It makes no network request of its own except the update check above.
- It never sends a prompt or calls a model.
- It never shows a path or a session ID on its status line.

## Known limits

- The title check against your first prompt is a best effort. It cannot catch a title built from a later prompt.
- Starting Codex or OpenCode may change their own files, as described above.
- OpenCode support has not been run against a real OpenCode yet.
- A new iTerm2 tab or window gets only your `PATH`, not the rest of your shell environment.
- The request for a new iTerm2 tab (folder, session ID, and `PATH`), and the terminal name of a running session Jarbas brings to the front, are visible in the process list to other users of the same machine.
- Jarbas cannot stop a child program that ignores both its stop signals, or a program that a wrapper script started.
