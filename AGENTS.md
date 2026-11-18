# Mirante

Session workspace for native coding-agent CLIs. It will find Claude Code and Codex conversations across projects, let the user label and organise them, and open them in the real native CLI. Today only the manual metadata catalog exists (`add`, `list`, `show`, `rename`, `archive`, `unarchive`). See README.md for usage.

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

## Stack

TypeScript (ESM), Node 22.13 or newer, pnpm, Commander, Zod, Vitest, ESLint (flat config).

## Module layout

```
src/
  catalog/   SessionCatalog: metadata store, validation, locking, atomic writes
  cli/       Commander registration for the catalog commands
bin/mirante.ts   CLI entry point
test/            shared test setup
```

## Testing rules

- Tests live next to the source file they cover (`foo.ts` and `foo.test.ts`).
- Inject dependencies for the home directory, working directory, clock, and ID generator. Do not read them from the environment inside tested code paths.
- Use temporary directories and fake homes only. Never write the real `~/.mirante`.
- Never read `~/.claude` or `~/.codex` in tests.
- No provider or LLM calls in automated tests. Live checks are manual only.
- Every bug fix needs a regression test that fails before the fix.

## Documentation location

Keep plans, designs, reviews, and progress notes in the maintainer's private notes, not in this repository.

`README.md` holds usage and setup. `AGENTS.md` holds agent instructions. Do not add planning or review artifacts to the repository unless the user explicitly asks for an exception.

## Working rules

- Explain proposed changes first. Work on one approved slice at a time.
- The lead session plans and reviews. Implementation is delegated to subagents.
- Commits are a single short line, authored solely by Christiano Teixeira, with no co-author lines.
- Never push to `main` directly. Use feature branches.
- Never use `git add .`. Stage files by name.
- No stub or placeholder code, no dynamic imports, avoid `any`.

## Safety rules for future launch code

- Spawn native CLIs with argument arrays, never shell strings.
- Validate session IDs before using them as arguments.
- Never re-enable a permission bypass automatically.
- Store metadata only. Do not copy transcripts.
- No background daemons, no edits to native CLI config, no local HTTP server.
