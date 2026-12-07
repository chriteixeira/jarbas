# Demo recording

This folder builds the demo GIF for the main README (`docs/demo.gif`).

- `setup.mjs` creates a fake home in `demo/.home` with invented sessions, MCP servers, skills and two fake CLIs.
- `run.sh` starts Jarbas inside that fake home with a scrubbed environment. It never reads your real data or starts a real CLI.
- `demo.tape` is the VHS script that records the walk-through.

To regenerate the GIF: `corepack pnpm build && vhs demo/demo.tape`
