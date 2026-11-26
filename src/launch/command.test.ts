import { describe, expect, it } from "vitest";
import { entry } from "../../test/tui-fixtures.js";
import { REFUSALS, resumeCommand } from "./command.js";

const CLAUDE = "/opt/mirante-test/bin/claude";
const CODEX = "/opt/mirante-test/bin/codex";

describe("resumeCommand", () => {
  it("builds `--resume <id>` for a Claude Code session", () => {
    const command = resumeCommand(entry({ provider: "claude-code", nativeSessionId: "abc-123" }), CLAUDE);
    expect(command).toEqual({ command: CLAUDE, args: ["--resume", "abc-123"], cwd: "/work/app" });
  });

  it("builds `resume <id>` for a Codex session", () => {
    const command = resumeCommand(entry({ provider: "codex", nativeSessionId: "019a-thread" }), CODEX);
    expect(command).toEqual({ command: CODEX, args: ["resume", "019a-thread"], cwd: "/work/app" });
  });

  it("starts in the session's project folder", () => {
    expect(resumeCommand(entry({ projectPath: "/work/shop" }), CLAUDE).cwd).toBe("/work/shop");
  });

  it("passes an ID with spaces or shell characters as one argument, untouched", () => {
    expect(resumeCommand(entry({ nativeSessionId: "a b;$(x)" }), CLAUDE).args).toEqual(["--resume", "a b;$(x)"]);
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
