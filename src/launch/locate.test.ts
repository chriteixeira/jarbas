import { describe, expect, it, vi } from "vitest";
import { scriptedOpencode } from "../../test/fake-opencode.js";
import type { Reply } from "../../test/fake-opencode.js";
import { PANES_MAX_BYTES, PS_MAX_BYTES, SELECT_DEADLINE_MS, SELECT_MAX_BYTES, findPane, locateRunning, parseTty, selectItermSession } from "./locate.js";
import type { LocateDeps, SelectDeps } from "./locate.js";
import { ITERM_SELECT_SCRIPT, OSASCRIPT_PATH } from "./iterm.js";
import type { ItermAvailability } from "./iterm.js";
import { tmuxAvailability } from "./tmux.js";
import type { TmuxAvailability } from "./tmux.js";

const TMUX = "/opt/jarbas-test/bin/tmux";
const PS = "/opt/jarbas-test/bin/ps";
const INSIDE: TmuxAvailability = tmuxAvailability({ TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" }, { cli: "found", path: TMUX });
const PANES = "/dev/ttys001 %7\n/dev/ttys003 %12\n/dev/ttys004 %13\n";
const OUTSIDE: TmuxAvailability = { available: false, reason: "not inside tmux" };
const ITERM: ItermAvailability = { available: true };
const NO_ITERM: ItermAvailability = { available: false, reason: "not in iTerm2" };
const OWN = "6D0F3A0C-1B2C-4D5E-8F90-A1B2C3D4E5F6";

/** A hook that records the guard's handlers, so no handler lands on the real process. */
const hook = { once: () => undefined, off: () => undefined };

function fakes(psReply: Reply, panesReply: Reply = { stdout: PANES }) {
  const ps = scriptedOpencode(() => psReply);
  const panes = scriptedOpencode(() => panesReply);
  const findPs = vi.fn(async (): Promise<string | undefined> => PS);
  const deps = (overrides: Partial<LocateDeps> = {}): LocateDeps => ({ tmux: INSIDE, iterm: NO_ITERM, findPs, psSpawn: ps.spawnProcess, panesSpawn: panes.spawnProcess, graceMs: 1, processHook: hook, ...overrides });
  return { ps, panes, findPs, deps };
}

describe("parseTty", () => {
  it.each<[string, string, string | undefined]>([
    ["the macOS form", "ttys003\n", "ttys003"],
    ["the Linux form", "pts/3\n", "pts/3"],
    ["padding around it", "  ttys003  \n", "ttys003"],
    ["no terminal on macOS", "??\n", undefined],
    ["no terminal on Linux", "?\n", undefined],
    ["nothing", "", undefined],
    ["only a line break", "\n", undefined],
    ["two lines", "ttys003\nttys004\n", undefined],
    ["a path", "/dev/ttys003", undefined],
    ["a parent step", "pts/../3", undefined],
    ["a space inside", "tty s003", undefined],
    ["a shell character", "ttys003;rm", undefined],
    ["a trailing slash", "pts/", undefined],
    ["too long", `tty${"9".repeat(40)}`, undefined],
  ])("%s: %j is %j", (_name, stdout, expected) => {
    expect(parseTty(stdout)).toBe(expected);
  });
});

describe("findPane", () => {
  it.each<[string, string, string, string | undefined]>([
    ["found", PANES, "ttys003", "%12"],
    ["found on Linux", "/dev/pts/1 %3\n/dev/pts/3 %4\n", "pts/3", "%4"],
    ["not found", PANES, "ttys009", undefined],
    ["a malformed pane ID", "/dev/ttys003 12\n", "ttys003", undefined],
    ["a pane ID with more after it", "/dev/ttys003 %12x\n", "ttys003", undefined],
    ["an extra field", "/dev/ttys003 %12 extra\n", "ttys003", undefined],
    ["a terminal that only starts the same", "/dev/ttys0031 %12\n", "ttys003", undefined],
    ["two panes on one terminal", "/dev/ttys003 %12\n/dev/ttys003 %13\n", "ttys003", undefined],
    ["nothing", "", "ttys003", undefined],
  ])("%s", (_name, stdout, tty, expected) => {
    expect(findPane(stdout, tty)).toBe(expected);
  });
});

describe("locateRunning", () => {
  it("asks ps for the terminal and tmux for the panes with the exact argument arrays, and returns the pane", async () => {
    const env = fakes({ stdout: "ttys003\n" });
    expect(await locateRunning(4242, env.deps())).toEqual({ kind: "tmux-pane", pane: "%12" });
    expect(env.ps.calls).toEqual([{ command: PS, args: ["-o", "tty=", "-p", "4242"] }]);
    expect(env.panes.calls).toEqual([{ command: TMUX, args: ["list-panes", "-a", "-F", "#{pane_tty} #{pane_id}"] }]);
  });

  it("starts nothing, not even the search for ps, outside tmux or with tmux not found, when iTerm2 is not available either", async () => {
    for (const tmux of [OUTSIDE, { available: false, reason: "tmux not found" }] as const) {
      const env = fakes({ stdout: "ttys003\n" });
      expect(await locateRunning(4242, env.deps({ tmux }))).toBeUndefined();
      expect(env.findPs).not.toHaveBeenCalled();
      expect(env.ps.calls).toEqual([]);
      expect(env.panes.calls).toEqual([]);
    }
  });

  it.each([0, -3, 1.5, Number.NaN])("starts nothing for the process ID %d", async (pid) => {
    const env = fakes({ stdout: "ttys003\n" });
    expect(await locateRunning(pid, env.deps())).toBeUndefined();
    expect(env.findPs).not.toHaveBeenCalled();
  });

  it("asks tmux nothing when ps is not found, when ps fails, and when the process has no terminal", async () => {
    const missing = fakes({ stdout: "ttys003\n" });
    missing.findPs.mockResolvedValue(undefined);
    expect(await locateRunning(4242, missing.deps())).toBeUndefined();
    expect(missing.ps.calls).toEqual([]);
    for (const reply of [{ stdout: "ttys003\n", code: 1 }, { stdout: "??\n" }, { stdout: "" }, { stderr: "ps: secret text", code: 1 }]) {
      const env = fakes(reply);
      expect(await locateRunning(4242, env.deps())).toBeUndefined();
      expect(env.ps.calls).toHaveLength(1);
      expect(env.panes.calls).toEqual([]);
    }
  });

  it("is undefined for output past the caps, for a tmux that fails, and for no matching pane", async () => {
    expect(await locateRunning(4242, fakes({ stdout: `ttys003${" ".repeat(PS_MAX_BYTES)}` }).deps())).toBeUndefined();
    expect(await locateRunning(4242, fakes({ stdout: "ttys003\n" }, { stdout: `/dev/ttys003 %12\n${"x".repeat(PANES_MAX_BYTES)}` }).deps())).toBeUndefined();
    expect(await locateRunning(4242, fakes({ stdout: "ttys003\n" }, { stdout: PANES, code: 1 }).deps())).toBeUndefined();
    expect(await locateRunning(4242, fakes({ stdout: "ttys009\n" }).deps())).toBeUndefined();
  });

  it("is undefined, and never rejects, when a start throws", async () => {
    const env = fakes({ throws: Object.assign(new Error("spawn /opt/jarbas-test/bin/ps EACCES"), { code: "EACCES" }) });
    expect(await locateRunning(4242, env.deps())).toBeUndefined();
  });

  it("starts nothing once aborted, and stops a ps that runs when aborted", async () => {
    const before = fakes({ stdout: "ttys003\n" });
    const aborted = new AbortController();
    aborted.abort();
    expect(await locateRunning(4242, before.deps({ signal: aborted.signal }))).toBeUndefined();
    expect(before.findPs).not.toHaveBeenCalled();
    const hanging = fakes({ hang: true });
    const controller = new AbortController();
    const result = locateRunning(4242, hanging.deps({ signal: controller.signal }));
    await vi.waitFor(() => { expect(hanging.ps.calls).toHaveLength(1); });
    controller.abort();
    expect(await result).toBeUndefined();
    expect(hanging.ps.children[0]?.signals).toEqual(["SIGTERM"]);
    expect(hanging.panes.calls).toEqual([]);
  });
});

describe("locateRunning, the iTerm2 candidate", () => {
  it("outside tmux with iTerm2 available: asks ps once and returns the terminal, and asks tmux nothing", async () => {
    const env = fakes({ stdout: "ttys005\n" });
    expect(await locateRunning(4242, env.deps({ tmux: OUTSIDE, iterm: ITERM }))).toEqual({ kind: "iterm", tty: "ttys005" });
    expect(env.ps.calls).toEqual([{ command: PS, args: ["-o", "tty=", "-p", "4242"] }]);
    expect(env.panes.calls).toEqual([]);
  });

  it("inside tmux: the pane comes first, and iTerm2 is a candidate only when no pane is on that terminal; ps runs once either way", async () => {
    const pane = fakes({ stdout: "ttys003\n" });
    expect(await locateRunning(4242, pane.deps({ iterm: ITERM }))).toEqual({ kind: "tmux-pane", pane: "%12" });
    expect(pane.ps.calls).toHaveLength(1);
    const noPane = fakes({ stdout: "ttys009\n" });
    expect(await locateRunning(4242, noPane.deps({ iterm: ITERM }))).toEqual({ kind: "iterm", tty: "ttys009" });
    expect(noPane.ps.calls).toHaveLength(1);
    expect(noPane.panes.calls).toHaveLength(1);
    const failedPanes = fakes({ stdout: "ttys009\n" }, { stdout: PANES, code: 1 });
    expect(await locateRunning(4242, failedPanes.deps({ iterm: ITERM }))).toEqual({ kind: "iterm", tty: "ttys009" });
  });

  it("is undefined, and gives no candidate, for a process with no terminal or a ps that fails", async () => {
    for (const reply of [{ stdout: "??\n" }, { stdout: "ttys005\n", code: 1 }, { stdout: "../ttys005\n" }]) {
      expect(await locateRunning(4242, fakes(reply).deps({ tmux: OUTSIDE, iterm: ITERM }))).toBeUndefined();
    }
  });
});

describe("selectItermSession", () => {
  function select(reply: Reply, overrides: Partial<SelectDeps> = {}) {
    const osascript = scriptedOpencode(() => reply);
    const run = (tty: string) => selectItermSession(tty, { own: OWN, spawnProcess: osascript.spawnProcess, graceMs: 1, processHook: hook, ...overrides });
    return { osascript, run };
  }

  it("runs /usr/bin/osascript once with the fixed script lines, then the device and the own session ID as arguments, never in the script text", async () => {
    const env = select({ stdout: "found\n" });
    expect(await env.run("ttys005")).toBe("found");
    const args = [...ITERM_SELECT_SCRIPT.flatMap((line) => ["-e", line]), "/dev/ttys005", OWN];
    expect(env.osascript.calls).toEqual([{ command: OSASCRIPT_PATH, args }]);
    expect(ITERM_SELECT_SCRIPT.join("\n")).not.toContain("ttys005");
    expect(ITERM_SELECT_SCRIPT.join("\n")).not.toContain(OWN);
    expect(args.filter((arg) => arg.includes("ttys005"))).toEqual(["/dev/ttys005"]);
  });

  it.each<[string, Reply, string | undefined]>([
    ["found", { stdout: "found\n" }, "found"],
    ["not found", { stdout: "missing\n" }, "missing"],
    ["its own session", { stdout: "self\n" }, "self"],
    ["garbage", { stdout: "found it\n" }, undefined],
    ["a word in another case", { stdout: "Found\n" }, undefined],
    ["two lines", { stdout: "found\nmissing\n" }, undefined],
    ["nothing", { stdout: "" }, undefined],
    ["a non-zero exit with the right word", { stdout: "found\n", code: 1 }, undefined],
    ["an AppleScript error on stderr", { stderr: "execution error: Not authorized to send Apple events to iTerm2. (-1743)", code: 1 }, undefined],
    ["output past the cap", { stdout: `found\n${"x".repeat(SELECT_MAX_BYTES)}` }, undefined],
  ])("%s is %j", async (_name, reply, expected) => {
    expect(await select(reply).run("ttys005")).toBe(expected);
  });

  it("is undefined, and never rejects, when the start throws", async () => {
    expect(await select({ throws: Object.assign(new Error("spawn /usr/bin/osascript EACCES"), { code: "EACCES" }) }).run("ttys005")).toBeUndefined();
  });

  it.each(["", "??", "/dev/ttys005", "pts/../3", "ttys005;x", `tty${"9".repeat(40)}`])("starts nothing for the terminal name %j", async (tty) => {
    const env = select({ stdout: "found\n" });
    expect(await env.run(tty)).toBeUndefined();
    expect(env.osascript.calls).toEqual([]);
  });

  it("starts nothing for an own session ID that does not fit", async () => {
    const env = select({ stdout: "found\n" }, { own: "w0t0p0:x" });
    expect(await env.run("ttys005")).toBeUndefined();
    expect(env.osascript.calls).toEqual([]);
  });

  it("stops an osascript that hangs at the deadline (a permission prompt left open), and when aborted", async () => {
    expect(SELECT_DEADLINE_MS).toBe(10_000);
    vi.useFakeTimers();
    try {
      const hanging = select({ hang: true });
      const result = hanging.run("ttys005");
      await vi.advanceTimersByTimeAsync(SELECT_DEADLINE_MS + 10);
      expect(await result).toBeUndefined();
      expect(hanging.osascript.children[0]?.signals).toEqual(["SIGTERM"]);
    } finally {
      vi.useRealTimers();
    }
    const controller = new AbortController();
    // Real timers from here: a long grace, so a busy machine cannot let the SIGKILL timer fire before the child's exit is seen.
    const aborted = select({ hang: true }, { signal: controller.signal, graceMs: 5000 });
    const result = aborted.run("ttys005");
    await vi.waitFor(() => { expect(aborted.osascript.calls).toHaveLength(1); });
    controller.abort();
    expect(await result).toBeUndefined();
    expect(aborted.osascript.children[0]?.signals).toEqual(["SIGTERM"]);
  });
});
