import { describe, expect, it, vi } from "vitest";
import type { CliDetection } from "../providers/types.js";
import type { ResumeCommand } from "./command.js";
import { TMUX_TEXTS, createTmuxOpener, detectTmux, escArg, escDir, insideTmux, tmuxArgv, tmuxAvailability } from "./tmux.js";
import type { TmuxEnv } from "./tmux.js";

const TMUX_PATH = "/opt/mirante-test/bin/tmux";
const CLAUDE = "/opt/mirante-test/bin/claude";
const CODEX = "/opt/mirante-test/bin/codex";
const INSIDE: TmuxEnv = { TMUX: "/private/tmp/tmux-501/default,123,0", TMUX_PANE: "%7" };
const FOUND: CliDetection = { cli: "found", path: TMUX_PATH };
const NOT_FOUND: CliDetection = { cli: "not-found" };
const TMUX = { tmuxPath: TMUX_PATH, pane: "%7" };

describe("insideTmux", () => {
  it.each<[string, TmuxEnv, boolean]>([
    ["TMUX and a pane ID", INSIDE, true],
    ["a large pane ID", { TMUX: "x", TMUX_PANE: "%1234567" }, true],
    ["no TMUX", { TMUX_PANE: "%7" }, false],
    ["an empty TMUX", { TMUX: "", TMUX_PANE: "%7" }, false],
    ["no TMUX_PANE", { TMUX: "x" }, false],
    ["an empty TMUX_PANE", { TMUX: "x", TMUX_PANE: "" }, false],
    ["a pane ID without the percent sign", { TMUX: "x", TMUX_PANE: "7" }, false],
    ["a pane ID with no digits", { TMUX: "x", TMUX_PANE: "%" }, false],
    ["a pane ID with letters", { TMUX: "x", TMUX_PANE: "%7a" }, false],
    ["a pane ID with a trailing newline", { TMUX: "x", TMUX_PANE: "%7\n" }, false],
    ["a pane ID with a leading space", { TMUX: "x", TMUX_PANE: " %7" }, false],
    ["a negative pane ID", { TMUX: "x", TMUX_PANE: "%-7" }, false],
    ["a pane ID with a non-ASCII digit", { TMUX: "x", TMUX_PANE: "%٧" }, false],
    ["a pane name that looks like an option", { TMUX: "x", TMUX_PANE: "-t" }, false],
    ["nothing set", {}, false],
  ])("is %s: %s", (_label, env, expected) => {
    expect(insideTmux(env)).toBe(expected);
  });
});

describe("tmuxAvailability", () => {
  it("is available with the detected path and the pane when inside tmux and tmux is found", () => {
    expect(tmuxAvailability(INSIDE, FOUND)).toEqual({ available: true, tmuxPath: TMUX_PATH, pane: "%7" });
  });

  it.each<[string, TmuxEnv, CliDetection]>([
    ["TMUX is not set, tmux found", { TMUX_PANE: "%7" }, FOUND],
    ["TMUX is empty, tmux found", { TMUX: "", TMUX_PANE: "%7" }, FOUND],
    ["TMUX_PANE is missing, tmux found", { TMUX: "x" }, FOUND],
    ["TMUX_PANE is malformed, tmux found", { TMUX: "x", TMUX_PANE: "7" }, FOUND],
    ["not inside tmux and tmux not found", {}, NOT_FOUND],
    ["TMUX is empty and tmux not found", { TMUX: "", TMUX_PANE: "%7" }, NOT_FOUND],
  ])("says it is not inside tmux when %s", (_label, env, detection) => {
    expect(tmuxAvailability(env, detection)).toEqual({ available: false, reason: "not inside tmux" });
  });

  it.each<[string, CliDetection]>([
    ["not found", NOT_FOUND],
    ["found without a path", { cli: "found" }],
    ["found with a relative path", { cli: "found", path: "bin/tmux" }],
    ["found with a bare name", { cli: "found", path: "tmux" }],
    ["found with an empty path", { cli: "found", path: "" }],
    ["not found, with a path", { cli: "not-found", path: TMUX_PATH }],
  ])("says tmux was not found when inside tmux and detection is %s", (_label, detection) => {
    expect(tmuxAvailability(INSIDE, detection)).toEqual({ available: false, reason: "tmux not found" });
  });
});

describe("detectTmux", () => {
  it("runs the detection only when the environment says inside tmux", async () => {
    const detect = vi.fn(async () => FOUND);
    expect(await detectTmux({}, detect, 50)).toEqual({ available: false, reason: "not inside tmux" });
    expect(await detectTmux({ TMUX: "x", TMUX_PANE: "7" }, detect, 50)).toEqual({ available: false, reason: "not inside tmux" });
    expect(detect).not.toHaveBeenCalled();
    expect(await detectTmux(INSIDE, detect, 50)).toEqual({ available: true, tmuxPath: TMUX_PATH, pane: "%7" });
    expect(detect).toHaveBeenCalledOnce();
  });

  it("counts a throw as not found", async () => {
    expect(await detectTmux(INSIDE, async () => { throw new Error("boom"); }, 50)).toEqual({ available: false, reason: "tmux not found" });
  });

  it("counts a detection that is too slow as not found", async () => {
    const slow = (): Promise<CliDetection> => new Promise(() => undefined);
    expect(await detectTmux(INSIDE, slow, 10)).toEqual({ available: false, reason: "tmux not found" });
  });
});

describe("escArg", () => {
  it.each<[string, string, string]>([
    ["a trailing semicolon", "abc;", "abc\\;"],
    ["a lone semicolon", ";", "\\;"],
    ["a trailing semicolon after a space", "a b ;", "a b \\;"],
    ["a trailing semicolon after a backslash", "abc\\;", "abc\\\\;"],
    ["two trailing semicolons, only the last", "a;;", "a;\\;"],
    ["a semicolon in the middle", "a;b", "a;b"],
    ["a leading semicolon", ";a", ";a"],
    ["nothing to escape", "--resume", "--resume"],
    ["an empty string", "", ""],
    ["spaces, quotes, and a dollar sign", "a b \"c\" 'd' $HOME", "a b \"c\" 'd' $HOME"],
    ["a trailing backslash", "abc\\", "abc\\"],
    ["a hash", "a#b", "a#b"],
    ["non-ASCII text with a trailing semicolon", "café 日本;", "café 日本\\;"],
  ])("handles %s", (_label, input, expected) => {
    expect(escArg(input)).toBe(expected);
  });
});

describe("escDir", () => {
  it.each<[string, string, string]>([
    ["a plain folder", "/work/app", "/work/app"],
    ["a hash", "/work/a#b", "/work/a##b"],
    ["a format", "/work/#{host}", "/work/##{host}"],
    ["a command format", "/work/#(id)", "/work/##(id)"],
    ["a double hash", "/work/a##b", "/work/a####b"],
    ["a trailing semicolon", "/work/a;", "/work/a\\;"],
    ["a hash and a trailing semicolon", "/work/#;", "/work/##\\;"],
    ["spaces, quotes, a dollar sign, and a backslash", "/work/my \"app\" 'x' $HOME \\n", "/work/my \"app\" 'x' $HOME \\n"],
    ["non-ASCII text", "/work/café/日本", "/work/café/日本"],
  ])("handles %s", (_label, input, expected) => {
    expect(escDir(input)).toBe(expected);
  });
});

const claude = (overrides: Partial<ResumeCommand> = {}): ResumeCommand => ({ command: CLAUDE, args: ["--resume", "abc-123"], cwd: "/work/app", ...overrides });
const codex = (overrides: Partial<ResumeCommand> = {}): ResumeCommand => ({ command: CODEX, args: ["resume", "019a"], cwd: "/work/shop", ...overrides });

describe("tmuxArgv", () => {
  it("builds the new window command for Claude Code", () => {
    expect(tmuxArgv("window", TMUX, claude())).toEqual([
      TMUX_PATH, "new-window", "-n", "mirante", "-c", "/work/app", "--", CLAUDE, "--resume", "abc-123",
    ]);
  });

  it("builds the new window command for Codex", () => {
    expect(tmuxArgv("window", TMUX, codex())).toEqual([
      TMUX_PATH, "new-window", "-n", "mirante", "-c", "/work/shop", "--", CODEX, "resume", "019a",
    ]);
  });

  it("builds the split command for Claude Code, side by side", () => {
    expect(tmuxArgv("split", TMUX, claude())).toEqual([
      TMUX_PATH, "split-window", "-h", "-t", "%7", "-c", "/work/app", "--", CLAUDE, "--resume", "abc-123",
    ]);
  });

  it("builds the split command for Codex", () => {
    expect(tmuxArgv("split", TMUX, codex())).toEqual([
      TMUX_PATH, "split-window", "-h", "-t", "%7", "-c", "/work/shop", "--", CODEX, "resume", "019a",
    ]);
  });

  it("never passes -d, so the user lands in the new window or pane", () => {
    expect(tmuxArgv("window", TMUX, claude())).not.toContain("-d");
    expect(tmuxArgv("split", TMUX, claude())).not.toContain("-d");
  });

  it("targets the pane it is given for a split, and gives a new window no target (tmux refuses a pane there)", () => {
    expect(tmuxArgv("split", { ...TMUX, pane: "%42" }, claude()).slice(3, 5)).toEqual(["-t", "%42"]);
    expect(tmuxArgv("window", { ...TMUX, pane: "%42" }, claude())).not.toContain("-t");
    expect(tmuxArgv("window", { ...TMUX, pane: "%42" }, claude())).not.toContain("%42");
  });

  it.each<[string, string, string]>([
    ["a space", "/work/my app", "/work/my app"],
    ["a double quote", "/work/my \"app\"", "/work/my \"app\""],
    ["a single quote", "/work/it's", "/work/it's"],
    ["a dollar sign", "/work/$HOME", "/work/$HOME"],
    ["a backslash", "/work/a\\b", "/work/a\\b"],
    ["a hash", "/work/a#b", "/work/a##b"],
    ["a format", "/work/#{host}", "/work/##{host}"],
    ["a trailing semicolon", "/work/a;", "/work/a\\;"],
    ["non-ASCII text", "/work/café 日本", "/work/café 日本"],
  ])("escapes the folder with %s only for the -c value", (_label, cwd, escaped) => {
    for (const mode of ["window", "split"] as const) {
      const argv = tmuxArgv(mode, TMUX, claude({ cwd }));
      expect(argv[argv.indexOf("-c") + 1]).toBe(escaped);
      expect(argv.slice(argv.indexOf("--"))).toEqual(["--", CLAUDE, "--resume", "abc-123"]);
    }
  });

  it("applies the semicolon rule to the program path and to every argument, and leaves the other characters alone", () => {
    const argv = tmuxArgv("window", TMUX, { command: "/opt/my tools/claude;", args: ["--resume", "a b\"c'$d\\e#f#{g}é;"], cwd: "/work/app" });
    expect(argv.slice(argv.indexOf("--"))).toEqual(["--", "/opt/my tools/claude\\;", "--resume", "a b\"c'$d\\e#f#{g}é\\;"]);
  });

  it("does not escape the program arguments' hashes: only the -c value is format-expanded", () => {
    const argv = tmuxArgv("split", TMUX, claude({ args: ["--resume", "a#b"] }));
    expect(argv.at(-1)).toBe("a#b");
  });

  it("refuses a program with no argument after it, because tmux would then use a shell", () => {
    expect(() => tmuxArgv("window", TMUX, claude({ args: [] }))).toThrow("at least one argument");
    expect(() => tmuxArgv("split", TMUX, codex({ args: [] }))).toThrow("at least one argument");
  });

  it("does not change the command it is given", () => {
    const command = claude({ cwd: "/work/a#b;", args: ["--resume", "x;"] });
    tmuxArgv("window", TMUX, command);
    expect(command).toEqual({ command: CLAUDE, args: ["--resume", "x;"], cwd: "/work/a#b;" });
  });
});

describe("createTmuxOpener", () => {
  const READY = tmuxAvailability(INSIDE, FOUND);

  it.each([["window"], ["split"]] as const)("passes the exact array to the spawn and reports the new %s", async (mode) => {
    const spawn = vi.fn(async () => true);
    expect(await createTmuxOpener(READY, spawn)(claude(), mode)).toBe(`Opened in a new tmux ${mode}.`);
    expect(spawn).toHaveBeenCalledExactlyOnceWith(tmuxArgv(mode, TMUX, claude()));
  });

  it.each([["window"], ["split"]] as const)("gives one fixed text when tmux fails on the %s, with nothing of the failure in it", async (mode) => {
    const text = `Cannot open in tmux: the new ${mode} could not be created.`;
    expect(await createTmuxOpener(READY, async () => false)(claude(), mode)).toBe(text);
    expect(await createTmuxOpener(READY, async () => { throw new Error(`no server at ${CLAUDE} abc-123`); })(claude(), mode)).toBe(text);
    expect(TMUX_TEXTS.failed(mode)).toBe(text);
  });

  it("gives the failure text and starts nothing when there is no argument after the program", async () => {
    const spawn = vi.fn(async () => true);
    expect(await createTmuxOpener(READY, spawn)(claude({ args: [] }), "window")).toBe("Cannot open in tmux: the new window could not be created.");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("starts nothing when tmux is not available", async () => {
    const spawn = vi.fn(async () => true);
    expect(await createTmuxOpener(tmuxAvailability({}, NOT_FOUND), spawn)(claude(), "split")).toBe("Cannot open in tmux: the new split could not be created.");
    expect(spawn).not.toHaveBeenCalled();
  });
});
