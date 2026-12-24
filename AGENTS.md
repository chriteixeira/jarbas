# Jarbas

Jarbas is a terminal app that finds Claude Code, Codex, and OpenCode sessions across projects, keeps a metadata catalog of them, and opens them in the real native CLI.
It has a CLI (catalog commands, `sync`, `config`) and an Ink TUI (`jarbas tui`, or bare `jarbas` on a terminal) with Setup, Home, Sessions, MCP servers, Skills, Settings (with the Create and Restore pages under its Backup part), and an overview page per agent.
This file holds the rules the code and tests do not show. `README.md` holds usage.

## Commands and gate

- Always run pnpm through corepack: `corepack pnpm <script>`. Never bare `pnpm` (it may not be the version `packageManager` pins).
- Scripts: `typecheck`, `test`, `test:watch`, `lint` (zero warnings), `build`, `audit`, `jarbas` (dev run via tsx), `jarbas:fresh` (dev run with empty config and catalog in a temp folder), `check`.
- `corepack pnpm check` is the gate (typecheck, test, lint, build, audit). Run it after every meaningful change.
- An audit advisory fails the gate: fix it by upgrading the responsible dependency. An audit that cannot reach the registry is a failure, not a pass.
- No `auditConfig` ignores, `overrides`, or `--audit-level` thresholds without the owner's approval and a written reason.
- CI: `.github/workflows/ci.yml` runs the gate on Ubuntu for pushes to `main` and PRs; `.github/workflows/audit.yml` runs `pnpm audit` daily.
  - Pin actions by full commit SHA with a version comment; update both together.
  - Keep the token read-only (`contents: read`) and the jobs free of secrets.

## Stack and dependencies

- TypeScript (ESM), Node 22.13+, pnpm pinned by `packageManager`, Commander, Zod, Ink 8, React 19, Vitest, ink-testing-library, ESLint flat config.
- `eslint-plugin-react-hooks` applies to `src/tui/**`. Derive values during render and change state in key handlers; do not sync state in effects.
- `@anthropic-ai/claude-agent-sdk` is pinned exactly. Before a bump, recheck in the bundled code: how `listSessions` computes `customTitle` and `summary`, `ListSessionsOptions` and `archived`, the `getSessionInfo` signature, and the project folder name (`sanitizePath`, copied by `claudeProjectKey` in `src/providers/claude/restore.ts`: a change sends restores to a folder Claude Code never reads).
- `smol-toml` is pinned exactly and imported only by `src/inventory/mcp/mcp-codex.ts`. Recheck its changelog and the audit before a bump (it parses a file with secrets).
- Before upgrading Ink, recheck the kitty keyboard push/pop order pinned in `src/tui/run-keyboard.test.tsx`.

## Safety rules

### Processes

- Spawn with an argument array, never a shell or command string.
- One spawn module per external program; nothing else starts it:
  - `src/launch/`: `spawn.ts` (session CLI), `tmux-spawn.ts`, `osascript-spawn.ts`, `ps-spawn.ts` (only `-o tty= -p <pid>`).
  - `src/providers/`: `codex/spawn.ts` (`codex app-server`), `claude/spawn.ts` (account read, only via the SDK's `spawnClaudeCodeProcess`, stderr not opened), `claude/agents-spawn.ts` (only `agents --json`), `opencode/spawn.ts`.
  - `src/inventory/spawn.ts` (only `--version`).
- Everything else takes the spawn by injection. `src/process/` imports no `node:child_process`.
- `src/spawn-mocks.test.ts` requires a `vi.mock` in `test/setup.ts` for every non-test `src/` module importing `node:child_process`. It cannot see a library that spawns, `worker_threads`, a re-export, or a mock that passes the real spawn through.
- `DEFAULT_LISTERS` (`src/cli/context.ts`) is a `Record<Provider, ...>`: the compiler enforces a lister per provider.
- Start only the absolute path detection found (`src/providers/cli-detect.ts`); spawn modules refuse a non-absolute command. Detection uses absolute PATH entries only, spawns nothing, is time-bounded; a throw or timeout is "not found". `osascript` is always `/usr/bin/osascript`.
- Install method (`resolveInstallMethod`, `installMethod`): only the fixed label leaves detection, never the `realpath`. Failure is `unknown`, never "not found". Keep it out of listers and open checks.
- Provider programs run with `cwd` = home, never the directory Jarbas runs in.
- Supervise with `runBounded` or `runDetached`; never write a new deadline and kill sequence. Only the codex app-server client and the Claude account read (`childSlot`) keep their own stop, timers never unref'd. Never rely on the SDK's own stop (its SIGKILL timer is unref'd).
- Race a promise against a timer only with `within` or `raceTimeout` (`src/process/within.ts`).
- Guard every async child with `guardChild`. Handle child `error` with `on`, not `once` (a second one throws under Ink).
- No own process group for provider children (Ctrl+C must reach them during `jarbas sync`).
- Never `unref` the `runBounded` timers or the child.
- A probe runner holds at most one run; a new start aborts the earlier one and chains behind it (extra `guardChild` handlers write a warning to stderr under Ink).
- Timing budgets are pinned by tests: a lister's worst case stays below `LISTER_TIMEOUT_MS` (`src/discovery/sync.ts`); the OpenCode exists check's below `EXISTS_TIMEOUT_MS`. Keep the budget tests green when changing a constant.
- No background daemons. No server, no open port. No outbound request except the update check.
- No edits to native CLI config files. Never re-enable a permission bypass automatically.

### Storage

- Writes are atomic and under the lock (`src/storage/`).
- Never take a lock held by a live process of this boot. Remove an abandoned lock only through the `wx` breaker file, after re-reading the lock under it.
- Never open a lock that is not a regular file. Release a lock only when it still holds this process's own record.
- Only the default `~/.jarbas` is tightened to 0700, and only when the user owns it. Never chmod a custom `--catalog` or `--config` path.

### Forward compatibility (`config.json`, `catalog.json`)

- A new item must be optional and ignorable by an older version. Never make an older reader fail on what a newer one wrote: no strict objects, no closed enums on what may grow (`setup.clis`, `setup.features`, `setup.offered`, `announced`, an entry's `provider`). Unknown data survives a write.
- Config: unknown keys and names are ignored on read and kept on save (`withUnknown`, `src/config/config.ts`); a version above 3 reads the same and keeps its number. `config show` prints only known parts.
- Catalog: unknown keys (top level, entry, `native`) are ignored on read. An entry with an unknown `provider` is left out of everything (lists, counts, Home, sync, `show`/`rename`/`archive`/`remove`, purge) and kept in place. Every write goes through `mutate` (`withUnknown`, `src/catalog/catalog.ts`); a version above 2 keeps its number. `remove` drops the entry's unknown keys with it. `--json` output prints only known fields. Version 1 stays strict.
- Helpers live in `src/storage/unknown-keys.ts`. A known key with a wrong type or value is still an error (in the catalog it fails the whole file). So a newer version adds a new optional key, never a new value to a known closed set such as `syncMode` or `source`.

## Privacy rules

### Data

- Store metadata only (ID, project path, title, times, branch, file size). Never copy transcripts or conversation content. The exceptions are `jarbas backup create`, `jarbas backup restore`, and the TUI's Create and Restore pages (see "Backup (experiment)").
- Never store, log, print, or put in JSON: first or last prompts, Codex `preview`, `path`, `gitInfo.originUrl`, `gitInfo.sha`, provider stdout or stderr, provider error text, protocol lines, raw `--version` output, detected or resolved (`realpath`) program paths.
- Provider errors become fixed strings or codes. stderr is drained and discarded, never read.
- Titles go through `cleanTitle`; a title that echoes the first prompt is dropped (`echoesFirstPrompt`). Claude: store `customTitle` only, never `summary`.
- Nothing writes to stdout or stderr while Ink is mounted. Sync notices reach the TUI as data.
- Status lines, refusals, and result lines never carry a path or a session ID. The exceptions: `backup list`, `backup restore`, and the Restore page show project folders, and the Create page shows the backup file's path as the user typed it (see "Backup (experiment)").
- Validation errors are one readable line (`parseValue`, `zodMessage` in `src/cli/context.ts`) and never carry the value. An invalid `--path` gives a fixed text.
- `--version` results stay in memory for the run. The update check's cache is the one stored result.

### Claude Code

- Only two files import the SDK at run time, both by injection: `src/providers/claude/lister.ts` (`listSessions`, `getSessionInfo`) and `src/providers/claude/account.ts` (`query`). Others import types only.
- `exists` tries `getSessionInfo(id, { dir })`, then `getSessionInfo(id)`; only a miss in both is "not found". Keep only the boolean.
- Account read (into the account store, see "Account data"): `query()` in streaming-input form with an input that never yields. Never send a prompt or user message, never call a model. Keep the input open until the answers are in.
  - Calls only `accountInfo()` and `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`, the second only for Anthropic's own API (not Bedrock, Vertex, or another `apiProvider`).
  - Always pass `skipBehaviors: true` to the usage method (without it Claude Code scans every local transcript). A test pins it.
  - `pathToClaudeCodeExecutable` is the detected path; `spawnClaudeCodeProcess` refuses any other command and a second start. Never let the SDK start its bundled binary.
  - Isolation options, each pinned by a test: `settingSources: []`, `strictMcpConfig: true` with no `mcpServers`, `persistSession: false`, `tools: []`, `permissionMode: "dontAsk"`, `cwd` = home. Never pass `hooks`, `plugins`, `agents`, `allowedTools`, `canUseTool`, `env`, `stderr`, `debug`, or `debugFile`.
  - Whitelist into a fresh object: from `accountInfo()` `email`, `organization`, `subscriptionType`, `apiKeySource` (matched against known sources, never shown), `apiProvider`; from usage `subscription_type`, `rate_limits_available`, and `utilization`, `resets_at` of `five_hour`, `seven_day`, `seven_day_opus`, `seven_day_sonnet`. Never read `tokenSource`, `session`, `behaviors`, `seven_day_oauth_apps`, `model_scoped`, or `extra_usage`.
  - Refuses with the fixed error before `query()` when `DEBUG_CLAUDE_AGENT_SDK` is set: with it the SDK writes to stderr under Ink and logs the detected path.
  - Bounded by `CLAUDE_ACCOUNT_DEADLINE_MS` plus its stop (`CLAUDE_WORST_CASE_MS`) inside `ACCOUNT_READ_TIMEOUT_MS`; aborted and stopped as "Account data" says.

### Account data (Claude Code and Codex overviews)

- Email, organization, and workspace name appear on the agent's overview page only, never on Home, Sessions, or any other page (`app-limits.test.tsx` checks every frame of a walk through the pages). They pass `visibleText` (no `UNSAFE` character, length cap) or are left out.
- Home's usage limits are the `5h` and `Week` columns of the CLI table (`homeLimit` in `src/tui/lib/limits.ts`; `tableShape`, `rowSegments` in `src/tui/screens/home/cli-table.ts`): only the 5-hour and weekly windows (no model), reset times, and whether a refresh failed (a red `!`, no time or text). `App` builds them for each CLI `allows(setup, "limits", provider)`, and `HomeScreen` never receives an `Account`. They take no line of their own. As the width shrinks the resets go first, then the limit columns, before Version is cut below its usable width.
- The Sessions usage warning (`limitWarning`, `src/tui/lib/limits.ts`) comes from the same `homeLimit` values (`SessionList` never receives an `Account` either) and shows only windows at 80% or more with their reset times, never a failed refresh. It shares the status row with a status or busy text (`StatusRow`, `shareStatusRow` in `src/tui/lib/limits.ts`): the text at the left, the warning right-aligned, at least `STATUS_GAP` cells apart; the text is cut first, down to `STATUS_MIN` cells, then the warning drops its reset times, then a status text is dropped (a busy text never is: the warning goes instead). It is hidden while searching, shows at the left when there is no text, and starts no read.
- Memory only: one app-level store, `useAccounts` (`src/tui/hooks/use-accounts.ts`), a hook at the top of `App` passed down by props (no React context), keeps every account (email and organisation included) until Jarbas quits. Never written to disk, logged, or printed by a command.
- Every account read goes through the store's one runner (`ACCOUNT_PROVIDERS`, `src/providers/account.ts`; the `accounts` prop, `createAccounts` in `src/cli/tui.ts`): never two account children at once. A request while a read runs is ignored (the read in flight serves when it covers that CLI). Each CLI's result replaces its value as it comes in; until then a CLI keeps its last value. A failed read over a value that was read keeps that value and its `readAt` and records only the time in `failedAt` (Home adds a red `!`, the overview a fixed red note); the next result that is not a failure clears it. A failed read with nothing read before is stored as `failed`.
- Read moments, TUI only, never before the first save, never on a timer: the read of every CLI that `allows(setup, "limits", provider)` (Show usage limits) after the start-up sync ends (or after the first draw when there is none), never beside a sync; after the sync of `r` on Home and in Sessions; after the refresh that follows a Setup save (`saveAndShow` in `src/tui/hooks/use-setup-save.ts`, not a turn-on); after a handoff returns (a session opened here). An overview that opens with no `read` result for its CLI reads that CLI alone under `allows(setup, "account", provider)` (`overviewHasAccount`); a stored result (read or failed) is shown and starts nothing; a read of every CLI still due to report it serves. `r` on the overview reads that CLI alone again.
- Stops: aborted when a sync or an open starts (next to `probe.abortVersions`); an overview's own read is aborted when that overview is left (`abortOne`), a read of every CLI is not; stopped and awaited (`stop`, `ACCOUNTS_STOP_WAIT_MS`) before a handoff and `exit({ launch })`, and on quit (the first quit waits for it, a second does not).
- Any failure is one fixed red line on the page's status line (or the red `!` after the CLI's limit cells on Home), never provider error text.
- Both readers return the provider-neutral `Account`.
- `readAccounts` (`src/inventory/account/accounts-read.ts`) reads several CLIs through the single `readAccount`, one at a time, never two children at once. `readAccountsWithin` enforces the bound (`ACCOUNTS_READ_TIMEOUT_MS`; one CLI `ACCOUNT_READ_TIMEOUT_MS`) by aborting, and reports a CLI it did not reach as `failed`.

### Running sessions (`claude agents --json`)

- Gate `allows(setup, "running", "claude-code")` from a fresh config read, then `findCli`, then the start (`createRunningRead`, `src/providers/running.ts`).
- Exact command: detected absolute `claude` path, `["agents", "--json"]`, stdin ignored, `cwd` home, `runBounded` (`AGENTS_DEADLINE_MS`, `AGENTS_MAX_BYTES`).
- Keep only (`parseRunning`): `sessionId` (through `isNativeId("claude-code", ...)`), `pid` (positive safe integer), `status` (`idle`, `busy`, `waiting`). Skip an element that does not fit. Never keep, store, log, or show `cwd`, `name`, or any other field. Build each `RunningSession` from scratch.
- Memory only: never in the catalog, a file, or JSON output. The `pid` is used only by the jump and never shown.
- Any failure (old CLI, non-zero exit, timeout, bad JSON, too much output) is an empty list: no text, no stderr, no path.
- TUI only: after the first draw (saved setup), when Sessions opens from Home, on `r`, for Enter on a running session, and for the menu's jump row. No timer, no polling. One-shot commands never run it.
- Never two reads at once (`useRunning().isReading()`, a getter). Only the fresh read of Enter and of the jump row is busy. `abort` and `stop` end `reading` too. Aborted on quit, unmount, and Escape during the decision; stopped before a handoff and `exit({ launch })`.

### Codex

- Keep `-c features.plugins=false` in the app-server arguments (`ARGS`, `src/providers/codex/app-server.ts`). Without it Codex clones a plugin repo, opens network connections, and leaves temp dirs in `~/.codex`.
- Keep `useStateDbOnly: true` in `thread/list` (else pagination ends early and entries are marked missing).
- Keep `modelProviders: []` and `sortKey: "recency_at"`. Send the cursor back unchanged with the same filters and sort key. Recheck the `thread/list` schema before upgrading Codex.
- Always close the client, also on failure (`withAppServer`). Close stdin only after the last response.
- Account read (`src/providers/codex/account.ts`): only `account/read` with `{}` and, for a ChatGPT login only, `account/rateLimits/read` with no params. Never send `refreshToken`; never call `getAuthStatus`, `config/read`, or any other method.
  - Whitelist into a fresh object: `type`, `email`, `planType`, `workspaceName`, and per window `usedPercent`, `windowDurationMins`, `resetsAt`. Never read or keep user or account IDs, credits, `rateLimitsByLimitId`, `workspaceRouting`, or anything else.
  - The client tells apart only code -32600 with `data.reason` `usageUnavailable` (`E_UNAVAILABLE`); it never reads an error message.
  - Bounded by `ACCOUNT_READ_TIMEOUT_MS`; aborted and stopped as "Account data" says.

### OpenCode

- Never call `credential.list` or any other credential method of OpenCode, and never stop a running `opencode serve`.
- Experimental, tested with fakes only; do not call it verified. Never run the real `opencode` in a check, test, or script without the owner's approval (it can migrate the owner's data).
- Every `api` call and the resume (`--session <id>`) carries `--standalone`; only `--version` goes without (else OpenCode starts a background service).
- Version gate first: `opencode --version` must be major 2 or more before any `api` call or `--session`.
- Version 1 is `ProviderUnsupportedError`: a notice and status `unsupported`, never a failure or non-zero exit; its entries are left alone; open refuses with the fixed unsupported text.
- Never parse stdout after a non-zero exit. In the exists check read only the error body's `_tag`.
- Never put a session ID in an error, log, or output. Keep the `OpencodeError` name and codes.
- Never read or keep `metadata`, `permissions`, `revert`, `model`, `agent`, `tokens`, `cost`, `fork`, `outcome`, or `subpath`.
- IDs must be `ses_` plus letters and digits (`isNativeId`, `isOpencodeId`); an invalid ID never starts a process.
- A page over the item limit is `E_PROTOCOL`, never cut.
- Validate the cursor (`^[A-Za-z0-9_-]{1,4096}$`) before sending it back. Send `limit` with every cursor. Keep `order=asc`.
- No length heuristic on titles; drop only the placeholder title.
- The exists check runs for every OpenCode entry before an open (OpenCode creates a new session for an unknown ID).

### Inventory readers (MCP servers, Skills)

- Read config files and skill folders only while their area or an agent's overview is open, never on Home (`enterAgent`, `overviewReads`). The read checks the config again.
- Every read is time-bounded and ends at once on abort. Drop late results.
- Never log, print, or store anything from these files or folders.

MCP servers:

- `src/inventory/mcp/config-file.ts` is the only module that opens a native CLI config file: read-only, `O_NONBLOCK`, regular file only (links followed), size-capped, UTF-8 only.
- Only two files: Claude `<CLAUDE_CONFIG_DIR or ~>/.claude.json`, Codex `<CODEX_HOME or ~/.codex>/config.toml`. A location variable counts only when absolute (`absoluteDirectory`). No other variable is read.
- Claude: only top-level `mcpServers`, never `projects`, `oauthAccount`, or ID keys. Codex: only the `mcp_servers` table. The parsed document stays local to the parser.
- Only name, type, and the Codex `enabled = false` flag leave the parsers. `serversOf` builds each `McpServer` from scratch; never spread, copy, or return an entry.
- `type` is always a fixed constant, never file text; with no `type` key, judge only by whether `command` or `url` exists. Never read `args`, `env`, `headers`, `http_headers`, `oauth`, or any other field.
- Drop parse error messages (they quote the file). Failures are fixed states with no error text or path.
- No new field on `McpServer`, and no merging by URL, without the owner's approval. Do not thin the marker-string tests.

Skills:

- `src/inventory/skills/skills-files.ts` is the only module that touches the file system for skills. `SkillFiles` has `list` and `kind` only. Never add a read: no `SKILL.md`, frontmatter, or file in a skill folder is opened.
- Only folder name, CLI, and source label (`own`, `synced`, `built-in`) leave the reader. Name by folder name, never a relative path.
- Only these folders: Claude `<claude dir>/skills` and `skills/synced/<any>/`; Codex `~/.agents/skills`, `<codex dir>/skills`, `<codex dir>/skills/.system`. Same absolute-only rule for `CLAUDE_CONFIG_DIR` and `CODEX_HOME`. Never plugin, marketplace, project, `/etc/codex`, settings, or `manifest.json`.
- Links: Claude own skills follow folder links (a linked `SKILL.md` counts). `synced` and Codex `.system` follow no link (a linked `synced` lists nothing, a linked `.system` is absent). Codex own roots follow folder links (known limitation); keep the walk caps.
- Skip hidden names. Skip a Claude folder with `.claude-plugin/plugin.json`.
- Check the reader's own signal before every list and type check.

## Backup (experiment)

- `jarbas backup create <file>` and the TUI's Create page copy transcripts into the one encrypted file the user names; `jarbas backup restore` and the TUI's Restore page copy them back. They are the only code that does. They run only when the user types and confirms them: no setup option, no timer, nothing automatic; in the TUI only from Settings, never before the first Setup save. They spawn nothing and open no network connection. `create` and the Create page only read the native CLI folders; a restore writes into them, new files only.
- What is copied comes from the sources: each provider declares one in `src/providers/<id>/backup.ts` (label, root under the injected home, top-level entries by exact name, prefix, or "all except"); `BACKUP_SOURCES` (`src/providers/backup.ts`) is a `Record<Provider, ...>`; Jarbas's own `catalog.json` and `config.json` are the fourth source (`src/backup/jarbas-source.ts`). `src/backup/` knows no provider name.
- Never copied: `~/.claude/.credentials.json`, `~/.claude.json`, `~/.codex/auth.json`, OpenCode `auth.json`, settings, plugins, packages, caches, logs, telemetry. A new entry is added only by name to a provider's rules, never by widening a rule to "everything" for Claude Code or Codex.
- Links are never followed or stored (counted as skipped); files are opened with `O_NOFOLLOW` and checked with `fstat`. Only regular files and folders. A missing root or entry is skipped silently.
- Format (`src/backup/frame.ts`, `records.ts`, `archive.ts`): plain header (magic, version, scrypt parameters, salt, nonce prefix, chunk size, HMAC of the header under a key from the password), then a gzip stream of records (manifest, folders with their modes, files with size and SHA-256 after the bytes, totals) cut into chunks, each sealed with AES-256-GCM with its index, its last flag, and the header as additional data. A chunk's bytes are used only after its tag checks. `readArchive` yields records as a stream and never throws (a `failed` event); a restore reuses it. A new format needs a new version number; a reader refuses versions it does not know.
- Memory stays bounded: everything streams; never read a whole file or archive into memory.
- Output and refusals print counts, sizes, the backup file's base name, and system error codes only (`BACKUP_TEXTS` and the line builders in `src/backup/texts.ts`, such as `createText`, `createdLines`, `createdSentences`, shared by the CLI and the Create and Restore pages): never a session id, a folder or file name from a store, a title, file contents, or the password. The one exception (owner, 2026-12-19): `backup list`, `backup restore`, and the Restore page show project folders (the working folders, never a store's folder name), and the page the folders found or typed for them, through `terminalSafe` in the CLI and `printable` in the TUI. The Create page shows the backup file's path as the user typed it (owner, 2026-12-24), through `printable`. The password is never an argument, never stored, printed, or logged.
- `create` (the command and the Create page) writes `<file>.partial` (mode 0600) and links it into place at the end; it refuses an existing file, an output inside a source root, and an empty backup, and removes the partial file on failure or Ctrl+C.
- Restore (`scan.ts`, `restore.ts`, `restore-files.ts`, `folder-field.ts`) is partial: the user picks projects by folder. Claude Code only: a provider declares restore rules in `src/providers/<id>/restore.ts` (`RestoreRules`: projects folder, folder-to-name rule, session file rule, per-session stores, folder field); `RESTORE_RULES` (`src/providers/restore.ts`) is a `Record<Provider, RestoreRules | null>`. Codex, OpenCode, and Jarbas's own files are not restored yet: instead of a line per store, `backup create`, `backup list`, the Create page, and the Restore page show one disclaimer naming the stores that have files in the backup and no restore rules (`disclaimerLines`, `src/backup/texts.ts`, one line in the CLI; on the Create page its two sentences under the result, `createdSentences`; on the Restore page a short form on the status line, `scanStatus`, the restorable stores first so they stay whole at 80 columns), and the restorable ones come from the scan's `restorable` labels or from `providerRestoreSources` (`restorableLabels` in `src/cli/backup.ts` for a new backup), never from a name in `src/backup/`.
  - Two passes with the same password: `scanBackup` lists the projects (folder read from the first transcript `cwd` whose name rule gives the project folder's name; a project without one is only counted), `restoreBackup` writes the selection. Per-session stores come before `projects` in the archive, so the scan keeps each project's session ids (never shown, `sessionIdsOf`).
  - Claude Code: `projects/<name>/` to the name of the target folder (`claudeProjectKey`, as the Agent SDK: cut at 200 characters plus a hash), and `file-history/<id>/`, `session-env/<id>/` of its sessions. Never `history.jsonl`, `__store.db*`, `sessions`, `shell-snapshots`, `paste-cache`.
  - A new folder: in every `.jsonl` below the project folder, the bytes `"cwd":"<old>"` and `"cwd":"<old>/` become the new folder; every other byte stays. Streaming and byte-level; never parse and re-serialise a line.
  - Never overwrite or change an existing file or folder: an existing destination is kept and counted, a link on the way (store root included) is never followed. Each file goes to a private temporary name beside it and is hard-linked into place only after its `file-end` (checksum) event, then the temporary name is removed; no rename fallback. Mode (no set-id bits) and mtime come from the archive; missing folders get their archived mode (owner always `rwx`), else 0700. On a read failure, write error, or Ctrl+C the temporary file is removed and placed files stay.
  - The CLI refuses a target folder that does not exist (`--as` picks another); the core only reports it (`isFolder`).
- Restore page (TUI, owner 2026-12-19; `src/tui/screens/areas/restore/`): the same scan and restore, by project folder only. Reached only from Settings (owner 2026-12-23: a rare action, not on Home): the `Backup` part under the options holds two rows, `Create a backup` then `Restore from a backup` (`CREATE_ROW`, `RESTORE_ROW`, `settingsRows` in `setup-items.ts`; no checkbox, a dim `›`), where Enter opens the page (`openCreate`, `openRestore` in `useNavigation`, refused while busy or before the first save) and Space does nothing. The first-start Setup screen has no Backup part. Settings stays mounted, hidden, while either page shows, so its unsaved choices and its selection are kept for the way back; Escape from Settings still drops them. Steps: file path (absolute, relative to the folder Jarbas runs in, or `~/`), password (masked, one `*` per character), the list, the result. Escape goes to Settings (on the Restore row) from the file step and from the project list (owner 2026-12-24), from the password back to the file, and from the result back to the list.
  - The list: Space or Enter checks, `e` opens the folder dialog; the `[ Restore N projects ]` button under the panel (not a row; there only while a project is checked) takes the focus with Down from the last project and asks with `ConfirmDialog` on Enter or Space. The status line's resting text is `scanStatus`; a notice replaces it until the next key.
  - The folder dialog (`folder-dialog.tsx`, `folderDialogLayout`, drawn in place of the list as `ConfirmDialog` is): the project's original folder, the folders found for it (ranked), "Keep the original folder" when it exists, and "Type another folder", which becomes the typed line (Tab completes a folder name). It opens on the typed line when there is nothing else.
  - The operations come by injection (`TuiProps.backup`: `scan`, `restore`, `folderExists`, `findFolders`, `listFolders`, `cwd`; wired in `src/cli/tui.ts`). The password and the scan live only in the page's state: never in a store, config, log, error, or test name, and leaving the page forgets both.
  - Pass `restore` the scan object exactly as `scan` returned it (the session ids hang off its project objects); keep picks beside it by index, never copy a project.
  - Each project's folder is checked once, inside the scan's busy pass. A row whose folder is missing is marked and is checked only once another existing folder (absolute or `~/`, `isFolder`) is accepted. A row with another folder that does not fit (`rowText`) cuts the old folder from its start down to `…/<last segment>`, then the new one from its start, so `as` stays; below two cells for the new folder it is cut as any row.
  - Folder search (`src/backup/find-folders.ts`, owner 2026-12-23): a new read of the disk, so it runs only after the user answers Yes to the question the list asks when a folder is missing (again with `f` while one is missing and no search has ended), each time, never remembered, only from the Restore page. Folder names only, through the one listing module `src/backup/folder-names.ts` (names and entry types, never a file): breadth first below home, `FIND_LIMITS` (4 levels, 20 000 folders listed, 20 matches per name), links never followed, hidden names and `FIND_SKIPPED` (macOS asks before an app reads several of them) never listed or matched, nothing below a folder holding `.git`, an unlistable folder passed over, the signal checked before every listing, an abort finds nothing. Nothing is stored, logged, or sent.
  - What the search found (`restore-found.ts`): ranked by trailing segments in common, then fewer levels, then code unit order; one plainly best folder becomes the row's folder, marked `(found)` and unchecked; a tie says how many were found. A parent change a match or a folder the user gave shows is tried on the other missing projects (checked with `folderExists`). Only a row whose own folder is missing and that has no folder gets anything, so a folder the user chose is never replaced.
  - Tab in the typed folder lists the one folder its text names up to the last `/` (`listFolders`), only when pressed.
  - The passes run busy through `useBackupWork` (`scanning`, `searching`, `restoring`): Escape aborts the pass and the shell stays busy until it has ended (the result shows what was placed); quit aborts it and waits (bounded by `QUIT_WAIT_MS`) so no temporary file is left.
  - It never starts a sync: the result says `r` on Home syncs.
- Create page (TUI, owner 2026-12-24; `src/tui/screens/areas/create/`): the same checks and write as `backup create` (`checkBackup`, `createBackup`, the same sources, home, clock, platform, `backupScrypt`, and `backupChunkSize`), by injection (`TuiProps.backupCreate`, a sibling of `backup`; `createBackupCreate` in `src/cli/tui.ts`). It shares the Restore page's look (`step-page.tsx`), field, hints (`backupHintItems`), busy handling, and typed paths (`typedPath`, `src/tui/lib/typed-path.ts`).
  - Steps: the file (it starts with `~/jarbas-backup-<YYYY-MM-DD>.jbk`, the day from the injected `now` in the app's time zone; Enter runs `checkBackup`, and a refusal is the CLI's text and stays), the password (masked, `longEnoughPassword`), the password again (a mismatch goes back to an empty first one), `ConfirmDialog` (close the CLIs first; a lost password cannot be recovered), the write (busy `writing`; Escape aborts it: nothing is written and the partial file is removed; quit aborts it and waits), then the result (`sourceLine` per store, `BACKUP_TEXTS.written`, `createdSentences`) or the failure (`createText`).
  - Escape goes to Settings (on the Create row) from the file step and from the result; one step back from each password and from the confirm (No too: to an empty second password); to the file, path kept, after a failure.
  - The passwords live only in the page's state: leaving it forgets them. It shows the file as typed and its base name, never a store's folder or file name.
- Tests use a fake home, cheap scrypt parameters (`backupScrypt`), small chunks (`backupChunkSize`), and an injected password prompt (`askPassword`). TUI tests use the fakes of `test/restore-fixtures.tsx` and `test/create-fixtures.tsx`.

## Consent (Setup)

- One helper: `allows(setup, action, provider)` in `src/config/setup.ts` (or `allowedProviders`). Any code asking "may Jarbas start or read this?" calls it and nothing else (the exceptions are `jarbas backup`, which the user types, and the TUI's Create and Restore pages, where the user types the file and password and confirms, and on the Restore page answers Yes before its folder search; see "Backup (experiment)"). The two pages need no Setup option, but they are reached only from Settings' Backup part, which the first-start Setup screen does not have, so never before the first save. An action runs only when the setup was saved, its CLI is checked, and its feature is checked; the version check and the overview account read (`account`) need the CLI only. Show usage limits (`limits`) is a feature: the CLI and it.
- Re-read the config each time a check, sync, or area read starts. An unreadable config or an unsaved setup allows nothing.
- Nothing runs before the first save: no sync, no version check, no config file read, no skill listing, no update check. Only PATH detection (no spawn) runs before it, and `jarbas backup` when the user types it.
- Defaults on first start: found `stable` CLIs, Read sessions, Show running sessions, Show usage limits, Sync on start, Check for updates. Experimental CLIs, Read MCP servers, and Read skills start unchecked. The config version stays 3; version 1 or 2 reads as "not set up". Reading never writes.
- Sync on start is `discovery.syncMode` (`auto`/`manual`), not a feature: `allows`, `FEATURES`, the setup block, and the config version do not know it.
- Check for updates is the optional top-level `checkUpdates`, not a feature. Its rule is `updateCheckAllowed` (`src/update/check.ts`: saved setup, `effectiveCheckUpdates`, no `CI` or `NO_UPDATE_NOTIFIER`). An absent `checkUpdates` never forces the Setup screen.
- The Setup save writes setup, mode, and `checkUpdates` in one `updateConfig` call (`saveSetup(choice, syncOnStart, checkUpdates)`). A turn-on from a page calls `saveSetup(choice)` and never touches the mode.
- `jarbas config update-check on|off` and `sync-mode` write only their field; they do not save the setup or touch `offered`.
- Opening a session, its exists check, and the handoff are never gated by the setup.
- Unchecking a CLI or feature stops future runs and deletes nothing.
- `jarbas config cli <name> off --purge` also deletes entries discovery added for that CLI (`source: "discovered"`); hand-added entries and native sessions are kept. If the purge fails after the uncheck, say the CLI was switched off and the entries kept.
- `jarbas config cli|feature`: the first one saves a setup with only what it names, not the screen defaults. A repeat writes nothing.
- `jarbas sync` asks nothing and has no `--yes`.
- `r` in the TUI syncs even in manual mode, only for CLIs allowed Read sessions. The start-up sync and the refresh after a save obey Sync on start.
- Setup texts must stay true to the code. Do not claim no conversation text is kept (a title can reflect it). Keep each CLI's stated facts: Home runs its `--version`; Codex may update `~/.codex`; OpenCode may upgrade its database and its titles cannot be checked against a first prompt.

### Options added by an update

- The setup's optional `offered` list holds the ids of every option (`OPTIONS`) answered at save. No list means 0.0.1: offered `sync`, `mcp`, `skills`, `syncOnStart`.
- One resolver: `isChecked` (stored answer, else off when offered, else `DEFAULT_WHEN_NOT_OFFERED`). `allows`, `updateCheckAllowed`, `effectiveConfig`, and `choiceSetup` go through it.
- Every new option needs: its `DEFAULT_WHEN_NOT_OFFERED` entry (the compiler enforces it), recording in `offered` on save, and that default stated in `CHANGELOG.md` and `docs/privacy.md`.
- Writes: a Setup save or turn-on records every option and writes `checkUpdates` explicitly. The first `config cli|feature` records every option; a later `config feature` adds the one it names; `config cli` leaves the list as is. Reading and discovery changes never write the list.
- Home names them once: `newOptions` (`src/config/setup.ts`) lists the options a saved setup gets only by their default (never offered, no stored answer, default on) and not yet in the top-level `announced` list. The line stays for that run until a Settings save; none on a first run.
- Only the TUI writes `announced`, through `updateConfig` after the first draw (a failed write shows nothing; the line comes back next start). It never changes what an option counts as: never record a new option as offered for this.

## Update check

- The only network request Jarbas makes: one GET of `REGISTRY_URL` (`https://registry.npmjs.org/jarbas/latest`). `src/update/registry-fetch.ts` is the only module that calls `fetch`; everything else takes `FetchLatest` by injection (`CliDeps.fetchLatest`).
- Keep the request bare: no headers, `redirect: "error"`, the caller's signal plus a 3 s timeout, a byte cap on the body, never a rejection, never error text.
- Gate first: nothing is read or asked unless `updateCheckAllowed` holds on a config read at each check. Not started on first start.
- Only `version` is used, and only a plain `major.minor.patch` of safe integers (`parseLatest`). Nothing else is shown, stored, or logged. Compare with `isNewer` against `JARBAS_VERSION` when showing, not when storing.
- Cache: `update.json` next to the config file (follows `--config`), written with `mutatePrivateFile`, holding only `checkedAt` and an optional `version`. A failed try stores the time and keeps the earlier version. Corrupt or unreadable is absent. At most one request per `CHECK_INTERVAL_MS` (an hour); a future `checkedAt` is stale.
- The update command comes from `updateCommand` over `runningFile`; only the fixed label leaves it, never the path.
- TUI only, after the first draw and each time `goTo` (`src/tui/hooks/use-navigation.ts`) shows Home from another screen (never the Setup screen, never on a timer): never busy, never holding keys. A new start aborts the one in flight. Aborted on quit, before a handoff, and on unmount; a late answer draws nothing, and an answer of nothing never removes a notice already shown. One-shot commands never run it.

## Sync and discovery

- A listing that stops early (page cap, repeated cursor, late timeout) returns `complete: false`. Sync then adds and refreshes, never marks that provider's entries missing, and warns.
- Archived sessions (Claude `archived: true`, Codex archived threads, OpenCode `time.archived`) and OpenCode child sessions (`parentID` set) are not imported; their IDs go to `skippedIds`.
- Sync, discovery, and the catalog are global. The TUI scope only filters what is shown.

## Launch

- `createPreparer` checks every target before anything starts: entry not missing, CLI found, project directory exists, ID valid (`isNativeId`), then the provider's `exists`. Refuse with a fixed text.
- `exists`: only a definite `false` or `ProviderUnsupportedError` refuses; a throw, timeout, or no `exists` lets the open go on. Never store or print the result.
- In-terminal open: `spawnSync(cmd, args, { cwd, stdio: "inherit" })` inside `suspendTerminal`. Never an async spawn. No extra flags.
- No environment changes for the native CLI, except `open-native` replaces `PATH` with the validated `pathEnv`.
- Resume args: Claude `--resume <id>`, Codex `resume <id>`, OpenCode `--session <id> --standalone`.
- No-op SIGINT and SIGQUIT handlers while the child runs, removed after (also when the spawn throws). Then one fixed-format exit line. Capture nothing from the child.
- Abort the version runner before every sync and open; `stop` the runners before `suspendTerminal` and `exit({ launch })`.
- Before a terminal action starts (tmux, iTerm2), check `quitting`; the busy guard (`useBusy().isBusy()`) blocks a same-tick second confirmation.

### Open targets

- A terminal (tmux, iTerm2) is one `Terminal` entry built by its factory in its own file (`src/launch/tmux-terminal.ts`, `iterm-terminal.ts`): the factory does its detection and builds its actions over the injected spawns. Add its id to `TerminalId` and `TERMINAL_ORDER` and its factory to `TERMINAL_FACTORIES` (`src/launch/terminal.ts`, a `Record`: the compiler enforces it).
- The menu rows (`open-targets.ts`), Shift+Enter (each terminal's `newTab`, in list order), and the open step (`action.open` in `launch`, `src/tui/hooks/use-open-flow.ts`) come from the list. No per-terminal code in `App` or `useOpenFlow`. "Here" and "Here, quit Jarbas after" stay built in.
- The jump is not on the list yet: `createJump` reads the tmux and iTerm2 availability from it (`jumpReach`, `src/cli/tui.ts`).
- An unavailable item shows a fixed reason and is never confirmed.

### Jump to a running session

- Flow (`openChecked`, `decide` in `src/tui/hooks/use-running-decision.ts`; the shared `readThenJump` and `whileReading`): only when marks are shown and the entry has one; fresh read (`useRunning().fresh()`, busy in the same tick); then `RunningJump` (`src/launch/jump.ts`) re-checks the `running` gate and runs `locateRunning` only if tmux or iTerm2 is reachable. A failed or empty read opens as usual.
- Order: tmux pane (inside tmux), then iTerm2, then `unreachable` (asks with `ConfirmDialog`, No selected first). The `o` menu opens a copy without asking or reading, except its first row "Jump to it", shown only when the entry has a mark as `o` is pressed: the same fresh read and jump (`jumpFromMenu`), but it never asks and opens nothing (`unreachable` is a status).
- Never target Jarbas's own pane (`TMUX_PANE`) or own iTerm2 session (`itermSessionId`; the script prints `self`).
- `locateRunning` (`src/launch/locate.ts`) stays provider-neutral, free of UI imports, and changes nothing. Exact arguments, through `runBounded`, exit 0 only: `ps` `["-o", "tty=", "-p", String(pid)]`; tmux `["list-panes", "-a", "-F", "#{pane_tty} #{pane_id}"]`; switch `[tmuxPath, "switch-client", "-t", pane]` via `spawnTmux`.
- iTerm2 select (`selectItermSession`): constant `ITERM_SELECT_SCRIPT`, `spawnOsascriptSelect` only. `/dev/<tty>` and the own session ID travel only as arguments (`itermSelectArgs` rechecks both); never build script source from them. Stdout must be exactly `found`, `missing`, or `self` (`parseItermSelect`); anything else is `failed`. It never starts iTerm2.
- Strict validation: a terminal name must match `^[A-Za-z0-9]+(?:/[A-Za-z0-9]+)*$` (max 32 characters; `??`, `?`, empty is no terminal; `isTtyName`, `src/launch/tty.ts`); a pane line must be exactly `/dev/<tty> %<digits>`, one match only; a pane ID must pass `^%\d+$`. Nothing else read from `ps` or tmux is used as an argument.
- The pid, terminal name, pane ID, and iTerm2 session ID live only for that action: never stored, logged, or shown. Never show stderr, a path, AppleScript error text, or tmux or osascript output. Aborted on quit and on Escape.

### tmux targets

- The directory check is load-bearing: tmux silently starts in home when `-c` points nowhere.
- Apply `escArg` to the program and every argument, `escDir` to `-c`. Do not change them without tests with awkward values.
- `tmuxArgv` refuses a command with no argument after the program (tmux would use a shell).
- No `-t` on `new-window`.
- Statuses are fixed texts; never show what tmux printed.
- Live checks only on an isolated server (`tmux -L <name> -f /dev/null`), never the user's server or config. Kill it afterwards and confirm no process is left.

### iTerm2 targets

- Known open bug: Ctrl+Enter and Shift+Enter are unreliable in iTerm2.
- No check may send an Apple Event without the user's approval. `osacompile` is fine. Never run `osascript` against an application in a check.
- The open script is the constant `ITERM_SCRIPT`; data reaches it only through `on run argv`. Never build script source from data.
- Map open results to texts by outcome only, never by reading AppleScript output (the select script's one fixed word is the only exception).
- Not available over ssh (`SSH_CONNECTION` or `SSH_TTY` set).
- Command text alphabet: only `[A-Za-z0-9/._-]` and single spaces (`COMMAND_TEXT`). Never widen it or add quoting; everything else travels in the hex payload.
- Dev mode uses the tsx loader through `node_modules/tsx`, never tsx's `cli.mjs`.
- Payload: lowercase hex JSON with a size cap; fails closed on an invalid `pathEnv` or above the cap.
- `jarbas open-native <payload>` is hidden and treats the payload as untrusted:
  - It detects the CLI again on the `PATH` the child gets and refuses unless the result equals the payload's `cliPath`.
  - exactly one argument; any option (`-h`, `-V`, root options), `--`, or extra argument prints one fixed line and exits 1;
  - never echo the payload or arguments;
  - strict schema, ID through `isNativeId`, `cwd` an existing absolute directory, `cliPath` an existing absolute executable named exactly one of `CLI_NAMES`;
  - launch through `resumeCommand`, `runGuarded`, and the injected spawn.

## UI rules

- Same-tick rule: key handlers read getters from `useLatest` (`src/tui/hooks/use-latest.ts`), never render state. A screen's `blocked` reads `getScreen()` (and `isBusy()` where relevant); a hidden screen is not subscribed to keys. A double Enter must never open a session or save twice. Applies to `useDetails().key`, the list selection, scroll, and toggles, and dialog selections.
- Add one regression test per new screen switch (`app-home-switch.test.tsx`, `app-setup-switch.test.tsx`, `app-restore-switch.test.tsx`, `app-create-switch.test.tsx`).
- Keys that leave: `q` quits only on Home and the first-start Setup. Elsewhere `q` does nothing and Escape goes Home (from the Restore page's file step and project list, and the Create page's file step and result, back to Settings); Ctrl+C quits anywhere; in the "Open in" menu `q` closes it; while typing (search, the Create and Restore fields) `q` is a letter.
- A page whose feature is off (`mcp`, `skills`, `sync`) shows a turn-on dialog (`promptKind` in `src/tui/lib/turn-on.ts`, `TurnOnPrompt`). Yes saves through `saveSetup` and re-runs only that area's read; Not now and Escape go Home and save nothing. Sessions shows it only when no non-missing entry exists.
- Reuse existing components before adding one: `Panel` is the one titled frame (`src/tui/components/panel.tsx`); `Card`, `Options`, `ConfirmDialog`, `confirmLayout` for any page that asks a question. Do not draw a second kind of titled frame.
- `ACCENT_COLOR` (`src/tui/components/accent.ts`) is the one definition of the Jarbas green; amber colours live in the same file. Never add a second hex.
- Layout functions (`areaLayout`, `homeLayout`, `agentLayout`, `setupLayout` in their screen folders, `confirmLayout` in `components/`) stay pure and tested; their tests pin row order and drop priorities.
- Every line is cut to the width, never wrapped. No frame below `MIN_FRAMED_WIDTH`.
- Colour is never the only signal: every colour has a word or mark next to it. Write texts that read right without colour.
- `agentColor` and `providerStatus` are `Record<Provider, ...>` (the compiler enforces a new provider). UI names come from `src/tui/lib/row.ts` only (`agentLabel`, `CLI_DISPLAY_NAMES`, `cliName`).
- Texts are data. Short texts are at most 78 visible characters, details lines at most 76; add every new fixed text to `src/status-texts.test.ts`. No path in a text except the fixed names that test allows. Backticks must be paired. A card line is at most 66 characters at 80 columns.
- Show running sessions and Show usage limits have no page and no turn-on dialog (`PAGE_FEATURES`).
- Every busy state (`useBusy`, `src/tui/hooks/use-busy.ts`) shows the spinner and hints only the keys that work: `esc cancel` where Escape cancels (`cancellable` in `BUSY`), else `ctrl+c quit`.
- Escape cancels only the running-session decision (`cancelDecision`) and the passes of the backup pages (the scan, the folder search, the restore, the write of a backup; `useBackupWork`, which keeps the shell busy until the pass has ended); never a sync, save, or open (they write or hand over the terminal).

## Code shape

Rules from the review of 2026-12-14. Follow them in new code; fix old code when you touch it.

### Providers and terminals

- A provider's code lives in its own folder under `src/providers/<id>/`.
- Never compare against a provider name (`=== "claude-code"`) outside that provider's folder. Ask for a capability instead.
- Never write a list of providers by hand. Use a `Record<Provider, ...>` so the compiler finds a missing one, or derive it from the list of providers.
- A terminal is one entry in `src/launch/terminal.ts`. The UI never names a terminal.

### React

- Before building a row, a list, a frame, a status line, a hint line or a dialog, look in `src/tui/components/` and reuse what is there. If two screens need the same thing, make one component.
- One fact, one state. Do not keep the same fact in two variables that must be updated together.
- Never decide behaviour by comparing a display text.
- A value that a key handler reads goes through `useLatest`, never plain `useState`.
- A key and its hint are defined together. A hint is shown only when its key does something.
- `app.tsx` only wires things together. New logic goes in a hook under `src/tui/hooks/` or a pure function under `src/tui/lib/`.
- Status texts live in `src/tui/lib/status-texts.ts`. A hook takes its texts from `lib/`, never from `app.tsx` or `screens/`; a text that lives in `screens/` is passed into the hook.
- Logic that can be a pure function is a pure function, tested without Ink.

### General

- User-facing texts live in a texts module, not inside components.
- Use the same word for the same thing on every screen.
- One way to inject dependencies: the function takes them as a parameter, and only the composition root (`src/cli/`) passes the real ones.
- A function that can fail returns a result with fixed states. It does not throw for the caller to catch and convert back.
- A comment says why, in one or two lines. It does not repeat this file.
- No export that nothing else uses.

## Testing rules

### Isolation

- No provider or LLM calls in automated tests. Live checks are manual only.
- Never run the real `claude`, `codex`, `opencode`, `tmux`, `osascript`, or `ps` in tests. `test/setup.ts` mocks the SDK (`listSessions`, `getSessionInfo`, `query`), every spawn module, the config-file reader, skills file access, the Restore page's folder listing (`listFolder`), and the registry fetch (refusing any real `fetch`), and fails tests that reach them. Do the same for any new spawn or reader module.
- Never read `~/.claude`, `~/.claude.json`, `~/.codex`, `~/.agents`, or OpenCode data in tests; never write the real `~/.jarbas`. Use temp folders, fake homes, explicit `--catalog` and `--config`.
- Inject home, cwd, clock, IDs, listers, env (`CliDeps.env`), platform, terminal checks, spawns, file access. Only `createContext` falls back to `process`.
- Each spawn module has its own test (`vi.importActual`, mocked `node:child_process`). Spawn mocks in `test/setup.ts` never pass the real spawn through (no `importOriginal`).
- Never run `jarbas sync`, `list`, `tui`, or bare `jarbas` against the real home without the user's approval.
- The one approved exception: `src/cli/bin.test.ts` runs `sync --json` with the real Claude SDK over an empty temp `CLAUDE_CONFIG_DIR`, with `HOME`, `CLAUDE_CONFIG_DIR`, `--catalog`, and `--config` all in its temp folder, and decoy `codex` and `opencode` that must not start.

### Ink tests

- Always pass a `height`.
- Assert with `vi.waitFor` or an awaited promise, never after a fixed sleep or `tick`.
- A negative test waits for a positive marker first and names the input that would break it. After exit, turn the event loop a fixed number of times.
- `pressUntil` only for harmless keys (`j`, `k`, Escape) with a check true after one press. Never for toggles, Enter, Ctrl+Enter, or the key a negative test is about.
- A key for a menu or dialog that just appeared is sent only after waiting for its frame and a `rerender` of the tree (a frame is written before passive effects run, so the key can be lost). `openMenu` (`test/tui-fixtures.ts`) does this for the "Open in" menu; use it in place of `press(stdin, "o", key)`.
- Every App test starts on Home and reaches a screen with real keys (`drawSessions`, `enterArea`). No test-only start screen.
- For a key in the same tick as a screen switch, write the kitty Escape (`KITTY.escape`).

### Test economy

- One owner per behaviour: test a rule fully at its lowest layer (pure, component, App, CLI). Higher layers get one test per wire.
- A new target, provider, or screen gets its own wiring tests, not a copy of another's matrix. A layer that does not read the provider is tested with one provider.
- Every bug fix needs a regression test that fails before the fix, at the layer where the bug lives. Extend an existing test first. When a review asks for a test, name its layer.
- A table row is a new input class or boundary. Check constants in one loop with a message per item. Use `BOUNDARY_HEIGHTS` for sizes.
- Split a test file over 5 s; shared setup goes in `test/`, not copied.
- Never thin without the owner's approval: privacy tests, safety refusals (ID, paths, payload, alphabet, escaping), process handling (spawn modules, guard, kill order), timing bounds, storage and lock tests.

## Module map

- `bin/jarbas.ts` - CLI entry point.
- `src/cli/` - Commander commands; `program.ts` (bare `jarbas`), `tui.ts` (probe wiring), `open-native.ts`, `context.ts`.
- `src/catalog/` - metadata store; `providerSchema.options` is the one provider order.
- `src/config/` - `config.json`; `setup.ts` holds the consent rule.
- `src/discovery/` - sync merge and filters, `LISTER_TIMEOUT_MS`.
- `src/providers/` - one folder per CLI, lister interface, detection, install method, title cleaning, running sessions, account readers, backup sources and restore rules.
- `src/launch/` - open checks (`open.ts`), resume args, spawns, terminals (`terminal.ts`, a factory file per terminal) and their openers, jump, `open-native` payload.
- `src/process/` - `runBounded`, `runDetached`, `guardChild`, `within`.
- `src/inventory/` - Home CLI table, version checks, `mcp/`, `skills/`, `account/`; `probe.ts`, `probe-runner.ts`.
- `src/storage/` - private files, atomic writes, lock, paths, unknown-key helpers.
- `src/update/` - `registry-fetch.ts`, `latest.ts`, `cache.ts`, `install-method.ts`, `check.ts`.
- `src/backup/` - backup format (`frame.ts`, `records.ts`, `archive.ts`), source rules and walker, `create.ts`, `verify.ts`, restore (`restore-rules.ts`, `scan.ts`, `restore.ts`, `restore-files.ts`, `folder-field.ts`), the Restore page's folder search (`find-folders.ts`, `folder-names.ts`), `texts.ts` (the texts and lines the CLI and the Create and Restore pages share); experiment.
- `src/tui/` - `app.tsx` (shell), `app-types.ts` (`TuiProps`, `TuiData`; `app.tsx` re-exports them), `screens/`, `components/`, `hooks/` (`use-open-flow.ts` holds `openTarget`; `use-running-decision.ts` holds the decision on a running session; `use-navigation.ts` holds the screen shown, `goTo`, and what a switch starts and stops; `use-backup-work.ts` runs the passes of the Create and Restore pages), `lib/` (`status-texts.ts` holds the status texts; `typed-text.ts` the editing of a typed line; `typed-path.ts` a typed path as an absolute one), `components/text-field.tsx` (the one typed line: the search and the Create and Restore fields), `screens/areas/step-page.tsx` (the page shape the Create and Restore pages share).
  - Import rule (lint, `no-restricted-imports` in `eslint.config.js`): a screen never imports another screen's folder (`areas/mcp`, `areas/skills`, `areas/restore`, and `areas/create` may import `areas/`); `components/`, `hooks/`, `lib/` never import `screens/`.
- `src/text.ts`, `src/version.ts` - text helpers; `JARBAS_VERSION`.
- `test/` - `setup.ts` (global fakes), harnesses, fake children, TUI fixtures. Tests live next to their source (`foo.test.ts`).

## Changelog

- `CHANGELOG.md` follows "Keep a Changelog". Before every commit that changes what a user sees or does (feature, fix, key, command, text, file location), update `## [Unreleased]`.
- Read the section first; change or merge an existing line when it covers the same thing. One short line per change, written for a user.
- No entry for refactors, tests, docs, or CI.
- A release renames `[Unreleased]` to the version and date and adds a new empty `[Unreleased]`.
- `scripts/release.sh X.Y.Z` does the release steps and asks before each push; it never runs `npm publish` and no npm token is stored anywhere. The owner publishes by hand.
- Every release first upgrades each provider library (today `@anthropic-ai/claude-agent-sdk`) to its latest version, pinned exactly, and is checked against the latest native CLIs. They change often.

## Working rules

- Explain proposed changes first. Work on one approved slice at a time.
- The lead session plans and reviews; implementation is delegated to subagents.
- Commits: one short line, authored solely by Christiano Teixeira, no co-author lines.
- Work on `main`. No feature branches or PRs for now. Never push without the user's explicit request.
- Never `git add .`; stage files by name.
- No stub or placeholder code, no dynamic imports, avoid `any`.
- Plans, designs, reviews, and progress notes go in the maintainer's private notes, not in this repository, unless the user asks for an exception.
- `README.md` (usage), `docs/privacy.md` (privacy page), `CHANGELOG.md`, and `AGENTS.md` stay true to the code when behaviour changes.
- Wording: no em dashes; UI texts short and simple.
