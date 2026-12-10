import { describe, expect, it, vi } from "vitest";
import { createRunningJump, switchArgv } from "./jump.js";
import type { JumpDeps } from "./jump.js";
import type { ItermSelect } from "./iterm.js";
import type { RunningLocation } from "./locate.js";
import { tmuxAvailability } from "./tmux.js";
import type { TmuxSpawn } from "./tmux.js";

const TMUX = "/opt/jarbas-test/bin/tmux";
const INSIDE = tmuxAvailability({ TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" }, { cli: "found", path: TMUX });
const live = (): AbortSignal => new AbortController().signal;

const OUTSIDE = { available: false, reason: "not inside tmux" } as const;
const NO_ITERM = { available: false, reason: "not in iTerm2" } as const;

/** `pane` null: no pane is found. */
function setup(overrides: Partial<JumpDeps> = {}, pane: string | null = "%12") {
  const allowed = vi.fn(async () => true);
  const locate = vi.fn(async (): Promise<RunningLocation | undefined> => (pane === null ? undefined : { kind: "tmux-pane", pane }));
  const tmuxSpawn = vi.fn<TmuxSpawn>(async () => true);
  const selectIterm = vi.fn(async (): Promise<ItermSelect | undefined> => "found");
  const deps: JumpDeps = { allowed, tmux: INSIDE, iterm: NO_ITERM, locate, tmuxSpawn, selectIterm, gateTimeoutMs: 50, ...overrides };
  return { allowed: deps.allowed, locate: deps.locate, tmuxSpawn: deps.tmuxSpawn, selectIterm: deps.selectIterm, jump: createRunningJump(deps) };
}

/** iTerm2 available outside tmux, and the search finds the terminal `ttys005` as an iTerm2 candidate. */
function itermSetup(result: ItermSelect | undefined, overrides: Partial<JumpDeps> = {}) {
  return setup({ tmux: OUTSIDE, iterm: { available: true }, locate: vi.fn(async (): Promise<RunningLocation | undefined> => ({ kind: "iterm", tty: "ttys005" })), selectIterm: vi.fn(async () => result), ...overrides });
}

describe("createRunningJump", () => {
  it("switches the client to the pane found with exactly switch-client -t <pane>", async () => {
    const env = setup();
    expect(await env.jump(4242, live())).toBe("switched");
    expect(env.locate).toHaveBeenCalledExactlyOnceWith(4242, expect.any(AbortSignal));
    expect(env.tmuxSpawn).toHaveBeenCalledExactlyOnceWith([TMUX, "switch-client", "-t", "%12"]);
    expect(switchArgv(TMUX, "%3")).toEqual([TMUX, "switch-client", "-t", "%3"]);
  });

  it("fails when tmux reports a failure or the start throws", async () => {
    expect(await setup({ tmuxSpawn: async () => false }).jump(4242, live())).toBe("failed");
    expect(await setup({ tmuxSpawn: () => { throw new Error("spawnTmux needs the absolute path of tmux"); } }).jump(4242, live())).toBe("failed");
  });

  it("is unreachable, and starts nothing, outside tmux with iTerm2 not available (also over ssh, where the check says not available)", async () => {
    const env = setup({ tmux: OUTSIDE });
    expect(await env.jump(4242, live())).toBe("unreachable");
    expect(env.allowed).not.toHaveBeenCalled();
    expect(env.locate).not.toHaveBeenCalled();
    expect(env.tmuxSpawn).not.toHaveBeenCalled();
    expect(env.selectIterm).not.toHaveBeenCalled();
  });

  it("is unreachable, and looks for nothing, when the setup does not allow Show running sessions, cannot be read, or is too slow", async () => {
    for (const allowed of [async () => false, async () => { throw new Error("config"); }, () => new Promise<boolean>(() => undefined)]) {
      const env = setup({ allowed });
      expect(await env.jump(4242, live())).toBe("unreachable");
      expect(env.locate).not.toHaveBeenCalled();
      expect(env.tmuxSpawn).not.toHaveBeenCalled();
    }
  });

  it("is unreachable when no pane is found, and when the pane is the one Jarbas runs in", async () => {
    const none = setup({}, null);
    expect(await none.jump(4242, live())).toBe("unreachable");
    expect(none.tmuxSpawn).not.toHaveBeenCalled();
    const own = setup({}, "%7");
    expect(await own.jump(4242, live())).toBe("unreachable");
    expect(own.tmuxSpawn).not.toHaveBeenCalled();
  });

  it("starts nothing once aborted, before or during the search", async () => {
    const controller = new AbortController();
    controller.abort();
    const before = setup();
    expect(await before.jump(4242, controller.signal)).toBe("unreachable");
    expect(before.locate).not.toHaveBeenCalled();
    const during = new AbortController();
    const env = setup({ locate: async () => { during.abort(); return { kind: "tmux-pane", pane: "%12" }; } });
    expect(await env.jump(4242, during.signal)).toBe("unreachable");
    expect(env.tmuxSpawn).not.toHaveBeenCalled();
  });

  it("switches to a pane found first and never asks iTerm2", async () => {
    const env = setup({ iterm: { available: true } });
    expect(await env.jump(4242, live())).toBe("switched");
    expect(env.tmuxSpawn).toHaveBeenCalledOnce();
    expect(env.selectIterm).not.toHaveBeenCalled();
  });
});

describe("createRunningJump, an iTerm2 session", () => {
  it("brings it to the front with the terminal found: switched, and tmux is never started", async () => {
    const env = itermSetup("found");
    expect(await env.jump(4242, live())).toBe("switched");
    expect(env.selectIterm).toHaveBeenCalledExactlyOnceWith("ttys005", expect.any(AbortSignal));
    expect(env.tmuxSpawn).not.toHaveBeenCalled();
  });

  it("is unreachable when no session has the terminal, and when it is the session Jarbas runs in", async () => {
    expect(await itermSetup("missing").jump(4242, live())).toBe("unreachable");
    expect(await itermSetup("self").jump(4242, live())).toBe("unreachable");
  });

  it("fails when the script fails (an error, a timeout, a refused permission, output that does not fit) or throws", async () => {
    expect(await itermSetup(undefined).jump(4242, live())).toBe("failed");
    expect(await itermSetup("found", { selectIterm: () => { throw new Error("osascript"); } }).jump(4242, live())).toBe("failed");
  });

  it("inside tmux too, when the search gives the iTerm2 candidate (no pane on that terminal)", async () => {
    const env = itermSetup("found", { tmux: INSIDE });
    expect(await env.jump(4242, live())).toBe("switched");
    expect(env.tmuxSpawn).not.toHaveBeenCalled();
  });

  it("looks for nothing when the gate is off, and asks iTerm2 nothing once aborted during the search", async () => {
    const off = itermSetup("found", { allowed: async () => false });
    expect(await off.jump(4242, live())).toBe("unreachable");
    expect(off.locate).not.toHaveBeenCalled();
    expect(off.selectIterm).not.toHaveBeenCalled();
    const during = new AbortController();
    const env = itermSetup("found", { locate: async () => { during.abort(); return { kind: "iterm", tty: "ttys005" }; } });
    expect(await env.jump(4242, during.signal)).toBe("unreachable");
    expect(env.selectIterm).not.toHaveBeenCalled();
  });
});
