import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAST_SCRYPT, PASSWORD, SMALL_CHUNK, readBack } from "../../test/backup-fixtures.js";
import { CliHarness, NOW } from "../../test/cli-harness.js";
import { readHeader } from "../backup/frame.js";
import { verifyBackup } from "../backup/verify.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/screens/sessions/result.js";

/**
 * The Create page's operations as `jarbas tui` wires them: the real checks and write over the harness's fake home, with the same sources, clock, and
 * test parameters (`backupScrypt`, `backupChunkSize`) as `jarbas backup create`. Nothing touches the real home.
 */
describe("jarbas tui, the Create page's backup operations", () => {
  const harness = new CliHarness();
  const session = (): string => path.join(harness.home, ".claude", "projects", "-work-app", "s1.jsonl");

  beforeEach(async () => {
    await harness.setup();
    await fs.mkdir(path.dirname(session()), { recursive: true });
    await fs.writeFile(session(), "{\"cwd\":\"/work/app\"}\n");
  });
  afterEach(async () => { await harness.teardown(); });

  async function props(): Promise<TuiProps> {
    const runTui = vi.fn<(given: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
    await harness.program({ runTui, isTerminal: () => true, backupScrypt: FAST_SCRYPT, backupChunkSize: SMALL_CHUNK }).parseAsync(["node", "jarbas", "tui"]);
    const given = runTui.mock.calls[0]?.[0];
    if (!given) throw new Error("the screen was not started");
    return given;
  }

  it("passes the folder Jarbas runs in, the injected clock, and the stores a restore can put back", async () => {
    const { backupCreate } = await props();
    expect(backupCreate.cwd).toBe(harness.project);
    expect(backupCreate.now().toISOString()).toBe(NOW);
    expect(backupCreate.restorable).toEqual(["Claude Code"]);
  });

  it("checks with the real sources under the injected home: a file inside a store, one that exists, and a missing folder are refused", async () => {
    const { backupCreate } = await props();
    const file = path.join(harness.project, "b.jbk");
    expect(await backupCreate.check(file)).toBeUndefined();
    expect(await backupCreate.check(path.join(harness.home, ".claude", "b.jbk"))).toEqual({ code: "inside-source" });
    expect(await backupCreate.check(session())).toEqual({ code: "exists" });
    expect(await backupCreate.check(path.join(harness.project, "missing", "b.jbk"))).toEqual({ code: "no-folder" });
  });

  it("writes a real backup of the harness home that verifies, with the test parameters and the clock, and answers a stop with nothing written", async () => {
    const { backupCreate } = await props();
    const file = path.join(harness.project, "b.jbk");
    const result = await backupCreate.create(file, PASSWORD, new AbortController().signal);
    if (!result.ok) throw new Error(result.failure.code);
    expect(result.summary.sources.map((source) => [source.label, source.files])).toEqual([["Claude Code", 1], ["Codex", 0], ["OpenCode", 0], ["Jarbas", 0]]);
    const verified = await verifyBackup(file, PASSWORD);
    expect(verified).toEqual({ ok: true, summary: result.summary });
    const handle = await fs.open(file, "r");
    try {
      expect((await readHeader(handle)).chunkSize).toBe(SMALL_CHUNK);
      expect((await readHeader(handle)).scrypt).toEqual(FAST_SCRYPT);
    } finally {
      await handle.close();
    }
    expect((await readBack(file)).manifest?.createdAt).toBe(NOW);
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    const stopped = new AbortController();
    stopped.abort();
    const other = path.join(harness.project, "c.jbk");
    expect(await backupCreate.create(other, PASSWORD, stopped.signal)).toEqual({ ok: false, failure: { code: "interrupted" } });
    expect(await fs.readdir(harness.project)).not.toContain("c.jbk.partial");
    expect(await fs.readdir(harness.project)).not.toContain("c.jbk");
  });
});
