# Mirante

Session workspace for native coding-agent CLIs. It is meant to find Claude Code and Codex conversations across projects, let the user label and organise them, and open them in the real native CLI. Today it has the metadata catalog (`add`, `list`, `show`, `rename`, `archive`, `unarchive`), Claude Code and Codex discovery (`sync`, automatic sync on `list`), and the discovery config (`config`). Launching and the TUI do not exist yet. See README.md for usage.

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

TypeScript (ESM), Node 22.13 or newer, pnpm, Commander, Zod, Vitest, ESLint (flat config).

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
              codex/spawn.ts the only file that starts a real process (tests replace it)
  storage/    shared private-file read and locked atomic write, path helpers
  cli/        Commander registration: catalog commands, sync, config, shared context
bin/mirante.ts   CLI entry point
test/            shared test setup (SDK and codex spawn guards), the CLI test harness, and the fake codex child
```

## Testing rules

- Tests live next to the source file they cover (`foo.ts` and `foo.test.ts`).
- Inject dependencies for the home directory, working directory, clock, ID generator, provider listers, prompt, and terminal check. Do not read them from the environment inside tested code paths.
- Use temporary directories and fake homes only. Never write the real `~/.mirante`.
- Never read `~/.claude` or `~/.codex` in tests. `test/setup.ts` mocks the Claude SDK so that a test which forgets to inject a lister fails instead of reading the real store. It also replaces `src/providers/codex/spawn.ts`, the only module that starts a process, and fails any test that reaches it, so a real `codex` can never start. Inject a fake spawn (`test/fake-codex.ts`) and a PATH lookup instead.
- Never run `mirante sync` or `mirante list` against the real home without the user's approval. Use explicit `--catalog` and `--config` paths in a temporary directory.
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

## Safety rules for future launch code

- Spawn native CLIs with argument arrays, never shell strings.
- Validate session IDs before using them as arguments.
- Never re-enable a permission bypass automatically.
- Store metadata only. Do not copy transcripts.
- No background daemons, no edits to native CLI config, no local HTTP server.
