# Mirante

Session workspace for native coding-agent CLIs. It is meant to find Claude Code and Codex conversations across projects, let the user label and organise them, and open them in the real native CLI. Today it has the metadata catalog (`add`, `list`, `show`, `rename`, `archive`, `unarchive`), Claude Code and Codex discovery (`sync`, automatic sync on `list`), the discovery config (`config`), and the TUI (`tui`, also bare `mirante` on a terminal) that lists sessions and opens one in its native CLI in the same terminal. See README.md for usage.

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

TypeScript (ESM), Node 22.13 or newer, pnpm, Commander, Zod, Ink 8 and React 19 (TUI only), Vitest with ink-testing-library, ESLint (flat config).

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
              command.ts builds the argument array (pure), open.ts the opener (refusal checks, CLI detection,
              SIGINT and SIGQUIT guard, handoff), spawn.ts the only file that starts a native CLI (tests replace it)
  tui/        Ink screen: app.tsx is the shell (global keys, status, sync and open), session-list.tsx the
              list screen (selection, scroll window, search, its keys), panel.tsx the rounded box with a
              title in its top border, details-box.tsx the Details box content, run.tsx the real render;
              filter, row, date, selection, window, text, hints (key hint items per mode and which fit a width; hint-line.tsx draws them), layout (what fits at a height), border (the
              titled top line), size (byte formatting), and detail-fields are plain functions with their own tests
  storage/    shared private-file read and locked atomic write, path helpers
  cli/        Commander registration: catalog commands, sync, config, tui, shared context;
              program.ts also decides what bare `mirante` runs (entryArgs)
bin/mirante.ts   CLI entry point
test/            shared test setup (SDK, codex spawn, and launch spawn guards), the CLI test harness,
                 the fake codex child, and TUI fixtures (entries, key codes, press helper)
```

## Testing rules

- Tests live next to the source file they cover (`foo.ts` and `foo.test.ts`).
- Inject dependencies for the home directory, working directory, clock, ID generator, provider listers, prompt, terminal checks (`isInteractive`, `isTerminal`), the TUI runner (`runTui`), and the launch spawn (`launchSpawn`). Do not read them from the environment inside tested code paths.
- Use temporary directories and fake homes only. Never write the real `~/.mirante`.
- Never read `~/.claude` or `~/.codex` in tests. `test/setup.ts` mocks the Claude SDK so that a test which forgets to inject a lister fails instead of reading the real store. It also replaces `src/providers/codex/spawn.ts` and `src/launch/spawn.ts`, the only modules that start a process, and fails any test that reaches either, so a real `codex` or `claude` can never start. Inject a fake spawn (`test/fake-codex.ts` for the app-server, a `launchSpawn` or `LauncherDeps.spawn` fake for opening) and a PATH lookup or fake lister `detect()` instead. Each spawn module has its own test that loads the real module with `vi.importActual` against a mocked `node:child_process`.
- TUI component tests use ink-testing-library. Always pass a `height`: its fake stdout has no rows, so `useWindowSize` would fall back to the real terminal. It renders with `exitOnCtrlC: false`, as `runTui` does, so Ctrl+C goes through the app's own handler in both. Use `press()` from `test/tui-fixtures.ts` only to keep keys in order: it waits after each key and longer after a lone Escape (Ink holds a lone Escape for 20 ms), but that wait is not a guarantee. Assert with `vi.waitFor(() => expect(...))` or by awaiting the relevant promise, never after a fixed sleep. A check that something did not happen needs a later positive marker to wait for first.
- Never run `mirante sync`, `mirante list`, or `mirante tui` (or bare `mirante` on a terminal) against the real home without the user's approval. Use explicit `--catalog` and `--config` paths in a temporary directory.
- No provider or LLM calls in automated tests. Live checks are manual only.
- Every bug fix needs a regression test that fails before the fix.

## Documentation location

Keep plans, designs, reviews, and progress notes in the maintainer's private notes, not in this repository.

`README.md` holds usage and setup. `AGENTS.md` holds agent instructions. Do not add planning or review artifacts to the repository unless the user explicitly asks for an exception.

## Working rules

- Explain proposed changes first. Work on one approved slice at a time.
- The lead session plans and reviews. Implementation is delegated to subagents.
- Commits are a single short line, authored solely by Christiano Teixeira, with no co-author lines.
- Work directly on `main`. No feature branches and no pull requests for now. Never push without the user's explicit request.
- Never use `git add .`. Stage files by name.
- No stub or placeholder code, no dynamic imports, avoid `any`.
- Never store the first or last prompt or any conversation content. Provider titles are cleaned before storing.

## Codex app-server rules

- Keep `-c features.plugins=false` in the `codex app-server` arguments (`src/providers/codex/app-server.ts`). Without it Codex clones a plugin repository from GitHub, opens network connections, and leaves temporary directories in `~/.codex` on every start.
- Keep `useStateDbOnly: true` in the `thread/list` parameters (`src/providers/codex/lister.ts`). Without it `nextCursor` ends early (a listing of 47 threads stopped at 20), so the pagination is incomplete and entries would be wrongly marked missing. It also makes Codex read its state database only instead of session files.
- Errors from the client are fixed strings. Never put server error text, stderr, or a protocol line into an error, a log, or output: they can quote prompts. Never store or print `preview`, `path`, `gitInfo.originUrl`, or `gitInfo.sha`.
- Always close the client, including on failure: `withAppServer` does it. Close stdin only after the last response.
- Mirante detects `claude` and `codex` on PATH without spawning anything. Only absolute PATH entries are searched: empty and relative entries (including `.`) are skipped, so the current directory is never searched. `detectCli` returns the absolute path it found. Codex needs its program (`needsCli`), Claude does not, because the SDK reads the files. Before `list`, only listers that need their CLI are detected, and every detection runs under a 2 second timeout (a timeout or a throw counts as not found).
- The Codex client spawns exactly the absolute path that detection found (`createCodexLister` detects again at the start of every listing, so the two agree), never the bare name `codex`, with an argument array and no shell. `spawn.ts` refuses a non-absolute command. The path is used for spawning only. It is never printed, stored, or put in JSON output.
- Timing rule: the client's whole worst case must stay clearly below the provider budget (`LISTER_TIMEOUT_MS` in `src/discovery/sync.ts`, 5000 ms), or the CLI can exit and leave `codex` running. The client has `DEADLINE_MS` 3000 plus three `GRACE_MS` 300 waits (stdin close, SIGTERM, SIGKILL), exported as `WORST_CASE_MS`, and a test checks it against the budget. If you change any of these constants, keep that test green. On a deadline or protocol failure the child gets SIGTERM at once, then SIGKILL after one grace period, with no polite wait for stdin. While a child is alive a synchronous `process.once("exit")` handler SIGKILLs it, and it is removed when the child exits.
- A listing that stops early (50 page cap, a repeated cursor) returns what it read with `complete: false`. Sync still adds and refreshes those entries but never marks anything of that provider missing, and it warns with a fixed text. At most 100 items are read per page.

## Lint scope

`eslint-plugin-react-hooks` (recommended flat config, which includes the React Compiler rules such as `set-state-in-effect` and `refs`) applies to `src/tui/**` only. Elsewhere the rule misreads ordinary functions named `use`. In the TUI, derive values during render and change state in key handlers instead of syncing state in effects. `.tsx` files are linted like `.ts`, `**/*.test.tsx` is excluded from the build, and Vitest includes `src/**/*.test.tsx`.

## Launch rules

- `src/launch/spawn.ts` (`spawnNative`) is the only place that starts a native CLI. Everything else takes the spawn function by injection (`CliDeps.launchSpawn`, `LauncherDeps.spawn`).
- Start only the absolute path that detection found (the provider lister's `detect()`, under a 2 second timeout; a throw, a timeout, a missing path, or a relative path counts as not found). The path is for spawning only: never print, store, or show it.
- `spawnSync(command, args, { cwd, stdio: "inherit" })` inside Ink's `useApp().suspendTerminal`. Never an asynchronous spawn: the parent would keep reading the terminal and steal the child's keystrokes. No shell, no extra flags, no environment changes. Claude Code gets `--resume <id>`, Codex `resume <id>`.
- Validate the session ID with `nativeIdSchema` (refuses a leading `-`). Refuse with a fixed text, before suspending, when the entry is marked missing, the CLI is not found, or the project directory is missing or not a directory. Refusals and the result line never carry a path or a session ID.
- No-op SIGINT and SIGQUIT handlers are installed while the child runs and removed 50 ms after `spawnSync` returns (also when the spawn throws), so a Ctrl+C or Ctrl+\ meant for the child does not kill Mirante. An external SIGTERM or SIGHUP cannot be handled while `spawnSync` blocks the event loop: it is dispatched only after the child exits, or it ends Mirante by its default action.
- After the child ends show one fixed-format line with the exit code or signal only. Capture nothing from the child.
- Nothing may write to stdout or stderr while Ink is mounted. Sync notices for the TUI come back as data (`syncNotices`) and go to the status line.
- Never re-enable a permission bypass automatically.
- Store metadata only. Do not copy transcripts.
- No background daemons, no edits to native CLI config, no local HTTP server.
