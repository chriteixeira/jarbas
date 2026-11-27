import { describe, expect, it } from "vitest";
import { V1, V2, errnoError, isVersion, scriptedOpencode } from "../../../test/fake-opencode.js";
import type { Reply } from "../../../test/fake-opencode.js";
import { ProviderUnsupportedError } from "../types.js";
import { UPGRADE_NOTICE, judgeVersion, requireVersionTwo } from "./version.js";

const COMMAND = "/opt/mirante-test/bin/opencode";

describe("judgeVersion", () => {
  it.each([
    ["opencode v2.4.2\n", "supported"],
    ["opencode v2.0.0", "supported"],
    ["opencode v3.1.0", "supported"],
    ["opencode v12.0.1", "supported"],
    ["opencode v2.5.0-beta.1", "supported"],
    ["1.19.6\n", "too-old"],
    ["0.9.0", "too-old"],
    ["opencode v1.9.0", "too-old"],
    ["opencode v1.19.6-rc.1", "too-old"],
    ["", "unknown"],
    ["\n", "unknown"],
    ["2.4.2", "unknown"],
    ["opencode 2.4.2", "unknown"],
    ["opencode v2.4", "unknown"],
    ["opencode v2.4.2 extra", "unknown"],
    ["opencode v2.4.2\nsecond line", "unknown"],
    ["postinstall script was not run", "unknown"],
    ["opencode2 v2.4.2", "unknown"],
  ])("reads %j as %s", (stdout, expected) => {
    expect(judgeVersion(stdout)).toBe(expected);
  });
});

describe("requireVersionTwo", () => {
  const check = (reply: Reply) => {
    const fake = scriptedOpencode(() => reply);
    return { ...fake, result: requireVersionTwo({ command: COMMAND, spawnProcess: fake.spawnProcess, graceMs: 5 }, 100) };
  };

  it("runs only --version, and passes for version 2", async () => {
    const { result, calls } = check({ stdout: V2 });
    await expect(result).resolves.toBeUndefined();
    expect(calls).toEqual([{ command: COMMAND, args: ["--version"] }]);
    expect(isVersion(calls[0]?.args ?? [])).toBe(true);
  });

  it("raises the fixed upgrade notice for a version 1", async () => {
    const failure = await check({ stdout: V1 }).result.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ProviderUnsupportedError);
    expect((failure as Error).message).toBe("OpenCode 2.0 or newer is needed");
    expect(UPGRADE_NOTICE).toBe("OpenCode 2.0 or newer is needed");
  });

  it.each([
    ["an exit code of 1 with the placeholder text", { stdout: "postinstall script was not run", code: 1 }],
    ["an exit code of 1 even with a good version line", { stdout: V2, code: 1 }],
    ["empty output", { stdout: "" }],
    ["unreadable output", { stdout: "welcome to opencode" }],
  ] as [string, Reply][])("fails with E_VERSION for %s", async (_name, reply) => {
    await expect(check(reply).result).rejects.toMatchObject({ code: "E_VERSION", message: "opencode is not version 2 or newer" });
  });

  it("fails with E_TIMEOUT when the check hangs, and with E_SPAWN when the program cannot run", async () => {
    const fake = scriptedOpencode(() => ({ hang: true }));
    await expect(requireVersionTwo({ command: COMMAND, spawnProcess: fake.spawnProcess, graceMs: 5 }, 20)).rejects.toMatchObject({ code: "E_TIMEOUT" });
    await expect(check({ error: errnoError("ENOEXEC") }).result).rejects.toMatchObject({ code: "E_SPAWN" });
  });

  it("starts nothing when no time is left", async () => {
    const fake = scriptedOpencode(() => ({ stdout: V2 }));
    await expect(requireVersionTwo({ command: COMMAND, spawnProcess: fake.spawnProcess }, 0)).rejects.toMatchObject({ code: "E_TIMEOUT" });
    expect(fake.calls).toEqual([]);
  });
});
