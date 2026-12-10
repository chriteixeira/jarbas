import { describe, expect, it, vi } from "vitest";
import { createRunningJump, switchArgv } from "./jump.js";
import type { JumpDeps } from "./jump.js";
import type { PaneLocation } from "./locate.js";
import { tmuxAvailability } from "./tmux.js";
import type { TmuxSpawn } from "./tmux.js";

const TMUX = "/opt/jarbas-test/bin/tmux";
const INSIDE = tmuxAvailability({ TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" }, { cli: "found", path: TMUX });
const live = (): AbortSignal => new AbortController().signal;

/** `pane` null: no pane is found. */
function setup(overrides: Partial<JumpDeps> = {}, pane: string | null = "%12") {
  const allowed = vi.fn(async () => true);
  const locate = vi.fn(async (): Promise<PaneLocation | undefined> => (pane === null ? undefined : { kind: "tmux-pane", pane }));
  const tmuxSpawn = vi.fn<TmuxSpawn>(async () => true);
  const jump = createRunningJump({ allowed, tmux: INSIDE, locate, tmuxSpawn, gateTimeoutMs: 50, ...overrides });
  return { allowed, locate, tmuxSpawn, jump };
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

  it("is unreachable, and starts nothing, outside tmux", async () => {
    const env = setup({ tmux: { available: false, reason: "not inside tmux" } });
    expect(await env.jump(4242, live())).toBe("unreachable");
    expect(env.allowed).not.toHaveBeenCalled();
    expect(env.locate).not.toHaveBeenCalled();
    expect(env.tmuxSpawn).not.toHaveBeenCalled();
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
});
