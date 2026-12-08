import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../../../catalog/catalog.js";
import type { RunningStatus } from "../../../providers/running.js";
import { draw } from "../../../../test/session-list-fixtures.js";
import { entry, press } from "../../../../test/tui-fixtures.js";

afterEach(() => { cleanup(); });

/** Four sessions, newest first, and the status of the three that run: idle, busy, waiting. The fourth is archived and waits too. */
function fixture() {
  const at = (minute: number): CatalogEntry["native"] => ({ updatedAt: `2026-11-17T10:0${String(minute)}:00.000Z` });
  const idle = entry({ title: "Fix login", native: at(4) });
  const busy = entry({ title: "Write docs", native: at(3) });
  const waiting = entry({ title: "Release notes", native: at(2) });
  const archived = entry({ title: "Old spike", archived: true, native: at(1) });
  const quiet = entry({ title: "Not running", native: at(0) });
  const running = new Map<string, RunningStatus>([[idle.id, "idle"], [busy.id, "busy"], [waiting.id, "waiting"], [archived.id, "waiting"]]);
  return { entries: [idle, busy, waiting, archived, quiet], running };
}

describe("the Sessions list, running sessions", () => {
  it("ends the title of each running session with its status in brackets, at 80 columns, and leaves the others alone", async () => {
    const { entries, running } = fixture();
    const view = draw({ entries, running, height: 17, width: 80 });
    await press(view.stdin, "a"); // Archived sessions shown: the archived one that runs has both marks.
    await vi.waitFor(() => { expect(view.lines()[0]).toContain("archived shown"); });
    expect(view.lines().slice(0, 9)).toEqual([
      "╭─ Sessions · all ─────────────────────────────────────── archived shown  1/5 ─╮",
      "│   Date            Agent     Title                                     Folder │",
      "│ ──────────────────────────────────────────────────────────────────────────── │",
      "│ ❯ 17/11/26 10:04  Claude    Fix login                         [idle]  app    │",
      "│   17/11/26 10:03  Claude    Write docs                        [busy]  app    │",
      "│   17/11/26 10:02  Claude    Release notes                  [waiting]  app    │",
      "│   17/11/26 10:01  Claude    Old spike           [archived] [waiting]  app    │",
      "│   17/11/26 10:00  Claude    Not running                               app    │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
    ]);
  });

  it("draws no mark without a running map, as before", () => {
    const { entries } = fixture();
    expect(draw({ entries, height: 16, width: 80 }).frame()).not.toMatch(/\[(idle|busy|waiting)\]/);
  });

  it("keeps the running mark whole and cuts the archived one first in a narrow list", async () => {
    const { entries, running } = fixture();
    const view = draw({ entries, running, height: 18, width: 60 });
    await press(view.stdin, "a");
    await vi.waitFor(() => { expect(view.frame()).toContain("Old spike"); });
    const line = view.content().find((text) => text.includes("Old spike")) ?? "";
    expect(line).toContain("[waiting]");
    expect(line).not.toContain("[archived]");
  });
});
