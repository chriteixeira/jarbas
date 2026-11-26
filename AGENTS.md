# Mirante

Session workspace for native coding-agent CLIs. It is meant to find Claude Code and Codex conversations across projects, let the user label and organise them, and open them in the real native CLI. Today it has the metadata catalog (`add`, `list`, `show`, `rename`, `remove`, `archive`, `unarchive`), Claude Code and Codex discovery (`sync`, automatic sync on `list`), the discovery config (`config`), and the TUI (`tui`, also bare `mirante` on a terminal) that lists sessions and opens one in its native CLI in the same terminal, a new tmux window or split, or a new iTerm2 tab or window (through the hidden `open-native`). The iTerm2 tab and window were verified on a real iTerm2 on 2026-11-26. Known open bug: Ctrl+Enter and Shift+Enter do not work reliably in iTerm2. See README.md for usage.

## Commands

```
pnpm typecheck   # type-check only (no emit)
pnpm test        # run all tests (vitest)
pnpm test:watch  # watch mode
pnpm lint        # eslint, zero warnings allowed
pnpm build       # compile to dist/
pnpm audit       # pnpm audit, fails on any advisory
pnpm mirante     # run the CLI via tsx (dev mode)
pnpm check       # full gate: typecheck, test, lint, build, audit
```

Validation gate after every meaningful change: `pnpm check`.

An audit advisory fails the gate. Fix it by upgrading the responsible dependency. Do not add `auditConfig` ignores, `overrides`, or `--audit-level` thresholds without the user's approval and a written reason. If the audit cannot reach the registry, that is a failure, not a pass.

## Dependency rules

- `@anthropic-ai/claude-agent-sdk` is pinned to an exact version (no caret). Before bumping it, recheck in the bundled code how `listSessions` computes `customTitle` and `summary`, because the privacy guarantee depends on it: Mirante stores only `customTitle` (the user's /rename title or Claude's generated title) and ignores `summary`, which can fall back to prompt text.

## Stack

TypeScript (ESM), Node 22.13 or newer, pnpm (pinned by `packageManager` in `package.json`), Commander, Zod, Ink 8 and React 19 (TUI only), Vitest with ink-testing-library, ESLint (flat config).

## Module layout

```
src/
  catalog/    SessionCatalog: metadata store, schema versions 1 and 2, validation
  config/     ConfigStore: ~/.mirante/config.json (version 2: per-provider consent, sync mode, filters)
  discovery/  filters and merge (sync.ts), per-provider consent text
  providers/  one folder per native CLI; types.ts is the shared lister interface
              text.ts is the shared title cleaning and echo guard, cli-detect.ts finds a program on PATH without spawning
              claude/lister.ts is the Claude lister and the only file that imports the Claude SDK
              codex/lister.ts is the Codex lister, codex/app-server.ts the minimal app-server client,
              codex/spawn.ts the only file that starts the codex app-server (tests replace it)
  launch/     opening a session in its native CLI
              command.ts builds the argument array (pure), open.ts the opener (refusal checks as `createPreparer`,
              CLI detection, SIGINT and SIGQUIT guard as `runGuarded`, handoff, `exitCodeFor`), spawn.ts the only
              file that starts a native CLI (tests replace it); tmux.ts is the pure tmux side (availability,
              `escArg`, `escDir`, the argument array, the opener) and tmux-spawn.ts the only file that starts `tmux` (tests replace it);
              iterm.ts is the pure iTerm2 side (availability, the fixed AppleScript lines, the osascript argument array, the opener),
              osascript-spawn.ts the only file that starts `osascript` (tests replace it), self-command.ts the pure command text
              that starts Mirante again (`selfWords`, `commandText`, the safe alphabet), native-payload.ts the hex payload
              (encode, strict decode, file checks) shared by the iTerm2 opener and `open-native`,
              child-guard.ts (`guardChild`) kills a live child on exit, SIGHUP, and SIGTERM; used by the tmux, osascript, and codex app-server spawns
  tui/        Ink screen: app.tsx is the shell (global keys, status, sync and open), session-list.tsx the
              list screen (selection, scroll window, search, its keys), panel.tsx the rounded box with a
              title in its top border, details-box.tsx the Details box content, open-menu.tsx the "Open in" menu (its own
              keys), open-targets.ts the open targets as data (pure, the tmux and iTerm2 ones follow the injected availability, plus `newTabTarget`), result.ts what the app exits with, run.tsx the real render;
              filter, scope (which sessions are in a folder, the starting view, the title text), row, date, selection, window, text, hints (key hint items per mode and which fit a width; hint-line.tsx draws them), layout (what fits at a height, with or without the menu open), border (the
              titled top line, with the scope after the title), size (byte formatting), and detail-fields are plain functions with their own tests
  storage/    shared private-file read and locked atomic write (default-directory tightening, abandoned temporary files), lock-file.ts the lock (owner record, breaker file, boot-time rule), path helpers
  cli/        Commander registration: catalog commands, sync, config, tui, the hidden open-native, shared context;
              program.ts also decides what bare `mirante` runs (entryArgs)
bin/mirante.ts   CLI entry point
test/            shared test setup (SDK, codex spawn, launch spawn, tmux spawn, and osascript spawn guards; it strips TMUX, TMUX_PANE,
                 LC_TERMINAL, TERM_PROGRAM, SSH_CONNECTION, and SSH_TTY), the CLI test harness,
                 the fake codex child, and TUI fixtures (entries, key codes including the kitty forms, press helper, `renderUntilExit` for reading
                 what an app exits with)
```

## Testing rules

- Tests live next to the source file they cover (`foo.ts` and `foo.test.ts`).
- Inject dependencies for the home directory, working directory, clock, ID generator, provider listers, prompt, terminal checks (`isInteractive`, `isTerminal`), the TUI runner (`runTui`), and the launch spawn (`launchSpawn`). Do not read them from the environment inside tested code paths.
- Use temporary directories and fake homes only. Never write the real `~/.mirante`.
- Never read `~/.claude` or `~/.codex` in tests. `test/setup.ts` mocks the Claude SDK so that a test which forgets to inject a lister fails instead of reading the real store. It also replaces `src/providers/codex/spawn.ts`, `src/launch/spawn.ts`, `src/launch/tmux-spawn.ts`, and `src/launch/osascript-spawn.ts`, the only modules that start a process, and fails any test that reaches one of them, so a real `codex`, `claude`, `tmux`, or `osascript` can never start (a test run inside the user's tmux never touches that server, and no test sends an Apple Event). Inject a fake spawn (`test/fake-codex.ts` for the app-server, a `launchSpawn` or `LauncherDeps.spawn` fake for opening, a `tmuxSpawn` fake for tmux, an `osascriptSpawn` fake for iTerm2) and a PATH lookup or fake lister `detect()` instead. The environment (`TMUX`, `TMUX_PANE`, `PATH` for tmux, `LC_TERMINAL`, `TERM_PROGRAM`, `SSH_CONNECTION`, and `SSH_TTY` for iTerm2) is injected as `CliDeps.env`, and `platform`, `self` (`execPath`, `argv[1]`, `execArgv`), and `isFile` are injected too; only `createContext` falls back to `process`. Each spawn module has its own test that loads the real module with `vi.importActual` against a mocked `node:child_process`.
- TUI component tests use ink-testing-library. Always pass a `height`: its fake stdout has no rows, so `useWindowSize` would fall back to the real terminal. It renders with `exitOnCtrlC: false`, as `runTui` does, so Ctrl+C goes through the app's own handler in both. Use `press()` from `test/tui-fixtures.ts` only to keep keys in order: it waits after each key and longer after a lone Escape (Ink holds a lone Escape for 20 ms), but that wait is not a guarantee. Assert with `vi.waitFor(() => expect(...))` or by awaiting the relevant promise, never after a fixed sleep. A check that something did not happen needs a later positive marker to wait for first.
- Never run `mirante sync`, `mirante list`, or `mirante tui` (or bare `mirante` on a terminal) against the real home without the user's approval. Use explicit `--catalog` and `--config` paths in a temporary directory.
- No provider or LLM calls in automated tests. Live checks are manual only.
- Every bug fix needs a regression test that fails before the fix.

## Documentation location

Keep plans, designs, reviews, and progress notes in the maintainer's private notes, not in this repository.

Detailed behaviour (the spec, the file map, review notes) lives outside the repo, in the owner's notes. Keep it in step with the code when behaviour changes. `README.md` holds usage and setup. `AGENTS.md` holds agent instructions. Do not add planning or review artifacts to the repository unless the user explicitly asks for an exception.

## Working rules

- Explain proposed changes first. Work on one approved slice at a time.
- The lead session plans and reviews. Implementation is delegated to subagents.
- Commits are a single short line, authored solely by Christiano Teixeira, with no co-author lines.
- Work directly on `main`. No feature branches and no pull requests for now. Never push without the user's explicit request.
- Never use `git add .`. Stage files by name.
- No stub or placeholder code, no dynamic imports, avoid `any`.
- Never store the first or last prompt or any conversation content. Provider titles are cleaned before storing, and a title that echoes the first prompt is dropped (`echoesFirstPrompt`, a heuristic: it cannot catch a title built from a later prompt).
- `mirante remove <id>` deletes one entry. `mirante config consent revoke --purge` also deletes the entries that discovery added for the provider (`source: "discovered"`; entries added by hand are kept; all providers when none is named). If the purge fails after the revoke, the error says that consent was revoked and the entries were kept. Revoking without `--purge` keeps entries. Both leave the native sessions alone.
- `r` in the TUI syncs even in manual sync mode (an explicit sync still lists only granted providers and never asks for consent). The start-up sync obeys the mode.
- Validation errors are one readable line (`parseValue`, `zodMessage` in `src/cli/context.ts`) and never carry the value.

## Codex app-server rules

- Keep `-c features.plugins=false` in the `codex app-server` arguments (`src/providers/codex/app-server.ts`). Without it Codex clones a plugin repository from GitHub, opens network connections, and leaves temporary directories in `~/.codex` on every start.
- Keep `useStateDbOnly: true` in the `thread/list` parameters (`src/providers/codex/lister.ts`). Without it `nextCursor` ends early (a listing of 47 threads stopped at 20), so the pagination is incomplete and entries would be wrongly marked missing. It also makes Codex read its state database only instead of session files.
- Errors from the client are fixed strings. Never put server error text, stderr, or a protocol line into an error, a log, or output: they can quote prompts. Never store or print `preview`, `path`, `gitInfo.originUrl`, or `gitInfo.sha`.
- `spawnCodex` starts `codex app-server` with `cwd` set to the home directory, never the directory Mirante runs in, so project files cannot influence it.
- Always close the client, including on failure: `withAppServer` does it. Close stdin only after the last response.
- Mirante detects `claude` and `codex` on PATH without spawning anything. Only absolute PATH entries are searched: empty and relative entries (including `.`) are skipped, so the current directory is never searched. `detectCli` returns the absolute path it found. Codex needs its program (`needsCli`), Claude does not, because the SDK reads the files. Before `list`, only listers that need their CLI are detected, and every detection runs under a 2 second timeout (a timeout or a throw counts as not found).
- The Codex client spawns exactly the absolute path that detection found (`createCodexLister` detects again at the start of every listing, so the two agree), never the bare name `codex`, with an argument array and no shell. `spawn.ts` refuses a non-absolute command. The path is used for spawning only. It is never printed, stored, or put in JSON output.
- Timing rule: the client's whole worst case must stay clearly below the provider budget (`LISTER_TIMEOUT_MS` in `src/discovery/sync.ts`, 5000 ms), or the CLI can exit and leave `codex` running. The client has `DEADLINE_MS` 3000 plus three `GRACE_MS` 300 waits (stdin close, SIGTERM, SIGKILL), exported as `WORST_CASE_MS`, and a test checks it against the budget. If you change any of these constants, keep that test green. On a deadline or protocol failure the child gets SIGTERM at once, then SIGKILL after one grace period, with no polite wait for stdin. While a child is alive `guardChild` kills it on `exit`, SIGHUP, and SIGTERM (see the launch rules), and its handlers are removed when the child exits.
- A listing that stops early (50 page cap, a repeated cursor) returns what it read with `complete: false`. Sync still adds and refreshes those entries but never marks anything of that provider missing, and it warns with a fixed text. At most 100 items are read per page.

## Scope

- The list shows the sessions of a scope: a folder (and everything below it) or the whole machine. The scope only filters what the screen shows. Sync, discovery, the catalog, and what is stored stay global; `TuiProps.entries` is always the whole catalog.
- `mirante tui` takes `--global` and `--path <folder>` (both together is an error, there is no `--here`). Bare `mirante --global` and `mirante --path x` mean `tui` with them: `entryArgs` in `src/cli/program.ts` puts `tui` after `--catalog` and `--config` and before the `tui` options, because Commander refuses a command's option in front of the command. Without a terminal they print help, like bare `mirante`. `list` and the other commands do not take them.
- The scope folder is a real path, resolved once at start in `src/cli/tui.ts`: `--path` through `canonicalProject` (the project directory check; any failure becomes the fixed text `--path must be an existing directory`, never the typed value), the invocation directory through `canonicalIfExists`. With `--global` the invocation directory is still the folder `s` switches to. `TuiProps.scope` is `{ folder, mode: "here" | "path" | "global" }`.
- Matching is the pure `isInScope` in `src/tui/scope.ts` (`isInside` from `src/storage/paths.ts`: the folder itself or a path inside it, never `/a/proj-2` for `/a/proj`). `visibleEntries` takes the folder as `folder`. Missing entries stay hidden, archived ones follow the `a` toggle.
- Start: the default scope falls back to the whole machine when no catalog entry other than a missing one is in the folder (`startingView`, decided once from the entries the screen starts with; a reload never moves the view). It says so once with `STATUS.noneHere`, before the sync notices, only when there are sessions elsewhere. `--path` never falls back, and `--global` starts global.
- `session-list.tsx` owns the current view (global or scoped) and `s` switches it, in the list only (`s` is text while searching, and the key is off while the shell is busy or the menu is open). It keeps the search and the archived toggle, and keeps the selection on the same session when it is still shown, otherwise selects the first row. `App` decides only the starting view and the status text.
- The Sessions title is `Sessions · <scope>`: the folder with the home directory as `~` (`homeRelative`, then `printable`) or `all`. `borderTop(width, title, right, detail)` cuts the scope first, from its start, drops it below 4 cells, and only then touches the right-hand text. The `s` hint is `s global` while scoped and `s scoped` while global (the word `here` would be wrong with `--path`); the hint drop order (`HINT_DROP_ORDER` in `src/tui/hints.ts`) is: the movement hint shortens first, then `r`, `s`, `a`, then the movement hint, then `o`, `esc`, `/`, `enter`, `q` last (in the menu `1-9` goes before its movement hint). Movement stays visible at 80 columns: the scoped list line there is 80 cells, ` enter open · o open in · / search · a archived · s global · ↑↓ jk move · q quit`. `entryArgs` sends a `--path` without a value to Commander also off a terminal, so its missing-argument error is reported; other bare forms print help there. `s` reads its view from a ref, so two presses before a render cancel instead of collapsing into one switch.
- An empty scoped list shows `No sessions in this folder. Press s to show all.` when the folder has no sessions at all (missing ones excluded), the archived hint when it has only archived ones.
- Never put a path on the status line. The status texts stay fixed and at most 78 characters.

## Open targets

- The ways of opening a session are data: `openTargets()` in `src/tui/open-targets.ts` returns `{ id, label, available, reasonUnavailable? }` items and the "Open in" menu draws whatever it returns. A new way is one more item with an id, plus its handling in `App.start` (which both the menu's pick and the direct keys use), not a change to the menu. The tmux items (`tmux-window`, `tmux-split`) and the iTerm2 items (`iterm-tab`, `iterm-window`) are examples: `openTargets(tmux, iterm)` takes the availabilities. The layout takes the number of items, so the menu never needs a fixed height. An unavailable item shows a fixed reason and is never confirmed.
- Each target that has a direct key in the list carries it as `shortcut` (`ctrl+enter` on `here-quit`, `shift+enter` on the target `newTabTarget` picks: the tmux window if available, else the iTerm2 tab). The menu draws it dim at the right of the row when it fits and never cuts the row text for it. The App's Shift+Enter handler uses the same `newTabTarget`, so the annotation always sits on the row the key opens.
- `o` opens the menu. The menu has its own `useInput`; `App` decides which one is active (the list's keys are off while the menu is open) and keeps a ref set in the same tick, because `isActive` changes only after a render.
- "Here, quit Mirante after" runs the same checks as the normal open (`createPreparer`), then the app calls `exit({ launch })`. Ink resolves `waitUntilExit()` with that value only after it unmounted, left the alternate screen, turned raw mode off, and restored the cursor. `runTui` returns it and `src/cli/tui.ts` starts the command then, through the same `runGuarded` and the same injected spawn (`launchSpawn ?? spawnNative`), with the same SIGINT and SIGQUIT guard. Nothing else starts a native CLI. Mirante exits with the child's code (`exitCodeFor`: 128 plus the signal number for a signal, 1 when it could not be started, with a fixed stderr text) through the injected `setExitCode`, and prints nothing of its own otherwise.

## Launch rules, tmux targets

- `src/launch/tmux-spawn.ts` (`spawnTmux`) is the only place that starts `tmux`. It is the one exception to "`spawn.ts` starts the native CLI": for the tmux targets the native CLI inside the new window or pane is started by tmux, not by Mirante. Mirante only asks tmux to make it. Everything else takes the spawn by injection (`CliDeps.tmuxSpawn`, `createTmuxOpener`).
- `spawnTmux` runs the absolute path that detection found (`detectCli("tmux")` under the same 2 second timeout, a throw or timeout counts as not found), with an argument array, no shell, and every stream ignored. It is asynchronous, unlike `spawnNative`, because the terminal is not handed over: Mirante stays on screen. After 3 seconds the child is killed and the open counts as failed. While the child is alive `guardChild` kills it on exit, SIGHUP, and SIGTERM, and the handlers are removed when the child exits or errors. It resolves true only for exit code 0 and never rejects.
- Availability is the pure `tmuxAvailability(env, detection)`: `TMUX` set and not empty, `TMUX_PANE` matching `^%\d+$`, and tmux found with an absolute path. Otherwise the targets show the fixed reason `not inside tmux` (checked first) or `tmux not found`. The environment comes from `CliDeps.env`, never from `process.env` in tested code. Detection runs once before the screen starts, and only inside tmux.
- The checks are the same as a normal open (`createPreparer`: CLI found, project directory exists and is a directory, entry not missing, ID valid), and run before tmux. The folder check is load-bearing: tmux silently starts in the home folder when `-c` points nowhere. The app checks `quitting` after the checks and before starting tmux, and the `working` ref guards a second confirmation in the same tick.
- The command is `[tmux, "new-window", "-n", "mirante", "-c", escDir(cwd), "--", cli, ...args]` (no `-t`: tmux 3.6a refuses a pane target for `new-window` with "can't specify pane here" and a window target with "index in use", while without `-t` it finds the session from `TMUX_PANE` in the inherited environment) or `[tmux, "split-window", "-h", "-t", pane, "-c", escDir(cwd), "--", cli, ...args]`, with `escArg` applied to the program path and every argument. No `-d`: the user lands in the new window. tmux runs the arguments after `--` directly with no shell only when there are at least two of them, so `tmuxArgv` refuses (throws) when no argument follows the program. `escArg(a)` turns a final `;` into `\;` (tmux reads a trailing semicolon as a command separator and drops it). `escDir(d)` is `escArg(d.replaceAll("#", "##"))`, because tmux expands formats in `-c`. Both are pure and tested with awkward values.
- Statuses are fixed texts and never carry a path, a session ID, or what tmux printed: `Opened in a new tmux window.` or `split.`, and `Cannot open in tmux: the new window could not be created.` (`split` likewise). Mirante does not track the new window or pane.
- Live checks of the argument array only on an isolated tmux server (`tmux -L <name> -f /dev/null`), never the user's own server or configuration. Kill that server afterwards and confirm no process is left.

## Launch rules, iTerm2 targets

- The owner verified the tab and window on a real iTerm2 on 2026-11-26. No automated or manual check may send an Apple Event without the user's approval (the first one triggers the macOS Automation permission dialog). `osacompile` to check that the script compiles is fine. Do not run `osascript` against any application in a check. Ctrl+Enter and Shift+Enter are a known open bug in iTerm2.
- `src/launch/osascript-spawn.ts` (`spawnOsascript`) is the only place that starts `osascript`. It runs `/usr/bin/osascript` by absolute path (never looked up on PATH), with an argument array, no shell, every stream ignored, and a 10 second timeout after which the child is SIGKILLed. While the child is alive `guardChild` kills it on exit, SIGHUP, and SIGTERM (an osascript waiting on a permission prompt must not open a tab after Mirante is gone), and the handlers are removed when the child exits or errors. Only SIGKILL of Mirante can leave a child running. It resolves `"ok"` (exit 0), `"timeout"`, or `"failed"` (anything else) and never rejects. Everything else takes it by injection (`CliDeps.osascriptSpawn`, `createItermOpener`).
- The AppleScript is the constant `ITERM_SCRIPT`, passed as one `-e` argument per line (no file to ship next to the build). Data reaches it only through `on run argv`: item 1 the mode (`tab` or `window`), item 2 the command text. Never build script source from data. The script raises an error when iTerm2 is not running or the mode is unknown, so a zero exit means the tab or window was asked for.
- Results map to fixed texts by outcome only, never by reading AppleScript output: `ok` to `Opened in a new iTerm2 tab.` (or `window`), `timeout` to the Automation permission text (`Cannot open in iTerm2: allow Automation for iTerm2 in Privacy & Security.`), anything else to `Cannot open in iTerm2: the new tab could not be created.` (or `window`). A permission refused earlier exits 1 like any other error, so it gets the generic failure text; the README has one line telling the user to allow Automation for iTerm2.
- Every fixed status text in `src/launch/` and `src/tui/` that can appear on the status line is at most 78 characters, so it stays whole at 80 columns; `src/launch/status-texts.test.ts` checks them. Add a new text to that test.
- Availability is the pure `itermAvailability({ platform, env, osascriptExists })`: `darwin`, `LC_TERMINAL === "iTerm2"` or `TERM_PROGRAM === "iTerm.app"`, not over ssh (`SSH_CONNECTION` or `SSH_TTY` set and not empty: iTerm2 forwards `LC_TERMINAL`, so a remote Mac would look like iTerm2 and a new tab would open on the wrong screen), and `/usr/bin/osascript` present; otherwise the fixed reason `not in iTerm2`. The file system is looked at only when the platform and environment already match.
- Command text alphabet rule: iTerm2's `command` is one string with unknown parsing rules, so the command text may contain only `[A-Za-z0-9/._-]` and single spaces (`COMMAND_TEXT`). `commandText` refuses any other word, and the opener then refuses with `Cannot open in iTerm2: Mirante's install path is not supported.` Never widen the alphabet or add quoting; anything else travels inside the hex payload. The text is `<node> <entry> open-native <hex>` when built and `<node> --import <repo>/node_modules/tsx/dist/loader.mjs <repo>/bin/mirante.ts open-native <hex>` in dev mode (detected from a `.ts` entry at `bin/mirante.ts` plus the tsx loader in `execArgv`; the `node_modules/tsx` link is used because the store path holds `@`). Do not use tsx's `cli.mjs` there: it keeps a parent process that relays Ctrl+C, waits 30 ms for an answer the child cannot give while `spawnSync` blocks, then SIGKILLs it, which ends the session (seen in a pseudo-terminal test). `checkedSelfWords` confirms each path among the words is an existing file before the screen starts.
- The parent runs the normal checks (`createPreparer`) first and passes `{ cwd, provider, id, cliPath, pathEnv? }` with the detected absolute CLI path, because the new tab does not inherit Mirante's PATH. `pathEnv` is the parent's own `PATH` (`CliDeps.env.PATH`, injected, passed to `createItermOpener`; left out when empty or missing), validated by `pathEnvSchema` (non-empty, no control characters, at most `PATH_ENV_MAX_CHARS` 4096 characters): a CLI that is a `#!/usr/bin/env node` script (Codex installed through npm or nvm) fails in a new tab with "env: node: No such file or directory" without it. A `PATH` that fails the rules makes the open fail closed (`encodePayload` returns undefined). The payload is lowercase hex of that JSON, at most `PAYLOAD_MAX_HEX` (32768) characters, and fails closed above it.
- `mirante open-native <payload>` (`src/cli/open-native.ts`) is hidden from help and treats the payload as untrusted. It accepts exactly one argument, the payload, and nothing else influences it: `-h`, `--help`, `-V`, any other option, `--`, any root option (`--catalog`, `--config`, also when written before the command name), and any extra argument print the same single fixed line and exit 1. The command takes its arguments unparsed (it replaces `parseOptions` on itself and, for the case where the command name comes first, on the root, because Commander would otherwise read `-h`, `-V`, and the root options after the name), and Commander never echoes them. Then the payload checks: the length cap, lowercase hex in whole bytes, valid UTF-8 JSON, a strict schema with the four fields and the optional `pathEnv`, the session ID through `nativeIdSchema`, `cwd` absolute and an existing directory, `cliPath` absolute and an existing executable file whose name (the name given, not the link target) is the provider's program (it runs only a program named `claude` or `codex`; this is a guard against a damaged request, not a security boundary). Any failure prints the one fixed line `Cannot open: the request is not valid.` and exits 1, never echoing the payload. It then builds the arguments with `resumeCommand` and runs them through `runGuarded` with `launchSpawn ?? spawnNative` (`stdio: "inherit"`, the signal guard) and exits with `exitCodeFor`. The child's environment is the command's own (`CliContext.env`) with only `PATH` replaced by the payload's `pathEnv` (passed as `ResumeCommand.env`, which `spawnNative` hands to `spawnSync`); a request without `pathEnv` leaves the environment untouched. This is the one deliberate exception to "no environment changes" (see "Launch rules"); nothing else of the environment is carried.
- The app keeps Mirante open on the list after sending, checks `quitting` after the checks, and the `working` ref guards a second confirmation in the same tick, as for tmux.

## Direct keys and the keyboard protocol

- Ctrl+Enter (`here-quit`) and Shift+Enter (`newTabTarget`, else the fixed status `No new-tab target is available here.`) work only in the list: return with exactly that one modifier. Search mode and the menu ignore them. A plain Enter, in its legacy `\r` or kitty `\x1b[13u` form, always opens in place. They are not in the hint line.
- `RENDER_OPTIONS` in `src/tui/run.tsx` sets `kittyKeyboard: { mode: "auto" }` (flag `disambiguateEscapeCodes`). Ink 8 queries `CSI ? u`, pushes `CSI > 1 u` only when the terminal answers within 200 ms, pops it with `CSI < u` before `suspendTerminal` runs the native CLI and on unmount, and pushes it again after a handoff. `src/tui/run-keyboard.test.tsx` pins that order; recheck it before upgrading Ink. With the protocol on, Escape, Ctrl+C, and Alt combinations arrive as CSI u sequences; tests feed those forms (`KITTY` in the fixtures).

## Lint scope

`eslint-plugin-react-hooks` (recommended flat config, which includes the React Compiler rules such as `set-state-in-effect` and `refs`) applies to `src/tui/**` only. Elsewhere the rule misreads ordinary functions named `use`. In the TUI, derive values during render and change state in key handlers instead of syncing state in effects. `.tsx` files are linted like `.ts`, `**/*.test.tsx` is excluded from the build, and Vitest includes `src/**/*.test.tsx`.

## Launch rules

- `src/launch/spawn.ts` (`spawnNative`) is the only place that starts a native CLI from Mirante (the tmux targets are the one exception, see "Launch rules, tmux targets"; the iTerm2 targets start Mirante's own `open-native`, which uses `spawnNative`). Everything else takes the spawn function by injection (`CliDeps.launchSpawn`, `LauncherDeps.spawn`).
- Start only the absolute path that detection found (the provider lister's `detect()`, under a 2 second timeout; a throw, a timeout, a missing path, or a relative path counts as not found). The path is for spawning only: never print, store, or show it.
- `spawnSync(command, args, { cwd, stdio: "inherit" })` inside Ink's `useApp().suspendTerminal`. Never an asynchronous spawn: the parent would keep reading the terminal and steal the child's keystrokes. No shell, no extra flags, no environment changes (the one exception is `open-native`, which replaces `PATH` with the parent's, see the iTerm2 rules). Claude Code gets `--resume <id>`, Codex `resume <id>`.
- Validate the session ID with `nativeIdSchema` (refuses a leading `-`). Refuse with a fixed text, before suspending, when the entry is marked missing, the CLI is not found, or the project directory is missing or not a directory. Refusals and the result line never carry a path or a session ID.
- No-op SIGINT and SIGQUIT handlers are installed while the child runs and removed 50 ms after `spawnSync` returns (also when the spawn throws), so a Ctrl+C or Ctrl+\ meant for the child does not kill Mirante. An external SIGTERM or SIGHUP cannot be handled while `spawnSync` blocks the event loop: it is dispatched only after the child exits, or it ends Mirante by its default action. For the async children (tmux, osascript, `codex app-server`), `guardChild` (`src/launch/child-guard.ts`) handles `exit`, SIGHUP, and SIGTERM: it SIGKILLs the child, removes its handlers, and sends the same signal to Mirante again so Mirante still dies of it. A SIGKILL of Mirante cannot be handled, so "cannot outlive Mirante" is true except then.
- After the child ends show one fixed-format line with the exit code or signal only. Capture nothing from the child.
- Nothing may write to stdout or stderr while Ink is mounted. Sync notices for the TUI come back as data (`syncNotices`) and go to the status line.
- Never re-enable a permission bypass automatically.
- Store metadata only. Do not copy transcripts.
- No background daemons, no edits to native CLI config, no local HTTP server.

## Storage rules

- The lock file (`<file>.lock`, in `src/storage/lock-file.ts`) holds `{ "pid", "createdAt" }` and is created with `wx`. An existing lock is judged abandoned when its owner record parses and either the PID is dead (`kill(pid, 0)` says ESRCH; EPERM counts as alive) or `createdAt` is earlier than the boot time (`now - uptime`) minus 10 seconds (the PID may have been reused). A lock held by a live process of this boot is never taken, whatever its age. A lock with no readable owner (empty, garbage, older version) is abandoned only after 30 seconds by file mtime. Only one process may remove an abandoned lock: it first creates `<lock>.break` with `wx`, reads the lock again under it, unlinks only if it is still abandoned, and removes the breaker in a `finally`. A breaker older than 10 seconds may be removed and retried once. A process that cannot get the breaker, or whose one retry of the create fails, fails with the error. The lock is read after an `lstat` (anything but a regular file, such as a symlink, directory, FIFO, or socket, is never opened and counts as locked) and an open with `O_NOFOLLOW` and `O_NONBLOCK`. On release the lock is removed only when it still holds this process's own record. The error text is `<Label> is locked: <path>. Retry in a moment; if no Mirante is running, delete that file.` Time and uptime are injected (`LockClock`) in tests. Known limit: two processes can still race for a breaker left by a crash, once it is 10 seconds old.
- While it holds the lock, a write removes sibling `.<name>.<uuid>.tmp` files of the same target that are older than 60 seconds (left by a write that was cut short).
- In the TUI, Ctrl+C while a reload (`r`) is writing waits for it for at most `QUIT_WAIT_MS` (6000 ms, longer than the 5000 ms listing budget) and then exits, so the lock is not left behind. A second Ctrl+C exits at once. The list's own keys, `q` included, are off while a reload runs.
- Only the default data directory `~/.mirante` (passed as `managedDirectory`, set only when `--catalog` or `--config` is not given) is tightened to 0700 on a write, and only when the user owns it and it has group or other bits. A custom path is never chmodded.
