import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { entry } from "../../../../test/tui-fixtures.js";
import { DetailsContent, NO_SELECTION } from "./details-box.js";

afterEach(() => { cleanup(); });

describe("DetailsContent", () => {
  it("draws the four fields of the session, one line each", () => {
    const session = entry({
      provider: "codex", title: "Docs cleanup", projectPath: "/home/me/site",
      native: { createdAt: "2026-11-20T10:12:00.000Z", updatedAt: "2026-11-24T11:02:00.000Z" },
    });
    const view = render(<DetailsContent entry={session} home="/home/me" width={60} timeZone="UTC" />);
    expect(view.lastFrame()?.split("\n")).toEqual([
      "Title    Docs cleanup",
      "Folder   ~/site",
      "Created  20/11/26 10:12   Updated 24/11/26 11:02",
      "Size     -                Agent   Codex",
    ]);
  });

  describe("Branch", () => {
    const claude = (gitBranch?: string) => entry({
      title: "TUI layout", projectPath: "/home/me/project/jarbas",
      native: { createdAt: "2026-11-20T10:12:00.000Z", updatedAt: "2026-11-23T18:45:00.000Z", gitBranch, sizeBytes: 1468006 },
    });
    const lines = (session: ReturnType<typeof entry>, width = 80): string[] => render(<DetailsContent entry={session} home="/home/me" width={width} timeZone="UTC" />).lastFrame()?.split("\n") ?? [];

    it("shows the stored branch on the last line, after Agent, for a Claude session", async () => {
      await vi.waitFor(() => {
        expect(lines(claude("main"))).toEqual([
          "Title    TUI layout",
          "Folder   ~/project/jarbas",
          "Created  20/11/26 10:12   Updated 23/11/26 18:45",
          "Size     1.4 MB           Agent   Claude         Branch  main",
        ]);
      });
    });

    it("shows detached when git reports HEAD", async () => {
      await vi.waitFor(() => { expect(lines(claude("HEAD"))[3]).toBe("Size     1.4 MB           Agent   Claude         Branch  detached"); });
    });

    it("shows a dash when no branch is stored", async () => {
      await vi.waitFor(() => { expect(lines(claude(undefined))[3]).toBe("Size     1.4 MB           Agent   Claude         Branch  -"); });
    });

    it("shows no Branch label and no value for Codex, even with a stored branch, and keeps four lines", async () => {
      const codex = entry({ provider: "codex", title: "Docs", projectPath: "/home/me/site", native: { updatedAt: "2026-11-24T11:02:00.000Z", gitBranch: "main" } });
      await vi.waitFor(() => {
        const shown = lines(codex);
        expect(shown).toHaveLength(4);
        expect(shown[3]).toBe("Size     -                Agent   Codex");
        expect(shown.join("\n")).not.toContain("Branch");
        expect(shown.join("\n")).not.toContain("main");
      });
    });

    it("makes the branch printable and cuts it to one line", async () => {
      await vi.waitFor(() => { expect(lines(claude("a\u001b[31mb"))[3]).toBe("Size     1.4 MB           Agent   Claude         Branch  a�[31mb"); });
      await vi.waitFor(() => { expect(lines(claude("x".repeat(80)))[3]).toBe(`Size     1.4 MB           Agent   Claude         Branch  ${"x".repeat(22)}…`); });
    });

    it("drops Branch first on a narrow width, then Updated and Agent", async () => {
      await vi.waitFor(() => {
        expect(lines(claude("main"), 60).slice(2)).toEqual(["Created  20/11/26 10:12   Updated 23/11/26 18:45", "Size     1.4 MB           Agent   Claude"]);
        expect(lines(claude("main"), 47).slice(2)).toEqual(["Created  20/11/26 10:12", "Size     1.4 MB"]);
      });
    });
  });

  it("draws one line when nothing is selected", () => {
    expect(render(<DetailsContent entry={undefined} home="/home/me" width={60} />).lastFrame()).toBe(NO_SELECTION);
  });
});
