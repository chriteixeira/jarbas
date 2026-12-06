import { describe, expect, it } from "vitest";
import { entry } from "../../test/tui-fixtures.js";
import { REFUSALS, resumeCommand } from "./command.js";

const CLAUDE = "/opt/jarbas-test/bin/claude";
const CODEX = "/opt/jarbas-test/bin/codex";
const OPENCODE = "/opt/jarbas-test/bin/opencode";

describe("resumeCommand", () => {
  it("builds `--resume <id>` for a Claude Code session", () => {
    const command = resumeCommand(entry({ provider: "claude-code", nativeSessionId: "5b9c3a1e-2f4d-4c6b-9a8e-1d2c3b4a5f60" }), CLAUDE);
    expect(command).toEqual({ command: CLAUDE, args: ["--resume", "5b9c3a1e-2f4d-4c6b-9a8e-1d2c3b4a5f60"], cwd: "/work/app" });
  });

  it("builds `resume <id>` for a Codex session", () => {
    const command = resumeCommand(entry({ provider: "codex", nativeSessionId: "019a1b2c-3d4e-7f00-8a00-0123456789ab" }), CODEX);
    expect(command).toEqual({ command: CODEX, args: ["resume", "019a1b2c-3d4e-7f00-8a00-0123456789ab"], cwd: "/work/app" });
  });

  it("builds `--session <id> --standalone` for an OpenCode session, in the session's folder", () => {
    const command = resumeCommand(entry({ provider: "opencode", nativeSessionId: "ses_de637c6f4ffehpeMi4sI54ZC4O", projectPath: "/work/shop" }), OPENCODE);
    expect(command).toEqual({ command: OPENCODE, args: ["--session", "ses_de637c6f4ffehpeMi4sI54ZC4O", "--standalone"], cwd: "/work/shop" });
  });

  it("refuses an OpenCode session that is marked missing, has a bad ID, or a relative program", () => {
    expect(() => resumeCommand(entry({ provider: "opencode", missing: true }), OPENCODE)).toThrow(REFUSALS.missing);
    expect(() => resumeCommand(entry({ provider: "opencode", nativeSessionId: "--standalone" }), OPENCODE)).toThrow(REFUSALS.invalidId);
    expect(() => resumeCommand(entry({ provider: "opencode" }), "opencode")).toThrow(REFUSALS.notAbsolute);
  });

  it("starts in the session's project folder", () => {
    expect(resumeCommand(entry({ projectPath: "/work/shop" }), CLAUDE).cwd).toBe("/work/shop");
  });

  it("refuses an ID that the catalog keeps but that does not have its provider's shape, for every provider", () => {
    expect(() => resumeCommand(entry({ nativeSessionId: "a b;$(x)" }), CLAUDE)).toThrow(REFUSALS.invalidId);
    expect(() => resumeCommand(entry({ provider: "codex", nativeSessionId: "ses_abc" }), CODEX)).toThrow(REFUSALS.invalidId);
    expect(() => resumeCommand(entry({ provider: "opencode", nativeSessionId: "ses_a/../b" }), OPENCODE)).toThrow(REFUSALS.invalidId);
  });

  it.each(["claude", "./claude", "bin/claude", ""])("refuses the program path %j that is not absolute", (cliPath) => {
    expect(() => resumeCommand(entry(), cliPath)).toThrow(REFUSALS.notAbsolute);
  });

  it.each(["-x", "--dangerously-skip-permissions", " padded", "bad\u001Bid", ""])("refuses the session ID %j", (id) => {
    expect(() => resumeCommand(entry({ nativeSessionId: id }), CLAUDE)).toThrow(REFUSALS.invalidId);
  });

  it("refuses a session that is marked missing", () => {
    expect(() => resumeCommand(entry({ missing: true }), CLAUDE)).toThrow(REFUSALS.missing);
  });

  it("keeps the session ID and the paths out of the error text", () => {
    const failures = [
      () => resumeCommand(entry({ nativeSessionId: "-secret-id", projectPath: "/work/private-project" }), CLAUDE),
      () => resumeCommand(entry({ nativeSessionId: "secret-id", projectPath: "/work/private-project" }), "relative/claude"),
      () => resumeCommand(entry({ nativeSessionId: "secret-id", projectPath: "/work/private-project", missing: true }), CLAUDE),
    ];
    for (const failure of failures) {
      const message = (() => { try { failure(); return ""; } catch (error) { return (error as Error).message; } })();
      expect(message).not.toBe("");
      expect(message).not.toContain("secret-id");
      expect(message).not.toContain("private-project");
      expect(message).not.toContain("claude");
    }
  });
});
