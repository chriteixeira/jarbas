import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn(() => ({ marker: "child" })) }));

const CODEX = "/opt/mirante-test/bin/codex";

describe("spawnCodex", () => {
  beforeEach(() => { vi.mocked(spawn).mockClear(); vi.stubEnv("HOME", "/opt/mirante-test/home"); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("runs the absolute command directly with an argument array and piped stdio, never through a shell", async () => {
    const { spawnCodex } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    const child = spawnCodex(CODEX, ["app-server", "-c", "features.plugins=false"]);
    expect(child).toEqual({ marker: "child" });
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(CODEX, ["app-server", "-c", "features.plugins=false"], { stdio: ["pipe", "pipe", "pipe"], cwd: "/opt/mirante-test/home" });
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
  });

  it("starts in the home directory, not in the directory Mirante runs from, and keeps plugins off", async () => {
    const { spawnCodex } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    const { ARGS } = await vi.importActual<typeof import("./app-server.js")>("./app-server.js");
    spawnCodex(CODEX, ARGS);
    const options = vi.mocked(spawn).mock.calls[0]?.[2];
    expect(options).toMatchObject({ cwd: "/opt/mirante-test/home" });
    expect(options?.cwd).not.toBe(process.cwd());
    expect(vi.mocked(spawn).mock.calls[0]?.[1]).toEqual(["app-server", "-c", "features.plugins=false"]);
  });

  it.each(["codex", "./codex", "bin/codex", ""])("refuses the non-absolute command %j and starts nothing", async (command) => {
    const { spawnCodex } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    expect(() => spawnCodex(command, ["app-server"])).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});
