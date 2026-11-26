import { describe, expect, it, vi } from "vitest";
import { render } from "ink";
import { runTui } from "./run.js";

vi.mock("ink", () => ({ render: vi.fn(() => ({ waitUntilExit: async () => undefined })) }));

describe("runTui", () => {
  it("renders interactively on the alternate screen and leaves Ctrl+C to the app", async () => {
    await runTui({ entries: [], notices: [], reload: async () => ({ entries: [], notices: [] }), open: async () => "", home: "/home/me" });
    expect(vi.mocked(render)).toHaveBeenCalledOnce();
    expect(vi.mocked(render).mock.calls[0]?.[1]).toEqual({ interactive: true, alternateScreen: true, exitOnCtrlC: false });
  });
});
