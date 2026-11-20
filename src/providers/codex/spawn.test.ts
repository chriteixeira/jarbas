import { spawn } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn(() => ({ marker: "child" })) }));

const CODEX = "/opt/mirante-test/bin/codex";

describe("spawnCodex", () => {
  beforeEach(() => { vi.mocked(spawn).mockClear(); });

  it("runs the absolute command directly with an argument array and piped stdio, never through a shell", async () => {
    const { spawnCodex } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    const child = spawnCodex(CODEX, ["app-server", "-c", "features.plugins=false"]);
    expect(child).toEqual({ marker: "child" });
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(CODEX, ["app-server", "-c", "features.plugins=false"], { stdio: ["pipe", "pipe", "pipe"] });
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
  });

  it.each(["codex", "./codex", "bin/codex", ""])("refuses the non-absolute command %j and starts nothing", async (command) => {
    const { spawnCodex } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    expect(() => spawnCodex(command, ["app-server"])).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});
