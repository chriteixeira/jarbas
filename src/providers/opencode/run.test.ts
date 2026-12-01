import { describe, expect, it } from "vitest";
import { errnoError, scriptedOpencode } from "../../../test/fake-opencode.js";
import type { Reply } from "../../../test/fake-opencode.js";
import { LISTER_TIMEOUT_MS } from "../../discovery/sync.js";
import { EXISTS_TIMEOUT_MS } from "../../launch/open.js";
import { ProviderUnavailableError } from "../types.js";
import { EXISTS_WORST_CASE_MS } from "./exists.js";
import { WORST_CASE_MS } from "./lister.js";
import { GRACE_MS, OpencodeError, runOpencode } from "./run.js";
import type { RunOptions } from "./run.js";

const COMMAND = "/opt/mirante-test/bin/opencode";
const ARGS = ["api", "session.list", "--standalone"];

function run(reply: Reply, overrides: Partial<RunOptions> = {}) {
  const fake = scriptedOpencode(() => reply);
  const result = runOpencode({ command: COMMAND, deadlineMs: 1000, spawnProcess: fake.spawnProcess, processHook: { once: () => undefined, off: () => undefined }, ...overrides }, ARGS);
  return { ...fake, result };
}

describe("runOpencode", () => {
  it("runs the command through the shared runner and returns the exit code and stdout", async () => {
    const { result, calls } = run({ stdout: '{"data":[]}', code: 1 });
    expect(await result).toEqual({ code: 1, stdout: '{"data":[]}' });
    expect(calls).toEqual([{ command: COMMAND, args: ARGS }]);
  });

  it.each([
    ["a deadline that passes", { hang: true }, { deadlineMs: 10, graceMs: 5 }, "E_TIMEOUT", "opencode did not answer in time"],
    ["stdout past the cap", { stdout: "x".repeat(101), hang: true }, { maxOutputBytes: 100, graceMs: 5 }, "E_PROTOCOL", "opencode sent an unusable reply"],
    ["a placeholder script that cannot be executed", { throws: errnoError("ENOEXEC") }, {}, "E_SPAWN", "opencode could not be started"],
    ["an error event of a start that failed", { error: errnoError("EACCES") }, {}, "E_SPAWN", "opencode could not be started"],
    ["a signal that is already aborted", { stdout: "{}" }, { signal: AbortSignal.abort() }, "E_ABORTED", "opencode run was cancelled"],
  ] as [string, Reply, Partial<RunOptions>, string, string][])("fails with the OpencodeError of the same code for %s, without the path", async (_name, reply, overrides, code, message) => {
    const failure = await run(reply, overrides).result.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(OpencodeError);
    expect(failure).toMatchObject({ name: "OpencodeError", code, message });
    expect((failure as Error).message).not.toContain(COMMAND);
  });

  it.each([
    ["a spawn that throws ENOENT", { throws: errnoError("ENOENT") }],
    ["an asynchronous ENOENT error", { error: errnoError("ENOENT") }],
  ] as [string, Reply][])("says the program is not installed, not an OpencodeError, for %s", async (_name, reply) => {
    const failure = await run(reply).result.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ProviderUnavailableError);
    expect(failure).not.toBeInstanceOf(OpencodeError);
  });

  it("keeps the fixed text of every code, the two that only the listing and the version gate raise included", () => {
    const texts = {
      E_SPAWN: "opencode could not be started", E_VERSION: "opencode is not version 2 or newer", E_EXIT: "opencode exited with an error",
      E_TIMEOUT: "opencode did not answer in time", E_PROTOCOL: "opencode sent an unusable reply", E_ABORTED: "opencode run was cancelled",
    } as const;
    for (const [code, text] of Object.entries(texts)) expect(new OpencodeError(code as keyof typeof texts).message, code).toBe(text);
  });
});

describe("timing", () => {
  it("keeps the listing worst case below the provider budget", () => {
    expect(GRACE_MS).toBe(300);
    expect(WORST_CASE_MS).toBe(3600);
    expect(WORST_CASE_MS).toBeLessThan(LISTER_TIMEOUT_MS);
  });

  it("keeps the exists check worst case below the time the opener waits for it", () => {
    expect(EXISTS_WORST_CASE_MS).toBeLessThan(EXISTS_TIMEOUT_MS);
  });
});
