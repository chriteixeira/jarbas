import { describe, expect, it, vi } from "vitest";
import { scriptedOpencode } from "../../test/fake-opencode.js";
import type { Reply } from "../../test/fake-opencode.js";
import { PANES_MAX_BYTES, PS_MAX_BYTES, findPane, locatePane, parseTty } from "./locate.js";
import type { LocateDeps } from "./locate.js";
import { tmuxAvailability } from "./tmux.js";
import type { TmuxAvailability } from "./tmux.js";

const TMUX = "/opt/jarbas-test/bin/tmux";
const PS = "/opt/jarbas-test/bin/ps";
const INSIDE: TmuxAvailability = tmuxAvailability({ TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" }, { cli: "found", path: TMUX });
const PANES = "/dev/ttys001 %7\n/dev/ttys003 %12\n/dev/ttys004 %13\n";

/** A hook that records the guard's handlers, so no handler lands on the real process. */
const hook = { once: () => undefined, off: () => undefined };

function fakes(psReply: Reply, panesReply: Reply = { stdout: PANES }) {
  const ps = scriptedOpencode(() => psReply);
  const panes = scriptedOpencode(() => panesReply);
  const findPs = vi.fn(async (): Promise<string | undefined> => PS);
  const deps = (overrides: Partial<LocateDeps> = {}): LocateDeps => ({ tmux: INSIDE, findPs, psSpawn: ps.spawnProcess, panesSpawn: panes.spawnProcess, graceMs: 1, processHook: hook, ...overrides });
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

describe("locatePane", () => {
  it("asks ps for the terminal and tmux for the panes with the exact argument arrays, and returns the pane", async () => {
    const env = fakes({ stdout: "ttys003\n" });
    expect(await locatePane(4242, env.deps())).toEqual({ kind: "tmux-pane", pane: "%12" });
    expect(env.ps.calls).toEqual([{ command: PS, args: ["-o", "tty=", "-p", "4242"] }]);
    expect(env.panes.calls).toEqual([{ command: TMUX, args: ["list-panes", "-a", "-F", "#{pane_tty} #{pane_id}"] }]);
  });

  it("starts nothing, not even the search for ps, outside tmux or with tmux not found", async () => {
    for (const tmux of [{ available: false, reason: "not inside tmux" }, { available: false, reason: "tmux not found" }] as const) {
      const env = fakes({ stdout: "ttys003\n" });
      expect(await locatePane(4242, env.deps({ tmux }))).toBeUndefined();
      expect(env.findPs).not.toHaveBeenCalled();
      expect(env.ps.calls).toEqual([]);
      expect(env.panes.calls).toEqual([]);
    }
  });

  it.each([0, -3, 1.5, Number.NaN])("starts nothing for the process ID %d", async (pid) => {
    const env = fakes({ stdout: "ttys003\n" });
    expect(await locatePane(pid, env.deps())).toBeUndefined();
    expect(env.findPs).not.toHaveBeenCalled();
  });

  it("asks tmux nothing when ps is not found, when ps fails, and when the process has no terminal", async () => {
    const missing = fakes({ stdout: "ttys003\n" });
    missing.findPs.mockResolvedValue(undefined);
    expect(await locatePane(4242, missing.deps())).toBeUndefined();
    expect(missing.ps.calls).toEqual([]);
    for (const reply of [{ stdout: "ttys003\n", code: 1 }, { stdout: "??\n" }, { stdout: "" }, { stderr: "ps: secret text", code: 1 }]) {
      const env = fakes(reply);
      expect(await locatePane(4242, env.deps())).toBeUndefined();
      expect(env.ps.calls).toHaveLength(1);
      expect(env.panes.calls).toEqual([]);
    }
  });

  it("is undefined for output past the caps, for a tmux that fails, and for no matching pane", async () => {
    expect(await locatePane(4242, fakes({ stdout: `ttys003${" ".repeat(PS_MAX_BYTES)}` }).deps())).toBeUndefined();
    expect(await locatePane(4242, fakes({ stdout: "ttys003\n" }, { stdout: `/dev/ttys003 %12\n${"x".repeat(PANES_MAX_BYTES)}` }).deps())).toBeUndefined();
    expect(await locatePane(4242, fakes({ stdout: "ttys003\n" }, { stdout: PANES, code: 1 }).deps())).toBeUndefined();
    expect(await locatePane(4242, fakes({ stdout: "ttys009\n" }).deps())).toBeUndefined();
  });

  it("is undefined, and never rejects, when a start throws", async () => {
    const env = fakes({ throws: Object.assign(new Error("spawn /opt/jarbas-test/bin/ps EACCES"), { code: "EACCES" }) });
    expect(await locatePane(4242, env.deps())).toBeUndefined();
  });

  it("starts nothing once aborted, and stops a ps that runs when aborted", async () => {
    const before = fakes({ stdout: "ttys003\n" });
    const aborted = new AbortController();
    aborted.abort();
    expect(await locatePane(4242, before.deps({ signal: aborted.signal }))).toBeUndefined();
    expect(before.findPs).not.toHaveBeenCalled();
    const hanging = fakes({ hang: true });
    const controller = new AbortController();
    const result = locatePane(4242, hanging.deps({ signal: controller.signal }));
    await vi.waitFor(() => { expect(hanging.ps.calls).toHaveLength(1); });
    controller.abort();
    expect(await result).toBeUndefined();
    expect(hanging.ps.children[0]?.signals).toEqual(["SIGTERM"]);
    expect(hanging.panes.calls).toEqual([]);
  });
});
