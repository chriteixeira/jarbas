import { describe, expect, it, vi } from "vitest";
import { ACCOUNT_JUNK, accountServer, fakeSpawn } from "../../../test/fake-codex.js";
import { DETECT_TIMEOUT_MS } from "../../providers/cli-detect.js";
import { WORST_CASE_MS } from "../../providers/codex/app-server.js";
import type { SpawnFn } from "../../providers/codex/app-server.js";
import type { CliDetection, SessionLister } from "../../providers/types.js";
import { ACCOUNT_FAILED, ACCOUNT_READ_TIMEOUT_MS, readAccount } from "./account-read.js";

const CODEX = "/opt/jarbas-test/bin/codex";
const codexLister = (detect: () => Promise<CliDetection>): SessionLister => ({ provider: "codex", needsCli: true, detect, list: async () => ({ sessions: [], skipped: 0 }) });
const found = codexLister(async () => ({ cli: "found", path: CODEX }));
const neverSpawn = (): { spawnProcess: SpawnFn; calls: unknown[] } => {
  const calls: unknown[] = [];
  return { calls, spawnProcess: (command, args) => { calls.push({ command, args }); throw new Error("must not start"); } };
};

describe("readAccount", () => {
  it("returns the whitelisted account of the program detection found", async () => {
    const child = accountServer();
    const spawn = fakeSpawn(child);
    const result = await readAccount({ lister: found, detectTimeoutMs: 50, spawnProcess: spawn.spawnProcess }, new AbortController().signal);
    expect(result).toMatchObject({ outcome: "read", account: { type: "chatgpt", email: "name@example.com" } });
    expect(JSON.stringify(result)).not.toContain(ACCOUNT_JUNK);
    expect(spawn.calls).toEqual([{ command: CODEX, args: ["app-server", "-c", "features.plugins=false"] }]);
  });

  it.each<[string, SessionLister | undefined]>([
    ["no Codex lister", undefined],
    ["Codex not found", codexLister(async () => ({ cli: "not-found" }))],
    ["a relative path", codexLister(async () => ({ cli: "found", path: "bin/codex" }))],
    ["a detection that throws", codexLister(async () => { throw new Error(`${CODEX} broke`); })],
  ])("fails, starting nothing, with %s", async (_name, lister) => {
    const spawn = neverSpawn();
    expect(await readAccount({ lister, detectTimeoutMs: 50, spawnProcess: spawn.spawnProcess }, new AbortController().signal)).toEqual(ACCOUNT_FAILED);
    expect(spawn.calls).toEqual([]);
  });

  it("starts nothing when the page was left while detection ran", async () => {
    const controller = new AbortController();
    const spawn = neverSpawn();
    const lister = codexLister(async () => { controller.abort(); return { cli: "found", path: CODEX }; });
    expect(await readAccount({ lister, detectTimeoutMs: 50, spawnProcess: spawn.spawnProcess }, controller.signal)).toEqual(ACCOUNT_FAILED);
    expect(spawn.calls).toEqual([]);
  });

  it("turns every failure into the same `failed`, with no reason and no text", async () => {
    const child = accountServer({ error: { code: -32000, message: `${ACCOUNT_JUNK} not logged in` } });
    const result = await readAccount({ lister: found, detectTimeoutMs: 50, spawnProcess: fakeSpawn(child).spawnProcess }, new AbortController().signal);
    expect(result).toEqual({ outcome: "failed" });
    const throwing = vi.fn<SpawnFn>(() => { throw Object.assign(new Error(`spawn ${CODEX} ENOENT`), { code: "ENOENT" }); });
    expect(await readAccount({ lister: found, detectTimeoutMs: 50, spawnProcess: throwing }, new AbortController().signal)).toEqual({ outcome: "failed" });
  });

  it("stops the child when the signal is aborted during the conversation", async () => {
    const child = accountServer(undefined, "none");
    const controller = new AbortController();
    const pending = readAccount({ lister: found, detectTimeoutMs: 50, spawnProcess: fakeSpawn(child).spawnProcess }, controller.signal);
    await vi.waitFor(() => { expect(child.received.map((message) => message.method)).toContain("account/rateLimits/read"); });
    controller.abort();
    expect(await pending).toEqual(ACCOUNT_FAILED);
    expect(child.signals[0]).toBe("SIGTERM");
  });

  it("allows detection and the client's whole worst case before its own bound ends the read", () => {
    expect(ACCOUNT_READ_TIMEOUT_MS).toBeGreaterThan(DETECT_TIMEOUT_MS + WORST_CASE_MS);
  });
});
