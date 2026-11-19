# Mirante

Session workspace for native coding-agent CLIs. It is meant to find Claude Code and Codex conversations across projects, let the user label and organise them, and open them in the real native CLI. Today it has the metadata catalog (`add`, `list`, `show`, `rename`, `archive`, `unarchive`), Claude Code discovery (`sync`, automatic sync on `list`), and the discovery config (`config`). Codex discovery is planned. Launching and the TUI do not exist yet. See README.md for usage.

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
  config/     ConfigStore: ~/.mirante/config.json (consent, sync mode, filters)
  discovery/  filters and merge (sync.ts), consent text
  providers/  one folder per native CLI; types.ts is the shared lister interface
              src/providers/claude/lister.ts is the Claude lister and the only file that imports the Claude SDK
  storage/    shared private-file read and locked atomic write, path helpers
  cli/        Commander registration: catalog commands, sync, config, shared context
bin/mirante.ts   CLI entry point
test/            shared test setup (SDK guard mock) and the CLI test harness
```

## Testing rules

- Tests live next to the source file they cover (`foo.ts` and `foo.test.ts`).
- Inject dependencies for the home directory, working directory, clock, ID generator, provider listers, prompt, and terminal check. Do not read them from the environment inside tested code paths.
- Use temporary directories and fake homes only. Never write the real `~/.mirante`.
- Never read `~/.claude` or `~/.codex` in tests. `test/setup.ts` mocks the Claude SDK so that a test which forgets to inject a lister fails instead of reading the real store.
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

## Safety rules for future launch code

- Spawn native CLIs with argument arrays, never shell strings.
- Validate session IDs before using them as arguments.
- Never re-enable a permission bypass automatically.
- Store metadata only. Do not copy transcripts.
- No background daemons, no edits to native CLI config, no local HTTP server.
