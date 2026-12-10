import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SOURCE = path.dirname(fileURLToPath(import.meta.url));
const SETUP = path.join(SOURCE, "..", "test", "setup.ts");
const CHILD_PROCESS = /from\s+["'](?:node:)?child_process["']/;

/** The source modules (tests left out) under `src/` that import `node:child_process`, as paths relative to `src/` with `/`. */
async function spawnModules(): Promise<string[]> {
  const files = (await fs.readdir(SOURCE, { recursive: true })).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
  const found: string[] = [];
  for (const file of files) {
    if (CHILD_PROCESS.test(await fs.readFile(path.join(SOURCE, file), "utf8"))) found.push(file.split(path.sep).join("/"));
  }
  return found.sort();
}

/**
 * A guard for the isolation rule: every module that can start a process is replaced in `test/setup.ts`, so a test that forgets to inject
 * a fake spawn fails before a real program starts. It finds the modules by their `child_process` import; see AGENTS.md for what it misses.
 */
describe("spawn modules", () => {
  it("are each mocked in test/setup.ts", async () => {
    const setup = await fs.readFile(SETUP, "utf8");
    const modules = await spawnModules();
    expect(modules, "the scan found no spawn module: the search itself is broken").toContain("launch/spawn.ts");
    for (const module of modules) {
      const mocked = `vi.mock("../src/${module.replace(/\.tsx?$/, ".js")}"`;
      expect(setup.includes(mocked), `src/${module} imports node:child_process but test/setup.ts has no ${mocked}, ...)`).toBe(true);
    }
  });
});
