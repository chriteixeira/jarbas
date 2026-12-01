import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createContext } from "./context.js";

describe("createContext default listers", () => {
  let directory: string;

  beforeEach(async () => { directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mirante-context-test-"))); });
  afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });

  it("look for their programs on the injected PATH, not on the real one", async () => {
    await fs.writeFile(path.join(directory, "claude"), "#!/bin/sh\n", { mode: 0o755 });
    const context = createContext(new Command(), { env: { PATH: directory }, home: directory });
    const found = await Promise.all(context.listers.map(async (lister) => [lister.provider, await lister.detect()] as const));
    // Only `claude` is in the injected PATH. Nothing is started: detection only looks at the files.
    expect(found).toEqual([
      ["claude-code", { cli: "found", path: path.join(directory, "claude") }],
      ["codex", { cli: "not-found" }],
      ["opencode", { cli: "not-found" }],
    ]);
  });
});
