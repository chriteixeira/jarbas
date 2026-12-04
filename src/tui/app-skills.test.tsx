import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { CTRL_C, ESCAPE, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { drawApp, here, listLive, onHome, onSkills, selectedRow } from "../../test/home-app-fixtures.js";
import type { Provider } from "../catalog/catalog.js";
import { createAreaRead } from "../inventory/probe.js";
import type { AreaRead } from "../inventory/probe.js";
import { readSkillFolders, skillsFailed } from "../inventory/skills/skills-read.js";
import type { PathKind, SkillFiles, SkillsRead, SkillsResult } from "../inventory/skills/skills-read.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const BOTH: ReadonlySet<Provider> = new Set<Provider>(["claude-code", "codex"]);
const READ: SkillsRead = {
  "claude-code": { state: "read", skills: [{ provider: "claude-code", name: "pdf", source: "synced" }, { provider: "claude-code", name: "review", source: "own" }, { provider: "claude-code", name: "review", source: "synced" }], unreadable: false },
  codex: { state: "read", skills: [{ provider: "codex", name: "review", source: "own" }, { provider: "codex", name: "imagegen", source: "built-in" }], unreadable: true },
};

/** The app on Home, then the real `3` key into the Skills area, ready for keys. */
async function drawSkills(props: Parameters<typeof drawApp>[0] = {}) {
  const view = drawApp(props);
  await view.homeLive();
  await press(view.stdin, "3");
  await vi.waitFor(() => { expect(onSkills(view)).toBe(true); });
  await vi.waitFor(() => { expect(view.skills.runs).toHaveLength(1); });
  await view.skillsLive();
  return view;
}

describe("App Skills area", () => {
  it("shows `checking` until its result arrives, then the skills with the CLIs that have them and the unreadable CLI's line, and starts the listing once when it opens", async () => {
    const view = drawApp();
    await view.homeLive();
    expect(view.skills.probe).not.toHaveBeenCalled(); // Never on Home.
    await press(view.stdin, "3");
    await vi.waitFor(() => { expect(view.skills.runs).toHaveLength(1); });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Skills\n\n checking/); });
    view.skills.emit(0, { state: "read", ...READ });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/imagegen\s+Codex\s+built-in/); });
    expect(view.frame()).toMatch(/❯ imagegen\s+Codex\s+built-in/);
    expect(view.frame()).toMatch(/pdf\s+Claude\s+synced/);
    expect(view.frame()).toMatch(/review\s+Claude, Codex\s+mixed/); // Claude Code has it from two places, Codex from one.
    expect(view.frame()).toContain("Codex: unreadable");
    expect(view.frame()).not.toContain("checking");
    expect(view.lines().at(-2)).toBe(" A skill that comes bundled with Codex.");
    expect(view.lines().at(-1)).toBe(" ↑↓ jk move · ? details · esc home");
    expect(view.skills.probe).toHaveBeenCalledOnce();
    expect(view.mcp.probe).not.toHaveBeenCalled();
  });

  it("opens the popup for the selected skill on ?", async () => {
    const view = drawApp();
    await view.homeLive();
    await press(view.stdin, "3");
    await vi.waitFor(() => { expect(view.skills.runs).toHaveLength(1); });
    view.skills.emit(0, { state: "read", ...READ });
    await vi.waitFor(() => { expect(view.frame()).toContain("imagegen"); });
    await press(view.stdin, "j", "j", "?");
    await vi.waitFor(() => { expect(view.lines().filter((line) => line.startsWith("╭─")).at(-1)).toMatch(/^╭─ review ─+╮$/); });
    expect(view.frame()).toContain("Claude Code: own, synced");
    expect(view.frame()).toContain("Codex: own");
    expect(view.frame()).toContain("A skill in your own skills folder");
  });

  describe("with the real probe and reader over a fake file access", () => {
    /** A fake tree: the file access has no read function, and every folder or path it was asked about is kept. */
    function fakeAccess(tree: Record<string, "dir" | "file">) {
      const asked: string[] = [];
      const files: SkillFiles = {
        async list(dir) {
          asked.push(dir);
          if (tree[dir] !== "dir") return { state: "missing" };
          return { state: "names", names: Object.keys(tree).filter((key) => key.startsWith(`${dir}/`) && !key.slice(dir.length + 1).includes("/")).map((key) => key.slice(dir.length + 1)) };
        },
        async kind(target): Promise<PathKind> { return tree[target] ?? "missing"; },
      };
      return { files, asked };
    }
    const TREE: Record<string, "dir" | "file"> = {
      "/home/me/.claude/skills": "dir", "/home/me/.claude/skills/review": "dir", "/home/me/.claude/skills/review/SKILL.md": "file",
      "/home/me/.claude/skills/synced": "dir", "/home/me/.claude/skills/synced/OPAQUE-FOLDER-MARKER": "dir", "/home/me/.claude/skills/synced/OPAQUE-FOLDER-MARKER/pdf": "dir", "/home/me/.claude/skills/synced/OPAQUE-FOLDER-MARKER/pdf/SKILL.md": "file",
      "/home/me/.agents/skills": "dir", "/home/me/.agents/skills/review": "dir", "/home/me/.agents/skills/review/SKILL.md": "file",
      "/home/me/.codex/skills": "dir", "/home/me/.codex/skills/.system": "dir", "/home/me/.codex/skills/.system/imagegen": "dir", "/home/me/.codex/skills/.system/imagegen/SKILL.md": "file",
    };

    function realProbe(allowed: () => Promise<ReadonlySet<Provider>>, tree = TREE) {
      const access = fakeAccess(tree);
      const skillsAllowed = vi.fn(allowed);
      const skills = createAreaRead<SkillsRead>({ allowed: skillsAllowed, read: (set, signal) => readSkillFolders({ home: "/home/me", env: {}, files: access.files, allowed: set, signal }), failed: skillsFailed });
      return { ...access, skillsAllowed, skills };
    }

    it("lists the folders only when the area opens, only for the allowed CLIs, shows the merged rows, and no frame ever carries the name of a folder that is not a skill", async () => {
      const real = realProbe(async () => BOTH);
      const view = drawApp({ skills: real.skills });
      await view.homeLive();
      expect(real.asked).toEqual([]); // Nothing on Home.
      expect(real.skillsAllowed).not.toHaveBeenCalled();
      await press(view.stdin, "3");
      await vi.waitFor(() => { expect(view.frame()).toMatch(/review\s+Claude, Codex\s+own/); });
      expect(view.frame()).toMatch(/imagegen\s+Codex\s+built-in/);
      expect(view.frame()).toMatch(/pdf\s+Claude\s+synced/);
      expect(view.frames.filter((frame) => frame.includes("OPAQUE") || frame.includes("/home/me"))).toEqual([]);
      expect(real.skillsAllowed).toHaveBeenCalledOnce();
      expect(real.asked).not.toContain("/home/me/.config");
    });

    it("lists nothing when no CLI is allowed: the area says where to allow it", async () => {
      const real = realProbe(async () => new Set<Provider>());
      const view = drawApp({ skills: real.skills });
      await view.homeLive();
      await press(view.stdin, "3");
      await vi.waitFor(() => { expect(view.frame()).toContain("Skills: not checked. Check a CLI and Read skills in Settings."); });
      expect(real.asked).toEqual([]);
    });

    it("reads the setup again every time the area opens", async () => {
      const real = realProbe(async () => BOTH);
      const view = drawApp({ skills: real.skills });
      await view.homeLive();
      await press(view.stdin, "3");
      await vi.waitFor(() => { expect(view.frame()).toMatch(/review\s+Claude, Codex\s+own/); });
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
      await press(view.stdin, "3");
      await vi.waitFor(() => { expect(real.skillsAllowed).toHaveBeenCalledTimes(2); });
    });
  });

  it("settles the area as unreadable when the listing itself throws, with nothing of the failure on screen (the runner's net)", async () => {
    const skills: AreaRead<SkillsResult> = async () => { throw new Error("boom /Users/someone"); };
    const view = drawApp({ skills });
    await view.homeLive();
    await press(view.stdin, "3");
    await vi.waitFor(() => { expect(view.frame()).toContain("Claude: unreadable"); });
    expect(view.frame()).toContain("Codex: unreadable");
    expect(view.frame()).not.toContain("checking");
    expect(view.frames.filter((frame) => frame.includes("boom"))).toEqual([]);
  });

  describe("closing it", () => {
    it("goes back to Home on Escape, aborts the listing that is still running, and drops a result that arrives after", async () => {
      const signals: AbortSignal[] = [];
      const runs: ((result: SkillsResult) => void)[] = [];
      const skills: AreaRead<SkillsResult> = vi.fn((signal) => new Promise<SkillsResult>((resolve) => { runs.push(resolve); signals.push(signal); }));
      const view = drawApp({ skills });
      await view.homeLive();
      await press(view.stdin, "3");
      await vi.waitFor(() => { expect(runs).toHaveLength(1); });
      await vi.waitFor(() => { expect(view.frame()).toContain("checking"); });
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
      expect(signals[0]?.aborted).toBe(true);
      runs[0]?.({ state: "read", ...READ });
      await view.homeLive(); // Home taking keys again is the marker that the app handled what came after the late result.
      expect(view.frame()).not.toContain("imagegen");
    });

    it("starts from `checking` every time it opens, and never shows the result of an earlier opening", async () => {
      const view = drawApp();
      await view.homeLive();
      await press(view.stdin, "3");
      await vi.waitFor(() => { expect(view.skills.runs).toHaveLength(1); });
      view.skills.emit(0, { state: "read", ...READ });
      await vi.waitFor(() => { expect(view.frame()).toContain("imagegen"); });
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
      await view.homeLive();
      await press(view.stdin, "3");
      await vi.waitFor(() => { expect(view.skills.runs).toHaveLength(2); });
      expect(view.frame()).not.toContain("imagegen");
      expect(view.frame()).toContain("checking");
    });

    it("quits on Ctrl+C", async () => {
      const view = await drawSkills();
      await press(view.stdin, CTRL_C);
      await vi.waitFor(() => { expect(view.running()).toBe(false); });
    });

    it("does nothing on q: Jarbas quits only on Home, so the area stays as it was and Escape still goes back", async () => {
      const view = await drawSkills();
      const before = view.frame();
      await press(view.stdin, "q");
      expect(view.frame()).toBe(before);
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); }); // Taking the Escape is the positive marker that the `q` did not quit.
      expect(view.running()).toBe(true);
    });
  });

  it("does not let the list's keys reach the list while the area is open: r, o, s, a, and / do nothing, and the selection of the list is kept", async () => {
    const view = drawApp({ entries: [here("Alpha"), here("Beta")] });
    await view.homeLive();
    await press(view.stdin, "1");
    await vi.waitFor(() => { expect(onHome(view)).toBe(false); });
    await listLive(view); // The list is on Beta.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await press(view.stdin, "3");
    await vi.waitFor(() => { expect(onSkills(view)).toBe(true); });
    await view.skillsLive();
    await press(view.stdin, "r", "o", "s", "a", "/", "j");
    expect(onSkills(view)).toBe(true);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await pressUntil(view.stdin, "1", () => { expect(onHome(view)).toBe(false); });
    expect(selectedRow(view)).toContain("Beta");
    expect(view.reload).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("Open in");
  });
});
