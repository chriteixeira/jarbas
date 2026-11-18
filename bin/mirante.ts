#!/usr/bin/env node
import { createProgram } from "../src/cli/program.js";

const program = createProgram();

// Bare `mirante` prints help and exits 0. The root command has no action so that
// `mirante bogus` is reported as an unknown command.
if (process.argv.length <= 2) program.help();

program.parseAsync(process.argv).catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  process.stderr.write(`ERROR: ${msg}\n`);
  process.exit(1);
});
