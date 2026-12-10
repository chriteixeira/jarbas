import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness } from "../../test/cli-harness.js";
import { scriptedOpencode } from "../../test/fake-opencode.js";
import type { SessionLister } from "../providers/types.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/screens/sessions/result.js";

const harness = new CliHarness();
beforeEach(async () => { await harness.setup(); });
afterEach(() => harness.teardown());

const CLAUDE = "/opt/jarbas-test/bin/claude";
const INSIDE = { TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" };
const claude: SessionLister = { provider: "claude-code", detect: async () => ({ cli: "found", path: CLAUDE }), list: async () => ({ sessions: [], skipped: 0 }) };

/** A directory with executable files named tmux and ps, to be put on the injected PATH. Nothing runs them: every spawn is a fake. */
async function bin(): Promise<{ dir: string; tmux: string; ps: string }> {
  const dir = path.join(harness.project, "bin");
  await fs.mkdir(dir, { recursive: true });
  const tmux = path.join(dir, "tmux");
  const ps = path.join(dir, "ps");
  for (const file of [tmux, ps]) await fs.writeFile(file, "#!/bin/sh\n", { mode: 0o755 });
  return { dir, tmux, ps };
}

/** Fake `ps` and `tmux list-panes` that answer a terminal and its pane, a recording `tmux switch-client`, and the props of the screen. */
async function openTui(env: NodeJS.ProcessEnv) {
  const ps = scriptedOpencode(() => ({ stdout: "ttys003\n" }));
  const panes = scriptedOpencode(() => ({ stdout: "/dev/ttys001 %7\n/dev/ttys003 %12\n" }));
  const tmuxSpawn = vi.fn(async () => true);
  const runTui = vi.fn<(props: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
  await harness.program({ runTui, isTerminal: () => true, listers: [claude], env, psSpawn: ps.spawnProcess, tmuxPanesSpawn: panes.spawnProcess, tmuxSpawn }).parseAsync(["node", "jarbas", "tui"]);
  const props = runTui.mock.calls[0]?.[0];
  if (props?.jump === undefined) throw new Error("the screen was not started with a jump");
  const jump = props.jump;
  return { ps, panes, tmuxSpawn, jump: () => jump(4242, new AbortController().signal) };
}

describe("jarbas tui: the jump to a running session", () => {
  it("inside tmux with the feature on: finds ps and tmux on PATH and starts the three exact argument arrays", async () => {
    await harness.enable(["claude-code"], ["sync", "running"]);
    const { dir, tmux, ps } = await bin();
    const env = await openTui({ ...INSIDE, PATH: dir });
    expect(await env.jump()).toBe("switched");
    expect(env.ps.calls).toEqual([{ command: ps, args: ["-o", "tty=", "-p", "4242"] }]);
    expect(env.panes.calls).toEqual([{ command: tmux, args: ["list-panes", "-a", "-F", "#{pane_tty} #{pane_id}"] }]);
    expect(env.tmuxSpawn.mock.calls).toEqual([[[tmux, "switch-client", "-t", "%12"]]]);
  });

  it.each([
    ["the feature is off", ["sync"], INSIDE],
    ["Jarbas is not inside tmux", ["sync", "running"], {}],
  ] as const)("starts nothing when %s", async (_name, features, inside) => {
    await harness.enable(["claude-code"], [...features]);
    const { dir } = await bin();
    const env = await openTui({ ...inside, PATH: dir });
    expect(await env.jump()).toBe("unreachable");
    expect(env.ps.calls).toEqual([]);
    expect(env.panes.calls).toEqual([]);
    expect(env.tmuxSpawn).not.toHaveBeenCalled();
  });

  it("starts nothing when ps is not on PATH", async () => {
    await harness.enable(["claude-code"], ["sync", "running"]);
    const { dir } = await bin();
    await fs.rm(path.join(dir, "ps"));
    const env = await openTui({ ...INSIDE, PATH: dir });
    expect(await env.jump()).toBe("unreachable");
    expect(env.ps.calls).toEqual([]);
    expect(env.panes.calls).toEqual([]);
    expect(env.tmuxSpawn).not.toHaveBeenCalled();
  });
});
