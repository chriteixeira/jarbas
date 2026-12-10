import { describe, expect, it, vi } from "vitest";
import { ITERM_SCRIPT, ITERM_SELECT_SCRIPT, ITERM_TEXTS, OSASCRIPT_PATH, createItermOpener, itermAvailability, itermSelectArgs, itermSessionId, osascriptArgv, parseItermSelect } from "./iterm.js";
import type { ItermEnvironment, OsascriptOutcome, OsascriptSpawn } from "./iterm.js";
import { PAYLOAD_MAX_HEX, decodePayload } from "./native-payload.js";
import type { NativeRequest } from "./native-payload.js";
import { COMMAND_TEXT } from "./self-command.js";

const WORDS = ["/opt/jarbas-test/node/bin/node", "/opt/jarbas-test/repo/dist/bin/jarbas.js"];
const REQUEST: NativeRequest = { cwd: "/work/my \"app\" $HOME", provider: "claude-code", id: "0a1fa000-0000-4000-8000-000000000001", cliPath: "/opt/jarbas-test/bin/claude" };

describe("itermAvailability", () => {
  const base: ItermEnvironment = { platform: "darwin", env: { LC_TERMINAL: "iTerm2" }, osascriptExists: true };

  it.each<[string, ItermEnvironment]>([
    ["LC_TERMINAL is iTerm2", base],
    ["TERM_PROGRAM is iTerm.app", { ...base, env: { TERM_PROGRAM: "iTerm.app" } }],
    ["inside tmux in iTerm2 (TERM_PROGRAM is tmux, LC_TERMINAL survives)", { ...base, env: { TERM_PROGRAM: "tmux", LC_TERMINAL: "iTerm2" } }],
    ["SSH_CONNECTION and SSH_TTY are empty", { ...base, env: { LC_TERMINAL: "iTerm2", SSH_CONNECTION: "", SSH_TTY: "" } }],
  ])("is available on macOS with osascript when %s", (_name, environment) => {
    expect(itermAvailability(environment)).toEqual({ available: true });
  });

  it.each<[string, ItermEnvironment]>([
    ["on Linux", { ...base, platform: "linux" }],
    ["without osascript", { ...base, osascriptExists: false }],
    ["in Terminal.app", { ...base, env: { TERM_PROGRAM: "Apple_Terminal" } }],
    ["inside tmux outside iTerm2", { ...base, env: { TERM_PROGRAM: "tmux" } }],
    ["with no terminal variables", { ...base, env: {} }],
    ["with a near miss in the name", { ...base, env: { LC_TERMINAL: "iterm2", TERM_PROGRAM: "iTerm" } }],
    ["over ssh (SSH_CONNECTION set, LC_TERMINAL forwarded)", { ...base, env: { LC_TERMINAL: "iTerm2", SSH_CONNECTION: "10.0.0.2 51234 10.0.0.9 22" } }],
    ["over ssh (SSH_TTY set)", { ...base, env: { TERM_PROGRAM: "iTerm.app", SSH_TTY: "/dev/pts/3" } }],
  ])("is unavailable with the fixed reason %s", (_name, environment) => {
    expect(itermAvailability(environment)).toEqual({ available: false, reason: "not in iTerm2" });
  });
});

describe("ITERM_SCRIPT", () => {
  it("reads its data only from argv and names iTerm2 by bundle ID", () => {
    expect(ITERM_SCRIPT[0]).toBe("on run argv");
    expect(ITERM_SCRIPT.at(-1)).toBe("end run");
    expect(ITERM_SCRIPT).toContain("set openMode to item 1 of argv");
    expect(ITERM_SCRIPT).toContain("set theCommand to item 2 of argv");
    expect(ITERM_SCRIPT).toContain("create tab with default profile command theCommand");
    expect(ITERM_SCRIPT).toContain("create window with default profile command theCommand");
    expect(ITERM_SCRIPT.join("\n")).not.toMatch(/do shell script|run script|osascript|display dialog|system events/i);
  });

  it("fails (non-zero exit) when iTerm2 is not running or the mode is unknown, instead of reporting success", () => {
    expect(ITERM_SCRIPT.some((line) => /is not running then error/.test(line))).toBe(true);
    expect(ITERM_SCRIPT.some((line) => /openMode is not "tab" and openMode is not "window" then error/.test(line))).toBe(true);
  });

  it("is one line per -e argument: no line holds a line break", () => {
    for (const line of ITERM_SCRIPT) expect(line).not.toMatch(/[\r\n]/);
  });
});

describe("osascriptArgv", () => {
  it.each(["tab", "window"] as const)("runs the absolute osascript with the fixed lines, then the %s mode and the text as two arguments", (mode) => {
    const argv = osascriptArgv(mode, "/a/node /a/jarbas.js open-native 7b7d");
    expect(argv[0]).toBe(OSASCRIPT_PATH);
    expect(argv.slice(1, -2)).toEqual(ITERM_SCRIPT.flatMap((line) => ["-e", line]));
    expect(argv.slice(-2)).toEqual([mode, "/a/node /a/jarbas.js open-native 7b7d"]);
  });

  it("never writes the text into the script lines", () => {
    const text = "/x/node /x/jarbas.js open-native 41424344";
    expect(osascriptArgv("tab", text).filter((arg) => arg.includes("41424344"))).toEqual([text]);
  });
});

const OWN = "6D0F3A0C-1B2C-4D5E-8F90-A1B2C3D4E5F6";

describe("ITERM_SELECT_SCRIPT", () => {
  it("reads its data only from argv, names iTerm2 by bundle ID, and never starts it", () => {
    expect(ITERM_SELECT_SCRIPT[0]).toBe("on run argv");
    expect(ITERM_SELECT_SCRIPT.at(-1)).toBe("end run");
    expect(ITERM_SELECT_SCRIPT).toContain("set theDevice to item 1 of argv");
    expect(ITERM_SELECT_SCRIPT).toContain("set ownSession to item 2 of argv");
    expect(ITERM_SELECT_SCRIPT).toContain("if application id \"com.googlecode.iterm2\" is not running then return \"missing\"");
    expect(ITERM_SELECT_SCRIPT.join("\n")).not.toMatch(/do shell script|run script|osascript|display dialog|system events|create |write |close/i);
    for (const line of ITERM_SELECT_SCRIPT) expect(line).not.toMatch(/[\r\n]/);
  });

  it("checks the own session before it selects anything, and prints only the three fixed words", () => {
    const self = ITERM_SELECT_SCRIPT.findIndex((line) => line.includes("return \"self\""));
    const firstSelect = ITERM_SELECT_SCRIPT.findIndex((line) => line.startsWith("select "));
    expect(self).toBeGreaterThan(0);
    expect(self).toBeLessThan(firstSelect);
    const returned = ITERM_SELECT_SCRIPT.flatMap((line) => [...line.matchAll(/return "([a-z]+)"/g)].map((match) => match[1]));
    expect(new Set(returned)).toEqual(new Set(["found", "missing", "self"]));
  });
});

describe("itermSelectArgs", () => {
  it("passes the device and the own session ID as the two arguments after the fixed lines", () => {
    expect(itermSelectArgs("ttys005", OWN)).toEqual([...ITERM_SELECT_SCRIPT.flatMap((line) => ["-e", line]), "/dev/ttys005", OWN]);
    expect(itermSelectArgs("pts/3", "").slice(-2)).toEqual(["/dev/pts/3", ""]);
  });

  it.each(["", "??", "/dev/ttys005", "pts/../3", "ttys005 x", `tty${"9".repeat(40)}`])("refuses the terminal name %j", (tty) => {
    expect(() => itermSelectArgs(tty, OWN)).toThrow("terminal name");
  });

  it.each(["w0t0p0:" + OWN, "x", `${OWN}"`])("refuses the own session ID %j", (own) => {
    expect(() => itermSelectArgs("ttys005", own)).toThrow("session ID");
  });
});

describe("parseItermSelect", () => {
  it.each<[string, string | undefined]>([
    ["found\n", "found"], ["missing\n", "missing"], ["self\n", "self"], ["found", "found"],
    ["found\n\n", undefined], [" found\n", undefined], ["FOUND\n", undefined], ["", undefined], ["true\n", undefined],
  ])("%j is %j", (stdout, expected) => {
    expect(parseItermSelect(stdout)).toBe(expected);
  });
});

describe("itermSessionId", () => {
  it.each<[string | undefined, string]>([
    [`w0t1p0:${OWN}`, OWN],
    [`w12t3p2:${OWN.toLowerCase()}`, OWN.toLowerCase()],
    [undefined, ""],
    ["", ""],
    [OWN, ""],
    [`w0t1p0:${OWN}:x`, ""],
    [`w0t1p0:${OWN}x`, ""],
    ["w0t1p0:not-a-uuid", ""],
  ])("%j is %j", (value, expected) => {
    expect(itermSessionId(value)).toBe(expected);
  });
});

describe("createItermOpener", () => {
  /** `words` is taken as given: passing undefined means "Jarbas's own words are unknown". */
  function opener(outcome: OsascriptOutcome | Error, words: readonly string[] | undefined, searchPath?: string) {
    const spawn = vi.fn<OsascriptSpawn>(async () => { if (outcome instanceof Error) throw outcome; return outcome; });
    return { spawn, open: createItermOpener({ available: true }, words, spawn, searchPath) };
  }

  it.each(["tab", "window"] as const)("asks osascript for a new %s with a safe command text that carries the request", async (mode) => {
    const { spawn, open } = opener("ok", WORDS);
    expect(await open(REQUEST, mode)).toBe(`Opened in a new iTerm2 ${mode}.`);
    expect(spawn).toHaveBeenCalledOnce();
    const argv = spawn.mock.calls[0]?.[0] ?? [];
    const text = argv.at(-1) ?? "";
    expect(argv).toEqual(osascriptArgv(mode, text));
    expect(text).toMatch(COMMAND_TEXT);
    const [node, entry, sub, payload] = text.split(" ");
    expect([node, entry, sub]).toEqual([...WORDS, "open-native"]);
    expect(decodePayload(payload ?? "")).toEqual(REQUEST);
  });

  it("puts the PATH it was given into the payload, so the new tab can find node", async () => {
    const { spawn, open } = opener("ok", WORDS, "/opt/jarbas-test/node/bin:/usr/bin:/bin");
    await open(REQUEST, "tab");
    const text = spawn.mock.calls[0]?.[0].at(-1) ?? "";
    expect(text).toMatch(COMMAND_TEXT);
    expect(decodePayload(text.split(" ")[3] ?? "")).toEqual({ ...REQUEST, pathEnv: "/opt/jarbas-test/node/bin:/usr/bin:/bin" });
  });

  it.each([undefined, ""])("leaves the PATH out of the payload when there is none (%j)", async (searchPath) => {
    const { spawn, open } = opener("ok", WORDS, searchPath);
    await open(REQUEST, "tab");
    const decoded = decodePayload((spawn.mock.calls[0]?.[0].at(-1) ?? "").split(" ")[3] ?? "");
    expect(decoded).toEqual(REQUEST);
    expect(decoded).not.toHaveProperty("pathEnv");
  });

  it.each([["a PATH over 4096 characters", `/${"a".repeat(4096)}`], ["a PATH with a control character", "/usr/bin:/bin\n/evil"]])("fails without starting anything for %s", async (_name, searchPath) => {
    const { spawn, open } = opener("ok", WORDS, searchPath);
    expect(await open(REQUEST, "tab")).toBe("Cannot open in iTerm2: the new tab could not be created.");
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each<[OsascriptOutcome | Error, "tab" | "window", string]>([
    ["timeout", "tab", ITERM_TEXTS.permission],
    ["timeout", "window", ITERM_TEXTS.permission],
    ["failed", "tab", "Cannot open in iTerm2: the new tab could not be created."],
    ["failed", "window", "Cannot open in iTerm2: the new window could not be created."],
    [new Error("execution error: Not authorized to send Apple events to iTerm. (-1743) /opt/jarbas-test 0a1fa000-0000-4000-8000-000000000001"), "tab", "Cannot open in iTerm2: the new tab could not be created."],
  ])("maps %s for a %s to a fixed text", async (outcome, mode, text) => {
    const { open } = opener(outcome, WORDS);
    const status = await open(REQUEST, mode);
    expect(status).toBe(text);
    expect(status).not.toMatch(/0a1fa000-0000-4000-8000-000000000001|\/work|jarbas-test|-1743/);
  });

  it("says the permission text names the Automation setting", () => {
    expect(ITERM_TEXTS.permission).toBe("Cannot open in iTerm2: allow Automation for iTerm2 in Privacy & Security.");
  });

  it("refuses with the install path text, and starts nothing, when the words are unknown or unsafe", async () => {
    for (const words of [undefined, ["/Users/me/My Apps/node", "/x/jarbas.js"], ["/x/node@24/bin/node", "/x/jarbas.js"]]) {
      const { spawn, open } = opener("ok", words);
      expect(await open(REQUEST, "tab")).toBe("Cannot open in iTerm2: Jarbas's install path is not supported.");
      expect(spawn).not.toHaveBeenCalled();
    }
  });

  it("fails without starting anything when the request is too long to send", async () => {
    const { spawn, open } = opener("ok", WORDS);
    expect(await open({ ...REQUEST, cwd: `/${"a".repeat(PAYLOAD_MAX_HEX)}` }, "window")).toBe("Cannot open in iTerm2: the new window could not be created.");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("fails without starting anything when iTerm2 is not available", async () => {
    const spawn = vi.fn<OsascriptSpawn>(async () => "ok");
    const open = createItermOpener({ available: false, reason: "not in iTerm2" }, WORDS, spawn, undefined);
    expect(await open(REQUEST, "tab")).toBe("Cannot open in iTerm2: the new tab could not be created.");
    expect(spawn).not.toHaveBeenCalled();
  });
});
