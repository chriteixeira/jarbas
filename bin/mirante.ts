#!/usr/bin/env node
import { stdioIsTerminal } from "../src/cli/context.js";
import { createProgram, entryArgs } from "../src/cli/program.js";

/**
 * Exits with the recorded exit code once stdout and stderr have flushed. The explicit exit is needed
 * because an abandoned provider listing can keep the event loop alive. Calling process.exit() right
 * away could cut off output that is still queued on a pipe, which would truncate piped `--json`.
 * Writes to one stream complete in order, so the callback of an empty write runs only after
 * everything written before it has been handed to the operating system.
 */
function exitAfterFlush(): void {
  const code = process.exitCode ?? 0;
  process.stdout.write("", () => {
    process.stderr.write("", () => process.exit(code));
  });
}

const program = createProgram();

// Without a command, a terminal opens the TUI and anything else prints help and exits 0. The root
// command has no action so that `mirante bogus` is reported as an unknown command.
const args = entryArgs(process.argv.slice(2), stdioIsTerminal());
if (args === undefined) program.help();

program.parseAsync(args, { from: "user" }).then(exitAfterFlush, (e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  process.stderr.write(`ERROR: ${msg}\n`);
  process.exitCode = 1;
  exitAfterFlush();
});
