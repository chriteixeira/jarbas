# Jarbas

Jarbas is a terminal app that finds Claude Code, Codex, and OpenCode sessions across projects, keeps a metadata catalog of them, and opens them in the real native CLI.
It has a CLI (catalog commands, `sync`, `config`) and an Ink TUI (`jarbas tui`, or bare `jarbas` on a terminal) with Setup, Home, Sessions, MCP servers, Skills, Settings, and an overview page per agent.
This file holds the rules the code and tests do not show. `README.md` holds usage.

## Commands and gate

From the shell, always run pnpm through corepack: `corepack pnpm <script>`. Never type bare `pnpm`: it can be another version than the one `packageManager` pins.

- Scripts: `typecheck`, `test`, `test:watch`, `lint` (zero warnings), `build`, `audit`, `jarbas` (dev run via tsx), `jarbas:fresh` (dev run with an empty config and catalog in a temp folder), `check`.
- `corepack pnpm check` is the gate: typecheck, test, lint, build, audit.
- Run the gate after every meaningful change.
- An audit advisory fails the gate. Fix it by upgrading the responsible dependency.
- Do not add `auditConfig` ignores, `overrides`, or `--audit-level` thresholds without the user's approval and a written reason.
- An audit that cannot reach the registry is a failure, not a pass.
- CI (`.github/workflows/ci.yml`) runs the gate on Ubuntu for pushes to `main` and for PRs.
- A second workflow (`.github/workflows/audit.yml`) runs `pnpm audit` once a day, so an advisory published on a day with no push is still caught.
  - Pin actions by full commit SHA with a version comment; update both together.
  - Keep the token read-only (`contents: read`) and the job free of secrets.

## Stack and dependencies

- TypeScript (ESM), Node 22.13+, pnpm pinned by `packageManager`, Commander, Zod, Ink 8, React 19, Vitest, ink-testing-library, ESLint flat config.
- `eslint-plugin-react-hooks` applies to `src/tui/**` only. In the TUI, derive values during render and change state in key handlers; do not sync state in effects.
- `@anthropic-ai/claude-agent-sdk` is pinned to an exact version. Before bumping it, recheck in the bundled code:
  - how `listSessions` computes `customTitle` and `summary` (Jarbas stores only `customTitle`; `summary` can fall back to prompt text);
  - `ListSessionsOptions` and the `archived` field;
  - the `getSessionInfo` signature.
- `smol-toml` is pinned exactly; only `src/inventory/mcp/mcp-codex.ts` imports it. Recheck its changelog and the audit before bumping: it parses a file with secrets.
- Before upgrading Ink, recheck the kitty keyboard push/pop order pinned in `src/tui/run-keyboard.test.tsx`.

## Safety and privacy rules

### Processes

- Spawn with an argument array, never a shell or command string.
- Each external program has exactly one spawn module, and nothing else starts it:
  - native CLI for a session: `src/launch/spawn.ts`
  - `tmux`: `src/launch/tmux-spawn.ts` (`spawnTmux` for new windows, splits, and `switch-client`; `spawnTmuxPanes` starts only `list-panes -a -F "#{pane_tty} #{pane_id}"`); `osascript`: `src/launch/osascript-spawn.ts` (`spawnOsascript` for the open targets; `spawnOsascriptSelect` starts only the select script, `itermSelectArgs`)
  - `ps` for the terminal of a running session: `src/launch/ps-spawn.ts` (it starts only `-o tty= -p <pid>`)
  - `codex app-server`: `src/providers/codex/spawn.ts`
  - `claude` for the account read on its overview: `src/providers/claude/spawn.ts`, called only through the SDK's `spawnClaudeCodeProcess` (stdin and stdout piped, stderr not opened)
  - `claude agents --json` for the running sessions: `src/providers/claude/agents-spawn.ts` (it starts only that)
  - `opencode` for listing and the exists check: `src/providers/opencode/spawn.ts`
  - `<program> --version` for Home: `src/inventory/spawn.ts` (it starts only `--version`)
  - Everything else takes the spawn by injection. `test/setup.ts` replaces every spawn module.
  - `src/spawn-mocks.test.ts` guards that: every non-test module under `src/` that imports `node:child_process` must have a `vi.mock` in `test/setup.ts`. It cannot see a process started without that direct import (a library that spawns, `worker_threads`, a re-export), a mock that passes the real spawn through, or a missing `afterEach` check.
- The default listers are `DEFAULT_LISTERS` in `src/cli/context.ts`, a `Record<Provider, ...>` taken in `providerSchema.options` order, so a new provider fails to compile until it has one. Program names (`CLI_NAMES`) live in `src/providers/cli-detect.ts`; the listers detect by them.
- `src/process/` imports no `node:child_process`; callers pass their spawn in.
- Start only the absolute path that detection found (`src/providers/cli-detect.ts`); spawn modules refuse a non-absolute command. Detection searches absolute PATH entries only (never `.`, empty, or relative), spawns nothing, and is time-bounded; a throw or timeout is "not found". `osascript` is always `/usr/bin/osascript`.
- The install method: the version probe resolves each found program's links with `realpath` (`resolveInstallMethod` in `cli-detect.ts`, time-bounded, for every found CLI, checked or not) and maps the real path to a fixed `InstallMethod` label (`installMethod` in `src/providers/install-method.ts`, a pure table). Only the label leaves the detection module: the resolved path is never returned, stored, logged, printed, or passed to the UI. A failure or timeout is `unknown`, never "not found". Keep it out of the spawn paths (listers, the open checks).
- Provider programs (`codex app-server`, `opencode`, `--version`, `claude agents --json`) run with `cwd` = home, never the directory Jarbas runs in, so project files cannot influence them.
- Supervise processes with `runBounded` or `runDetached` (`src/process/`). Do not write a new deadline and kill sequence. Two keep their own stop sequence on purpose, because the program needs both stdin and stdout: the codex app-server client, and the Claude Code account read (`childSlot` in `src/providers/claude/account.ts`: close the query, one wait on success, then SIGTERM, a wait, SIGKILL, a wait; timers never unref'd). Never rely on the SDK's own stop: its SIGKILL timer is unref'd.
- Race a promise against a timer only with `within` or `raceTimeout` (`src/process/within.ts`).
- Guard every async child with `guardChild`. Handle child `error` events with `on`, not `once`: a second one throws under Ink.
- Do not start provider children in their own process group: Ctrl+C must reach them during `jarbas sync`.
- Do not `unref` the `runBounded` timers or the child: it could leave the child alive.
- A probe runner holds at most one run; a new start aborts the earlier one and chains behind it. Why: extra `guardChild` handlers trigger `MaxListenersExceededWarning`, which writes to stderr under Ink.
- Timing budgets are rules, pinned by tests:
  - A lister's worst case (deadline plus graces) must stay below `LISTER_TIMEOUT_MS` in `src/discovery/sync.ts`, or the CLI can exit and leave a child running.
  - The OpenCode exists check's worst case must stay below `EXISTS_TIMEOUT_MS`.
  - If you change a timing constant, keep the budget tests green.
- No background daemons. No server, no open port in Jarbas. No outbound request except the update check (see "Update check").
- No edits to native CLI config files.
- Never re-enable a permission bypass automatically.

### Data

- Store metadata only (ID, project path, title, times, branch, file size). Never copy transcripts or conversation content.
- Never store, log, or print (nor put in JSON): first or last prompts, Codex `preview`, `path`, `gitInfo.originUrl`, `gitInfo.sha`, provider stdout or stderr, provider error text, protocol lines, raw `--version` output, or detected or resolved (`realpath`) program paths. Only the install method label leaves detection.
- Provider errors become fixed strings or codes. stderr is drained and discarded, never read.
- Titles go through `cleanTitle`. A title that echoes the first prompt is dropped (`echoesFirstPrompt`, a heuristic).
- Claude: store `customTitle` only, never `summary`.
- Nothing may write to stdout or stderr while Ink is mounted. Sync notices reach the TUI as data.
- Status lines, refusals, and result lines never carry a path or a session ID. Fixed status texts are at most 78 characters; add every new one to `src/status-texts.test.ts`.
- Validation errors are one readable line (`parseValue`, `zodMessage` in `src/cli/context.ts`) and never carry the value.
- An invalid `--path` gives a fixed text, never the typed value.
- `--version` check results stay in memory for the run; never store them. (The update check's cache is the one stored result, see "Update check".)

### Storage

- Writes are atomic and under the lock (`src/storage/`).
- Never take a lock held by a live process of this boot. An abandoned lock is removed only through the `wx` breaker file, after re-reading the lock under it.
- Never open a lock that is not a regular file. Release a lock only when it still holds this process's own record.
- Only the default `~/.jarbas` is tightened to 0700, and only when the user owns it. Never chmod a custom `--catalog` or `--config` path.

### Setup (the consent rule)

- One rule, one helper: `allows(setup, action, provider)` in `src/config/setup.ts`. An action runs only when the setup was saved, its CLI is checked, and its feature is checked. The version check and the account read of Claude Code's and Codex's overviews (`account`) need the CLI only. The update check is not a CLI action and has its own rule (`updateCheckAllowed`, below).
- New code that asks "may Jarbas start or read this?" calls `allows` (or `allowedProviders`) and nothing else.
- Re-read the config each time a check, sync, or area read starts. A config that cannot be read, or a setup never saved, allows nothing.
- Nothing runs before the first save: no sync, no version check, no config file read, no skill listing. Only PATH detection (no spawn) runs before it.
- Defaults on first start: found `stable` CLIs, Read sessions, Show running sessions, Sync on start, and Check for updates. Experimental CLIs, Read MCP servers, and Read skills start unchecked. The config version stays 3.
- Sync on start is not a feature: it is `discovery.syncMode` (`auto` is checked, `manual` unchecked), shown in the Options panel after the features. `allows`, `FEATURES`, the setup block, and the config version do not know it. The Setup screen's save writes the setup and the mode in one `updateConfig` call (`saveSetup(choice, syncOnStart)`); a turn-on from a page calls `saveSetup(choice)` and never touches the mode. It stays toggleable with Read sessions unchecked, where it has no effect.
- Check for updates is not a feature either: it is the config's optional top-level `checkUpdates`, shown last in the Options panel, saved in the same `updateConfig` as the setup (`saveSetup(choice, syncOnStart, checkUpdates)`); a turn-on passes neither. Its one rule is `updateCheckAllowed` in `src/update/check.ts` (saved setup, `effectiveCheckUpdates`, no `CI` or `NO_UPDATE_NOTIFIER`). An absent `checkUpdates` never forces the Setup screen. `jarbas config update-check on|off` writes only that field, like `sync-mode`, and does not save the setup or touch `offered` (an explicit answer always wins).
- Options added by an update (a rule to keep): the setup block's optional `offered` list holds the ids of every option (`OPTIONS`: the features, `syncOnStart`, `checkUpdates`) the setup had answered when it was saved. A saved setup with no list was saved by 0.0.1 and was offered `sync`, `mcp`, `skills`, and `syncOnStart`.
  - One resolver: `isChecked` in `src/config/setup.ts` (the stored answer, else off when offered, else `DEFAULT_WHEN_NOT_OFFERED`). `allows`, `updateCheckAllowed`, `effectiveConfig` (`config show`, the saved choice the TUI gets), and `choiceSetup` (the App's choice, fully answered) all go through it. Before the first save nothing is inferred and nothing runs.
  - Every new option must have its entry in `DEFAULT_WHEN_NOT_OFFERED` (the compiler asks), be recorded in `offered` on save, and have that default stated in `CHANGELOG.md` and `docs/privacy.md`. Today `running` and `checkUpdates` start checked for older setups.
  - Writes: a Setup save or a turn-on records every option and writes `checkUpdates` explicitly (a turn-on writes the value it counted as). The first `jarbas config cli|feature` records every option too (only what it names is on). A later `config feature` adds the one feature it names; `config cli` leaves the list as it is. Reading never writes, and a discovery change adds no list.
- Opening a session, the exists check before it, and the handoff are never gated by the setup.
- Unchecking a CLI or feature stops future runs and deletes nothing.
- `jarbas config cli <name> off --purge` also deletes entries discovery added for that CLI (`source: "discovered"`). Entries added by hand are kept. Native sessions are never touched. If the purge fails after the uncheck, say that the CLI was switched off and the entries kept.
- `jarbas config cli|feature`: the first one saves a setup with only what it names, not the screen defaults. A repeat writes nothing.
- `jarbas sync` asks nothing and has no `--yes`.
- `r` in the TUI syncs even in manual mode, but only the CLIs allowed for Read sessions. The start-up sync and the refresh after a save obey the mode (Sync on start).
- Config version 1 or 2 reads as "not set up". Reading never writes.
- Forward compatibility of `config.json` and `catalog.json` (a rule to keep): a new item must be optional and ignorable by an older version. Never make an older reader fail on what a newer one wrote: no strict object, and no closed enum on anything a newer version may extend (`setup.clis`, `setup.features`, `setup.offered`, an entry's `provider`). Unknown data survives a write.
  - Config: unknown keys and names are ignored on read and kept on a save (`withUnknown` in `src/config/config.ts`); a version above 3 is read the same way and keeps its number. `jarbas config show` prints only the known parts.
  - Catalog: unknown keys (top level, entry, `native`) are ignored on read; an entry whose `provider` this version does not know is left out of everything (lists, counts, Home, sync, `show`/`rename`/`archive`/`remove`, the purge) and kept as it is, in its place. Every write goes through `mutate`, which puts it all back (`withUnknown` in `src/catalog/catalog.ts`); a version above 2 keeps its number. `remove` of a known entry drops its unknown keys with it. `list --json` and `show --json` print only the known fields. Version 1 stays strict.
  - Both: the helpers are in `src/storage/unknown-keys.ts` (a `__proto__` key stays a plain key). A known key with a wrong type or value is still an error (in the catalog it fails the whole file, so no write can drop it), so a newer version adds a new optional key, never a new value to a known closed set such as `syncMode` or `source`.
- Setup texts (welcome lines, CLI and feature details) must stay true to the code. Do not claim no conversation text is kept: a title can reflect it. Keep each CLI's stated facts: Home runs its `--version`; Codex may update `~/.codex`; OpenCode may upgrade its database and its titles cannot be checked against a first prompt.

### Update check

- The only network request Jarbas makes itself: one GET of `REGISTRY_URL` (`https://registry.npmjs.org/jarbas/latest`). `src/update/registry-fetch.ts` is the only module that calls `fetch`; everything else takes `FetchLatest` by injection (`CliDeps.fetchLatest`). `test/setup.ts` replaces that module and refuses any real `fetch` that leaves the process.
- Keep the request bare: no headers, `redirect: "error"`, the caller's signal plus a 3 s timeout, a byte cap on the body, never a rejection, never error text.
- Gate first: nothing is read or asked unless `updateCheckAllowed` holds on a config read when the check starts. On the first start (no saved setup) the App does not start it at all.
- Only `version` is taken from the answer, and only a plain `major.minor.patch` of safe integers (`parseLatest`). Nothing else is shown, stored, or logged. Compare with `isNewer` against `JARBAS_VERSION` when showing, not when storing.
- The cache is `update.json` next to the config file (it follows `--config`), written with `mutatePrivateFile`, holding only `checkedAt` and an optional `version` (a failed try stores the time too, so an offline start waits a day, and keeps the version of an earlier answer). A corrupt or unreadable file is absent. At most one request per `CHECK_INTERVAL_MS`; a future `checkedAt` is stale.
- The update command comes from `updateCommand` over the real path of Jarbas's own code (`runningFile`): only the fixed label leaves it, never the path.
- Only the TUI runs it, once, after the first draw, beside the start-up sync: never busy, never holding keys. Aborted on quit, before a handoff, and on unmount; a late answer draws nothing. One-shot commands (`list`, `sync`, `config`, ...) never run it.

### Claude Code

- Only two files import the SDK at run time: `src/providers/claude/lister.ts` (`listSessions`, `getSessionInfo`) and `src/providers/claude/account.ts` (`query`). Both take them by injection. Other files may import its types only.
- The account read (`src/providers/claude/account.ts`, for Claude Code's overview) uses `query()` in streaming-input form with an input that never yields: never send a prompt or a user message, never call a model. It calls only `accountInfo()` and `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`, the second only for Anthropic's own API (not Bedrock, Vertex, or another `apiProvider`). Keep the input open until the answers are in: its end closes `claude`'s stdin.
  - Always pass `skipBehaviors: true` to the usage method. Without it Claude Code scans every local transcript. A test fails without it.
  - Start only the detected program: `pathToClaudeCodeExecutable` is the path detection found, and `spawnClaudeCodeProcess` refuses any other command (the SDK swaps a `.js` path for a runtime) and a second start. Never let the SDK start its bundled binary.
  - Isolation options, each pinned by a test: `settingSources: []`, `strictMcpConfig: true` with no `mcpServers`, `persistSession: false`, `tools: []`, `permissionMode: "dontAsk"`, `cwd` = home. Never pass `hooks`, `plugins`, `agents`, `allowedTools`, `canUseTool`, `env`, `stderr`, `debug`, or `debugFile`.
  - Whitelist: build a fresh object from `accountInfo()`'s `email`, `organization`, `subscriptionType`, `apiKeySource` (matched against the known API key sources, never shown), `apiProvider`, and from the usage reply `subscription_type`, `rate_limits_available`, and `utilization` and `resets_at` of `five_hour`, `seven_day`, `seven_day_opus`, `seven_day_sonnet`. Never read `tokenSource`, `session`, `behaviors`, `seven_day_oauth_apps`, `model_scoped` (server text), or `extra_usage`.
  - Same memory-only, `visibleText`, and one-failure-line rules as Codex below. Bounded by `CLAUDE_ACCOUNT_DEADLINE_MS` plus its stop (`CLAUDE_WORST_CASE_MS`), inside `ACCOUNT_READ_TIMEOUT_MS`, and aborted when the page is left.
- `exists` tries `getSessionInfo(id, { dir })`, then `getSessionInfo(id)`. Only a miss in both is "not found". Keep only the boolean.

### Running sessions

- The feature `running` (Show running sessions) gates it through `allows(setup, "running", "claude-code")`, read from the config at the start of every read (`createRunning` in `src/cli/tui.ts`, `createRunningRead` in `src/providers/running.ts`). Gate first, then `findCli`, then the start.
- The exact command: the detected absolute `claude` path with the argument array `["agents", "--json"]`, stdin ignored, `cwd` home, through `runBounded` (`AGENTS_DEADLINE_MS` 5 s, `AGENTS_MAX_BYTES` 256 KiB, the signal). Never a bare name, never a shell, never the SDK's bundled binary.
- Keep only three fields per element (`parseRunning`): `sessionId` (through `isNativeId("claude-code", ...)`), `pid` (positive safe integer), and `status` (`idle`, `busy`, `waiting`). An element that does not fit is skipped. Never keep, store, log, or show `cwd`, `name`, or any other field. Build each `RunningSession` from scratch.
- Memory only: never in the catalog, a file, or JSON output. The `pid` is used only by the jump (below) and is never shown.
- TUI only: once after the first draw (with a saved setup), each time Sessions opens from Home, on `r` beside the sync, and for Enter on a running session (the fresh read, below). No timer, no polling. One-shot commands never run it.
- Never two at once: while a read is in flight, opening Sessions starts none (the one in flight serves) and `r` does nothing, on Home and in the list, and its hint is left out (`refreshing` in `hintItems` and `homeHintItems`). Every other key and navigation stay available: the read is never busy (except the fresh read of Enter on a running session, below). The checks read `useRunning().isReading()` (a `useLatest` getter), so a second `r` or `1` in the same tick sees the read the first one started.
- `useRunning` holds one runner (`createProbeRunner`): a new read would abort the one in flight and chain behind it, and an aborted read's answer is dropped; with the rule above the App no longer starts one over another. Aborted on quit and on unmount; `stop`ped with the version runner before a handoff and before `exit({ launch })`. `abort` and `stop` end `reading` too: an aborted read never answers, and `r` must not stay locked.
- The status: while a read runs (and the saved choice shows the marks), `StatusLine` (`src/tui/components/status-line.tsx`, with `useSpinner`) draws `STATUS.reading` with a spinner on the line that already holds the status: the list's status line, Home's sync line. A running sync wins with its own text (`Syncing...` in the list, `Sync: running` on Home), also with the spinner. An open or a save keeps its plain text. The non-busy texts (notices, refusals, the sync line) are drawn as before, never through `StatusLine`'s red branch. A read that fails says nothing: the status goes away.
- Silent failure: an old Claude Code without the command, a non-zero exit, a timeout, bad JSON, or too much output is an empty list. No text, no stderr, no path anywhere.
- Matching (`runningByEntry` in `src/tui/lib/running.ts`): provider `claude-code` and `nativeSessionId === sessionId`, missing entries left out, running sessions not in the catalog ignored, a duplicate ID takes waiting over busy over idle.
- Enter on a running session (`openChecked`, `decide` in `src/tui/app.tsx`), also Ctrl+Enter and Shift+Enter (once a new-tab target exists):
  - Only when the saved choice shows the marks and the entry has one (read from getters: `getSaved`, `useRunning().getSessions`). Otherwise Enter is exactly as before and nothing extra runs.
  - Fresh read first: `useRunning().fresh()` (the read in flight serves, else one new read, whose answer replaces the marks). The shell is busy with `STATUS.reading` and the spinner, `working` set in the same tick, so a second Enter does nothing. A failed, empty, or "no longer running" answer opens as before, with no question.
  - Then the jump (`RunningJump`, `src/launch/jump.ts`): the gate (`allows(..., "running", "claude-code")` from the config), only when tmux (`TmuxAvailability.available`) or iTerm2 (`ItermAvailability.available`, the one check of the iTerm2 targets: macOS, in iTerm2, not over ssh, osascript present; never a second check) can be reached, then `locateRunning` (`src/launch/locate.ts`).
    - The order is fixed: a tmux pane first (only inside tmux), then iTerm2, then `unreachable`. A pane gets `[tmuxPath, "switch-client", "-t", pane]` through `spawnTmux`; with no pane on that terminal and iTerm2 available, the terminal is an iTerm2 candidate for `selectItermSession`.
    - `switched` and `failed` are the fixed `STATUS.switched` and `STATUS.switchFailed`; Jarbas stays on the list (not a handoff). The pane Jarbas runs in (`TMUX_PANE`) is never a target, nor the iTerm2 session it runs in (the script compares the session `id` with the UUID of `ITERM_SESSION_ID`, `itermSessionId`, and prints `self` before it selects anything).
  - `unreachable` asks with `ConfirmDialog` (`ALREADY_RUNNING_TEXT`, Yes / No, No selected first, Escape cancels): Yes runs the open the key asked for; No and Escape do nothing. The `o` menu never asks or reads: it is the deliberate way to open another copy.
  - `locateRunning` stays provider-neutral, free of UI imports, and changes nothing (it knows only a pid). `ps` is found on PATH with `detectCli("ps")` under the detection timeout, only when tmux or iTerm2 can be reached, once for both routes, and started with exactly `["-o", "tty=", "-p", String(pid)]` (`PS_DEADLINE_MS`, `PS_MAX_BYTES`); tmux with exactly `["list-panes", "-a", "-F", "#{pane_tty} #{pane_id}"]` (`PANES_DEADLINE_MS`, `PANES_MAX_BYTES`), both through `runBounded`, exit code 0 only.
  - The iTerm2 select (`selectItermSession`): the constant `ITERM_SELECT_SCRIPT` through `/usr/bin/osascript` and `spawnOsascriptSelect` only, through `runBounded` (`SELECT_DEADLINE_MS`, the same 10 s as an open, for the Automation question; `SELECT_MAX_BYTES`), exit code 0 only. The device `/dev/<tty>` and the own session ID travel only as arguments after the script lines (`itermSelectArgs`, which checks both again and throws before a start); never build script source from them. Its stdout is parsed strictly (`parseItermSelect`): exactly `found`, `missing`, or `self`, with one optional line break; anything else is a failure (`failed`). `missing` and `self` are `unreachable`. It never starts iTerm2 (it prints `missing` when iTerm2 is not running).
  - Strict parsing: the terminal name must match `^[A-Za-z0-9]+(?:/[A-Za-z0-9]+)*$` (32 characters at most; `??`, `?`, empty, or anything else is no terminal), and a pane line must be exactly `/dev/<tty> %<digits>`, one match only. Nothing read from `ps` or tmux is used as an argument except a pane ID that passed `^%\d+$` and a terminal name that passed the terminal pattern (`isTtyName`, `src/launch/tty.ts`).
  - The pid, the terminal name, the pane ID, and the iTerm2 session ID live only for that action: never stored, logged, or shown. Never show stderr, a path, AppleScript error text, or what tmux or osascript printed. Aborted on quit (the fresh read through `useRunning().abort`, the jump through its signal).
- The list mark (`RUNNING_MARKS` in `row.ts`) comes after the archived mark: `[archived] [busy]`. A mark is whole when it leaves the title 4 cells; when both do not fit, the running mark stays whole and the archived mark is cut with the title. `[idle]` is in `ACCENT_COLOR`, `[busy]` and `[waiting]` in `RUNNING_ACTIVE_COLOR`, never on the selected row. The search does not match the marks.

### Codex

- Keep `-c features.plugins=false` in the app-server arguments. Without it Codex clones a plugin repo, opens network connections, and leaves temp dirs in `~/.codex`.
- Keep `useStateDbOnly: true` in `thread/list`. Without it pagination ends early and entries are wrongly marked missing.
- Keep `modelProviders: []` (omitted lists only the current provider) and `sortKey: "recency_at"` (a page-cap stop keeps the most recent threads).
- Send the cursor back unchanged with the same filters and sort key. Recheck the `thread/list` schema before upgrading Codex.
- Always close the client, also on failure (`withAppServer`). Close stdin only after the last response.
- The account read (`src/providers/codex/account.ts`, for Codex's overview) uses the same client and calls only `account/read` with `{}` and, for a ChatGPT login only, `account/rateLimits/read` with no params. Never send `refreshToken`, and never call `getAuthStatus`, `config/read`, or any other method for it.
  - Whitelist: build a fresh object from `type`, `email`, `planType`, `workspaceName`, and, per window, `usedPercent`, `windowDurationMins`, `resetsAt`. Never read or keep user or account IDs, credits, `rateLimitsByLimitId`, `workspaceRouting`, or anything else.
  - Email and workspace name pass `visibleText` (no `UNSAFE` character, length cap) or are left out. The result lives in memory only while the page is open (`FORGET_ON_LEAVE` in `use-inventory-probe.ts`): never stored, logged, or shown elsewhere.
  - Any failure is one fixed line in red on the page's status line, never the provider's error text. The client tells apart only code -32600 with `data.reason` `usageUnavailable` (`E_UNAVAILABLE`, quiet: no limit rows); it never reads an error message.
  - It is bounded by `ACCOUNT_READ_TIMEOUT_MS` (detection plus the client's worst case) and aborted when the page is left.

### OpenCode

- Experimental, tested with fakes only. Do not call it verified. Never run the real `opencode` in a check, test, or script without the owner's approval: it can migrate the owner's data.
- Every `api` call and the resume (`--session <id>`) carries `--standalone`. `--version` is the only call without it. Without the flag OpenCode starts a background service.
- Version gate first: `opencode --version` must show major version 2 or more before any `api` call or `--session` is sent. Version 1 reads an unknown word as a project folder.
- Version 1 is `ProviderUnsupportedError`: a notice and status `unsupported`, never a failure or non-zero exit, and the provider's entries are left alone. On open it refuses with the fixed unsupported text for every target.
- Never parse stdout after a non-zero exit (an error body quotes its input). In the exists check read only the error body's `_tag`.
- Never put a session ID in an error, log, or output. Keep the `OpencodeError` name and codes: the UI and callers branch on them.
- Never read or keep `metadata`, `permissions`, `revert`, `model`, `agent`, `tokens`, `cost`, `fork`, `outcome`, or `subpath`.
- Session IDs must have the OpenCode shape, `ses_` and letters and digits (`isNativeId`, through `isOpencodeId`). An invalid ID never starts a process.
- A page over the item limit is `E_PROTOCOL`, never cut: cutting would lose entries that then get marked missing.
- Validate the cursor (`^[A-Za-z0-9_-]{1,4096}$`) before sending it back. Send `limit` with every cursor. Keep `order=asc`: a descending walk misses sessions updated during it.
- No length heuristic on titles; drop only the placeholder title.
- The exists check runs for any OpenCode entry before an open, because OpenCode creates a new session for an unknown ID.

### Sync and discovery

- A listing that stops early (page cap, repeated cursor, late timeout) returns `complete: false`. Sync then adds and refreshes, never marks that provider's entries missing, and warns.
- Archived sessions (Claude `archived: true`, Codex archived threads, OpenCode `time.archived`) and OpenCode child sessions (`parentID` set) are not imported; their IDs go to `skippedIds` so existing entries are not marked missing.
- Sync, discovery, and the catalog are global. The TUI scope only filters what is shown.

### Launch

- `createPreparer` runs the same checks for every target before anything starts: entry not missing, CLI found, project directory exists and is a directory, ID valid (`isNativeId`: a UUID for Claude Code and Codex, `ses_` and letters and digits for OpenCode), then the provider's `exists` if any. Refuse with a fixed text.
- `exists`: only a definite `false` or `ProviderUnsupportedError` refuses. A throw, a timeout, or no `exists` means unknown, and the open goes on. Never store or print the result.
- In-terminal open: `spawnSync(cmd, args, { cwd, stdio: "inherit" })` inside Ink's `suspendTerminal`. Never an async spawn (the parent would steal the child's keystrokes). No extra flags.
- No environment changes for the native CLI. The one exception: `open-native` replaces `PATH` with the parent's validated `pathEnv`.
- Resume args: Claude `--resume <id>`, Codex `resume <id>`, OpenCode `--session <id> --standalone`.
- Install no-op SIGINT and SIGQUIT handlers while the child runs; remove them shortly after, also when the spawn throws.
- After the child ends, print one fixed-format line with the exit code or signal. Capture nothing from the child.
- Abort the version runner before every sync and open, and `stop` the runners (bounded wait) before `suspendTerminal` and before `exit({ launch })`, so no `--version` child runs beside provider programs or after the handoff.
- After the `prepare` checks and before a tmux or iTerm2 start, check `quitting`; the `working` ref guards a second confirmation in the same tick.

### tmux targets

- The directory check is load-bearing: tmux silently starts in the home folder when `-c` points nowhere.
- Apply `escArg` to the program and every argument, and `escDir` to `-c` (tmux expands formats there). Do not change them without tests with awkward values.
- `tmuxArgv` refuses a command with no argument after the program (tmux uses a shell then).
- No `-t` on `new-window` (tmux refuses both pane and window targets there).
- Statuses are fixed texts; never show what tmux printed.
- Live checks of the argument array only on an isolated server (`tmux -L <name> -f /dev/null`), never the user's server or config. Kill it afterwards and confirm no process is left.

### iTerm2 targets

- Known open bug: Ctrl+Enter and Shift+Enter are unreliable in iTerm2.
- No automated or manual check may send an Apple Event without the user's approval. `osacompile` is fine. Never run `osascript` against an application in a check.
- The script is the constant `ITERM_SCRIPT`. Data reaches it only through `on run argv`. Never build script source from data.
- Map results of the open script to texts by outcome only, never by reading AppleScript output. The one exception is the select script of a running session (see "Running sessions"): its stdout is read as exactly one fixed word.
- Not available over ssh (`SSH_CONNECTION` or `SSH_TTY` set): iTerm2 forwards `LC_TERMINAL`, so a tab would open on the wrong screen.
- Command text alphabet: only `[A-Za-z0-9/._-]` and single spaces (`COMMAND_TEXT`). Never widen it or add quoting. Everything else travels in the hex payload.
- In dev mode use the tsx loader through `node_modules/tsx`, never tsx's `cli.mjs` (its relay kills the session on Ctrl+C).
- Payload: lowercase hex JSON with a size cap; it fails closed on an invalid `pathEnv` or above the cap.
- `jarbas open-native <payload>` is hidden and treats the payload as untrusted:
  - exactly one argument; any option (`-h`, `-V`, root options), `--`, or extra argument prints one fixed line and exits 1;
  - never echo the payload or the arguments;
  - strict schema, ID through `isNativeId`, `cwd` an existing absolute directory, `cliPath` an existing absolute executable named exactly `claude`, `codex`, or `opencode` (`CLI_NAMES`, from `src/providers/cli-detect.ts`);
  - launch through `resumeCommand`, `runGuarded`, and the injected spawn.

### Inventory readers

- Read config files and skill folders only while their area or an agent's overview is open, never on Home. The overview starts the same area reads (`enterAgent` in `useInventoryProbe`), narrowed to its one CLI (`only`), and only those `overviewReads` allows from the saved choice; the read checks the config again. Claude Code's and Codex's overviews also start the account read (`ACCOUNT_PROVIDERS` in `src/providers/account.ts`), once per opening, never polled. Both readers return the one provider-neutral `Account`; the page never knows which produced it.
- Every read is time-bounded and ends at once on abort. Drop late results.
- Never log, print, or store anything from these files or folders.

MCP servers:

- `src/inventory/mcp/config-file.ts` is the only module that opens a native CLI config file: read-only, `O_NONBLOCK`, regular file only (links followed), size-capped, UTF-8 only.
- Only these two files: Claude `<CLAUDE_CONFIG_DIR or ~>/.claude.json`, Codex `<CODEX_HOME or ~/.codex>/config.toml`. A location variable counts only when it is an absolute path (`absoluteDirectory`). No other variable is read.
- Claude: only top-level `mcpServers`, never `projects`, `oauthAccount`, or ID keys. Codex: only the `mcp_servers` table. The parsed document stays local to the parser.
- Only name, type, and the Codex `enabled = false` flag leave the parsers. `serversOf` builds each `McpServer` from scratch; never spread, copy, or return an entry.
- `type` is always one of the fixed constants, never file text. With no `type` key, judge only by the existence of `command` or `url`. Never read `args`, `env`, `headers`, `http_headers`, `oauth`, or any other field.
- Drop parse error messages (they quote the file). Failures are fixed states with no error text or path.
- Do not add a field to `McpServer`, or merge servers by URL, without the owner's approval. Do not thin the marker-string tests.

Skills:

- `src/inventory/skills/skills-files.ts` is the only module that touches the file system for skills. Its interface (`SkillFiles`) has `list` and `kind` only. Never add a read: no `SKILL.md`, frontmatter, or any file in a skill folder is opened.
- Only folder name, CLI, and source label (`own`, `synced`, `built-in`) leave the reader. Name by folder name only, never a relative path.
- Folders listed, and nothing else: Claude `<claude dir>/skills` and `skills/synced/<any>/`; Codex `~/.agents/skills`, `<codex dir>/skills`, `<codex dir>/skills/.system`. Same absolute-only rule for `CLAUDE_CONFIG_DIR` and `CODEX_HOME`. Never plugin, marketplace, project, `/etc/codex`, settings, or `manifest.json`.
- Links:
  - Claude own skills: folder links are followed, and a `SKILL.md` that is a link counts.
  - `synced`: no link is followed at either level, a linked `SKILL.md` does not count, and a `synced` that is itself a link lists nothing.
  - Codex `.system`: no link followed; a `.system` that is a link counts as absent.
  - Codex own roots: folder links are followed anywhere (known limitation). The walk caps (depth, folders, entries per root) bound it; keep them.
- Skip hidden names. Skip a Claude folder with `.claude-plugin/plugin.json`.
- Check the reader's own signal before every list and type check, so an abandoned walk stops.

### TUI open flow

- Open targets are data (`src/tui/screens/sessions/open-targets.ts`). A new way to open is one more item plus its step in `App`'s `openTarget`, the one open flow; the menu does not change.
- An unavailable item shows a fixed reason and is never confirmed.

## Testing rules

### Isolation

- No provider or LLM calls in automated tests. Live checks are manual only.
- Never run the real `claude`, `codex`, `opencode`, `tmux`, `osascript`, or `ps` in tests. `test/setup.ts` mocks the SDK (`listSessions`, `getSessionInfo`, `query`) and every spawn module, the config-file reader, and the skills file access, and fails any test that reaches them. Keep it that way for any new spawn or reader module.
- Never read or list `~/.claude`, `~/.claude.json`, `~/.codex`, `~/.agents`, or OpenCode data folders in tests. Never write the real `~/.jarbas`.
- Use temp folders, fake homes, and explicit `--catalog` and `--config` paths.
- Inject home, cwd, clock, IDs, listers, env (`CliDeps.env`), platform, terminal checks, spawns, and file access. Only `createContext` falls back to `process`.
- Each spawn module has its own test (`vi.importActual`, mocked `node:child_process`).
- Never run `jarbas sync`, `list`, `tui`, or bare `jarbas` against the real home without the user's approval.
- The one approved exception: `src/cli/bin.test.ts` runs `sync --json` with the real Claude SDK over an empty temp `CLAUDE_CONFIG_DIR`, with `HOME`, `CLAUDE_CONFIG_DIR`, `--catalog`, and `--config` all in its temp folder, and decoy `codex` and `opencode` that must not start.

### Ink tests

- Always pass a `height` (the fake stdout has no rows).
- Assert with `vi.waitFor` or an awaited promise, never after a fixed sleep or `tick`.
- A negative test waits for a positive marker first and names the input that would break it. Where nothing can be drawn (after exit), turn the event loop a fixed number of times.
- A key written right after a frame change can be lost (Ink subscribes keys in an effect). `pressUntil` repeats a key: use it only for harmless keys (`j`, `k`, Escape) with a check true after one press. Never for toggles, Enter, Ctrl+Enter, or the key a negative test is about.
- Every App test starts on Home and reaches a screen with the real keys (`drawSessions`, `enterArea`). There is no test-only start screen.
- For a key in the same tick as a screen switch, write the kitty Escape (`KITTY.escape`); a legacy lone Escape is held 20 ms.

### Test economy

- One owner per behaviour: test a rule fully at the lowest layer (pure, component, App, CLI). Higher layers get one test per wire.
- A new target, provider, or screen gets its own wiring tests, not a copy of another's matrix. A layer that does not read the provider is tested with one provider.
- Every bug fix needs a regression test that fails before the fix, at the layer where the bug lives. Search for an existing test to extend first. When a review asks for a test, name its one layer.
- A table row is a new input class or boundary. Check constants in one loop with a message per item. Use `BOUNDARY_HEIGHTS` for sizes.
- Split a test file over 5 s; shared setup goes in `test/`, not copied.
- Never thin these without the owner's approval: privacy tests, safety refusals (ID, paths, payload, alphabet, escaping), process handling (spawn modules, guard, kill order), timing bounds, storage and lock tests.

## UI rules that are not obvious

- Same-tick rule: key handlers read getters from `useLatest` (`src/tui/hooks/use-latest.ts`), never render state. A screen's `blocked` reads `getScreen()` (and `working` where relevant). A hidden screen is not subscribed to keys. Why: a key written in the same tick as a switch reached the old screen; a double Enter must never open a session.
- Keys that leave: `q` quits only on Home, and on the first-start Setup (no Home behind it). On Sessions, MCP servers, Skills, an agent's overview, and Settings opened from Home, `q` does nothing and Escape goes back to Home. Ctrl+C quits from anywhere. In the "Open in" menu `q` closes the menu. While a text is typed (the session search) `q` is a letter.
- Add one regression test per new screen switch (`app-home-switch.test.tsx`, `app-setup-switch.test.tsx`).
- Same for details: `useDetails().key` reads the getter; a screen ignores a key it returns true for.
- The list's selection (kept as a `Selection` of ID and row, resolved against the rows shown), scroll window, and archived toggle are `useLatest` values too, and its handlers work from `latest()`, so every move key written in one tick counts.
- Saving the Setup sets `working` in the same tick so a second Enter does nothing.
- A page whose feature is off (`mcp`, `skills`, `sync`) shows a turn-on dialog in place of its content: App decides it from the saved choice (`promptKind` in `src/tui/lib/turn-on.ts`), and `TurnOnPrompt` (a thin wrapper that maps the feature and kind to texts and Yes / Not now to `onConfirm` / `onBack`) draws it with the shared `ConfirmDialog`.
  - Feature off with a CLI checked: Yes (Enter on it, or `y`) saves the choice with the feature added (through `saveSetup`, busy and quit rules as in `save`, a failure shows `SETUP_TEXTS.saveFailed` in the card, under the options), stays on the page, and re-runs only that area's read (Sessions: a sync like `r`). No CLI checked: the page says so and Yes opens Settings. Not now (Enter on it, or `n`) and Escape go Home and save nothing. Left, Right, `h`, `l`, and Tab move the selection; every other key, `q` included, does nothing.
  - Sessions shows the dialog only when no non-missing entry exists. Stored sessions stay reachable with sync off, so the list is never replaced then. The list stays mounted (hidden) under the dialog, so its state survives.
  - The dialog's `blocked` reads `getScreen()` and `working`; its selection is a `useLatest` value, so Right then Enter in one tick chooses Not now. The `notChecked` texts of the MCP and Skills views stay as the fallback for a read that reports `not-checked` anyway.
  - The parts are generic and know no feature: `Card` (Ink's rounded border in the Jarbas green `WORDMARK_COLOR`, one fixed outer width, or no border), `Options` (a row of labelled options, the selected one `❯` and inverse), `ConfirmDialog` (title, card, hints, keys), and `confirmLayout` (the pure layout: what goes first as the height shrinks, the border below 40 columns). Reuse them for the next page that asks a question; a card line is at most 66 characters at 80 columns.
- One way to draw a titled frame: `Panel` (`src/tui/components/panel.tsx`). `<Panel title right? detail? width rows framed color?>`: the title (and an optional count or position at the right) sits in the top border, `rows` lines of content, `rows + 2` lines in all. Pass `color={ACCENT_COLOR}` for a page's own panel (border and title in the Jarbas green, the title bold, the right-hand text plain); without it the border is dim, as for the details popup and the "Open in" menu. Do not draw a second kind of titled frame (`Card` is for a question, with Ink's own border).
- `ACCENT_COLOR` (`src/tui/components/accent.ts`) is the one definition of the Jarbas green; `WORDMARK_COLOR` and `CARD_COLOR` are that constant. Use it for the panel colour and the selected mark, never a second hex.
- A page with a table or a list (MCP servers, Skills, Sessions, Home, Settings) puts it in a green `Panel`: column header dim (`PANEL_HEADER_STYLE`, also in the unframed fallback; there is no bold cyan header any more), the selected row inverse with `RowMark` (a green `❯` in its first two columns; the other rows two spaces), and the count at the right of the top border through `countLabel` (`4 servers`, `1 server`). The panel is as tall as its rows, not stretched, and is drawn from column 0 at the full width (like the Sessions panel); state lines and notes go under it, outside it.
- The area pages (`areaLayout`, a pure function of height, width, and size): the frame costs what the title line and the blank line under it cost (the top border is the title line, the bottom border takes the blank's place), so it appears at the height where that blank used to. It is never drawn without rows (a note alone, "No MCP servers found.") and not below `MIN_FRAMED_WIDTH` (40) columns: the page is then the unframed drawing (title line, blank, header, rows, with the new mark and dim header). As the height grows the rows beyond the third come before the frame (so a long list is framed too), and the borders are the first fixed part to go as it shrinks. Every line is cut to the width, never wrapped.
- Home (`homeLayout`) has two panels, Agents (the CLI table: header dim and moved in by the mark's two columns; each agent row selectable with `RowMark`, the selected one inverse with no agent colour and no `experimental` colour, as the session list draws its selected row) and Areas (no title, a plain top border; the selectable lines `❯ 1 · Sessions`, `RowMark`, the count in parentheses, dim, one space after the label: `Sessions (15)`, or `Sessions (15, 3 running)` when catalog sessions run), both or neither. One selection runs across both (the agents, then the areas, clamped at the ends) and starts on Sessions; Enter on an agent opens its overview, the digits open the areas from anywhere. An agent row the height leaves undrawn cannot be selected, and the Agents rows scroll to the selected one when only some fit. The `·` after the area number is in `DIVIDER_COLOR` (the amber second accent in `accent.ts`; its only other uses are `WARN_COLOR`, Home's update line, `LIMIT_HIGH_COLOR`, a usage bar from 80% on Claude Code's and Codex's overviews, and `RUNNING_ACTIVE_COLOR`, the `[busy]` and `[waiting]` marks of the Sessions list), except on the selected row, where it stays plain because under the inverse it would be an amber block. `Panel`'s `title` is optional. The sync line stays one dim line under the Agents panel, outside it: it does not always fit in the top border (the skipped texts are up to 74 characters, the border has 65 at 80 columns). The panels are the last part `homeLayout` adds (all else, the bar included, must show, and `FRAME_EXTRA_LINES` lines be left), so they are the first thing to go as the height shrinks; they replace the blank line between the sync line and the areas. Below `MIN_FRAMED_WIDTH` columns or the height they need the page is today's unframed drawing with the new mark and the dim header.
  - The update line (a newer Jarbas, `updateLine`) is one line in `WARN_COLOR` (the amber) directly under the title block (the logo and the tagline), above the Agents panel. `homeLayout` adds it right after the areas (`updateRows`, default 0), so it is the last thing dropped before an area; the focus list takes the Agents rows from the layout with it, so an agent row the update line pushes out cannot be selected. The page without it is exactly the page as before.
- An agent's overview (`screens/agent/`, `agentLayout`): a green `Panel` titled with the CLI's full name (`cliName`) holding a two-column list of label and value that is not selectable, then for Claude Code and Codex (CLI checked) an `Account` panel (Account, Plan) and a `Usage limits` panel, with the label column shared; the not-checked note, the status line (`StatusLine`), and `esc home` under them. A value not read yet is a dim `-`, and the status line says what runs, with a spinner. Its data is `agentOverview`, a pure function of the agent's Home row, the saved choice, and the area results; a feature that is off is decided from the saved choice before any result, so a result left by the MCP servers or Skills page never shows. The account, plan, and usage limits of Claude Code and Codex have no Settings option: they need that CLI checked. Each usage window is its own field (`limit-1`, `limit-2`, ...), labelled from its length and model (`5-hour`, `Weekly`, `Weekly Opus`). The `Usage limits` panel holds one dim line `reading` before the answer, and `-` after a failure or with no window; a login with no plan limits (an API key) has no such panel. A failed read is one red line on the status line until the page is left, and the fields stay `-`. A limit line drops its bar first, then the reset time, as the width shrinks. As the height shrinks the separate panels go first, then the single frame (sections separated by a blank line), then the unframed drawing; the hint line goes last, the status line just before it. No frame is drawn below `MIN_FRAMED_WIDTH`.
- Settings and the first-start Setup (`setupLayout`) have two panels, CLIs and Options (the four features, then Sync on start, then Check for updates), in place of the two headings and the blank line between them; one selection runs across both (3 + 6 items). Show running sessions has no page and no turn-on dialog (`PageFeature`, `PAGE_FEATURES`). They are the last part added (after the welcome block and the art), cost one line more than the headings, and are dropped first. A checked box `[x]` is drawn whole in `ACCENT_COLOR`. The page title line above the panels (`Settings`, `Set up Jarbas`, and the turn-on dialogs' titles) is bold in no colour, the same everywhere; the green is for frames, marks, and checked boxes.
- The description bar (`DescriptionBar`, drawn by `ScreenFooter`) is one dim line directly above the hints; a failure takes its place in red, not dim. `BAR_ROWS` is 1. The blank line above it is the screen's flexible spacer: there when the height leaves a line over, never a row taken from the content. Every layout that has a bar (`areaLayout`, `homeLayout`, `setupLayout`) counts `barRows` lines for it.
- Colour is never the only signal: every colour has a word or mark next to it.
- `agentColor` and `providerStatus` are `Record<Provider, ...>` so a new provider fails to compile until it has both. Names shown in the UI come from `src/tui/lib/row.ts` only: `agentLabel` (short, "Claude") and `CLI_DISPLAY_NAMES` (full, "Claude Code", also through `cliName`).
- Short texts are at most 78 visible characters, details lines at most 76. No path in a text except the fixed names already allowed in `status-texts.test.ts`. Backticks in a text must be paired. Write texts that read right without colour.

## Module map

- `bin/jarbas.ts` - CLI entry point.
- `src/cli/` - Commander commands. `program.ts` decides what bare `jarbas` runs; `tui.ts` wires the probes; `open-native.ts` the hidden command.
- `src/catalog/` - the metadata store. `providerSchema.options` is the one provider order.
- `src/config/` - `~/.jarbas/config.json`. `setup.ts` holds `allows`, the consent rule.
- `src/discovery/` - sync merge and filters, `LISTER_TIMEOUT_MS`.
- `src/providers/` - one folder per CLI, the lister interface, detection and the install method, title cleaning, provider status.
- `src/launch/` - open checks (`open.ts`), resume args, spawns, tmux and iTerm2 openers, `open-native` payload.
- `src/process/` - `runBounded`, `runDetached`, `guardChild`, `within`.
- `src/inventory/` - Home's CLI table data, version checks, MCP readers (`mcp/`), skills readers (`skills/`), and the account read of Claude Code's and Codex's overviews (`account/`). `probe.ts` builds the probes; `probe-runner.ts` owns a run.
- `src/storage/` - private files, atomic writes, lock, path helpers, the unknown-key helpers of forward compatibility.
- `src/update/` - the update check: `registry-fetch.ts` (the one network request), `latest.ts` (parse and compare), `cache.ts` (`update.json`), `install-method.ts` (the update command), `check.ts` (the gate and the run).
- `src/tui/` - Ink screens. `app.tsx` is the shell and holds `openTarget`; `hooks/use-inventory-probe.ts` holds the runners.
  - Folders: `screens/` (`home`, `setup`, `sessions`, `agent` (the overview), `areas` with `mcp` and `skills`), `components/` (shared drawing: `panel.tsx` with `border.ts` (the titled frame), `accent.ts` (the green), `row-mark.tsx` (the selected mark), `description-bar.tsx`, `card.tsx`, `options.tsx`, `confirm-dialog.tsx`, and the `turn-on-prompt.tsx` wrapper among it), `hooks/` (React hooks), `lib/` (shared pure helpers: `layout.ts`, `row.ts` for styles, colours, and the CLI names, `count-label.ts`, `areas.ts` and `agents.ts` for Home's selectable rows and their texts).
  - Import rule: a screen never imports another screen's folder (`areas/mcp` and `areas/skills` may import `areas/`); `components/`, `hooks/`, and `lib/` never import from `screens/`. Lint enforces it (`no-restricted-imports` in `eslint.config.js`).
- `src/text.ts`, `src/version.ts` - shared text helpers; `JARBAS_VERSION`.
- `test/` - `setup.ts` (global fakes), harnesses, fake children, TUI fixtures.
- Tests live next to their source (`foo.ts`, `foo.test.ts`).

## Changelog

- `CHANGELOG.md` follows "Keep a Changelog". New entries go under `## [Unreleased]`.
- Before every commit that changes what a user sees or does (a feature, a fix, a changed key, command, text, or file location), update `[Unreleased]`.
- Read the section first. Change or merge an existing line when the commit touches the same thing. Add a new line only when nothing covers it.
- One short line per change, written for a user, not for a developer.
- No entry for refactors, tests, docs, or CI.
- A release renames `[Unreleased]` to the version and date, and adds a new empty `[Unreleased]`.

## Working rules and documentation

- Explain proposed changes first. Work on one approved slice at a time.
- The lead session plans and reviews. Implementation is delegated to subagents.
- Commits: one short line, authored solely by Christiano Teixeira, no co-author lines.
- Work on `main`. No feature branches or PRs for now. Never push without the user's explicit request.
- Never `git add .`. Stage files by name.
- No stub or placeholder code, no dynamic imports, avoid `any`.
- Keep plans, designs, reviews, and progress notes in the maintainer's private notes, not in this repository.
- `README.md` holds usage and setup; `docs/privacy.md` holds the user-facing privacy page; `CHANGELOG.md` holds what changed for users; `AGENTS.md` holds agent instructions. Keep them true to the code when behaviour changes.
- Do not add planning or review artifacts to the repository unless the user asks for an exception.
