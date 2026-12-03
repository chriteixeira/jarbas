import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "ink";
import { runTui } from "./run.js";
import type { TuiProps } from "./app.js";
import { GLOBAL_SCOPE, SAVED_SETUP } from "../../test/tui-fixtures.js";

vi.mock("ink", () => ({ render: vi.fn(() => ({ waitUntilExit: async () => undefined })) }));

const props: TuiProps = {
  ...SAVED_SETUP, entries: [], notices: [], reload: async () => ({ entries: [], notices: [] }), open: async () => "", prepare: async () => ({ refusal: "x" }), home: "/home/me", scope: GLOBAL_SCOPE,
  tmux: { available: false, reason: "not inside tmux" }, openTmux: async () => "",
  iterm: { available: false, reason: "not in iTerm2" }, openIterm: async () => "", versions: async () => undefined, mcp: async () => undefined, skills: async () => undefined,
};
const launch = { command: { command: "/opt/mirante-test/bin/claude", args: ["--resume", "abc"], cwd: "/work/app" }, program: "claude" };

/** Makes Ink's `waitUntilExit()` settle with `value`, as it does for `exit(value)`. */
function exitsWith(value: unknown): void {
  vi.mocked(render).mockReturnValueOnce({ waitUntilExit: async () => value } as unknown as ReturnType<typeof render>);
}

/** A terminal input that records raw mode switches. The tests never touch the real stdin. */
function fakeIo(isTTY = true) {
  const raw: boolean[] = [];
  const stdin = { isTTY, setRawMode: (mode: boolean) => { raw.push(mode); } } as unknown as NodeJS.ReadStream;
  return { raw, io: { stdin } };
}

beforeEach(() => { vi.mocked(render).mockClear(); });

describe("runTui", () => {
  it("renders interactively on the alternate screen, leaves Ctrl+C to the app, and asks for the kitty keyboard protocol only where the terminal answers", async () => {
    const { io } = fakeIo();
    await runTui(props, io);
    expect(vi.mocked(render)).toHaveBeenCalledOnce();
    expect(vi.mocked(render).mock.calls[0]?.[1]).toEqual({ interactive: true, alternateScreen: true, exitOnCtrlC: false, kittyKeyboard: { mode: "auto" }, stdin: io.stdin });
  });

  it("resolves with nothing when the user quits", async () => {
    expect(await runTui(props, fakeIo().io)).toBeUndefined();
  });

  it("resolves with the launch request the app exited with", async () => {
    exitsWith({ launch });
    expect(await runTui(props, fakeIo().io)).toEqual({ launch });
  });

  it.each([42, "claude", { launch: "claude" }, null])("resolves with nothing for the exit value %j, which is not a launch request", async (value) => {
    exitsWith(value);
    expect(await runTui(props, fakeIo().io)).toBeUndefined();
  });

  it("switches raw mode on before Ink renders and off again after it ends", async () => {
    const { raw, io } = fakeIo();
    vi.mocked(render).mockImplementationOnce(() => {
      expect(raw).toEqual([true]);
      return { waitUntilExit: async () => undefined } as unknown as ReturnType<typeof render>;
    });
    await runTui(props, io);
    expect(raw).toEqual([true, false]);
  });

  it("switches raw mode off again when render throws or the exit rejects", async () => {
    const thrown = fakeIo();
    vi.mocked(render).mockImplementationOnce(() => { throw new Error("no terminal"); });
    await expect(runTui(props, thrown.io)).rejects.toThrow("no terminal");
    expect(thrown.raw).toEqual([true, false]);
    const rejected = fakeIo();
    vi.mocked(render).mockReturnValueOnce({ waitUntilExit: async () => { throw new Error("failed"); } } as unknown as ReturnType<typeof render>);
    await expect(runTui(props, rejected.io)).rejects.toThrow("failed");
    expect(rejected.raw).toEqual([true, false]);
  });

  it("leaves raw mode alone when stdin is not a terminal", async () => {
    const { raw, io } = fakeIo(false);
    await runTui(props, io);
    expect(raw).toEqual([]);
  });
});
