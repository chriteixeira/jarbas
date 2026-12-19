import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BackupFolder, PASSWORD, SEGMENT, SESSIONS, seedProjects, writeBackup } from "../../test/backup-fixtures.js";
import type { SeededProjects } from "../../test/backup-fixtures.js";
import { claudeProjectKey } from "../providers/claude/restore.js";
import { providerRestoreSources } from "../providers/restore.js";
import { scanBackup, sessionIdsOf } from "./scan.js";
import type { ScanOptions } from "./scan.js";

describe("scanBackup", () => {
  const folder = new BackupFolder();
  let seeded: SeededProjects;
  let file = "";
  beforeEach(async () => {
    await folder.setup();
    seeded = await seedProjects(folder, claudeProjectKey);
    file = path.join(folder.root, "backup.jbk");
    await writeBackup(folder, file);
  });
  afterEach(async () => { await folder.teardown(); });

  const options = (overrides: Partial<ScanOptions> = {}): ScanOptions => ({ file, password: PASSWORD, sources: providerRestoreSources(folder.home), ...overrides });
  const sizeOf = async (relatives: string[]): Promise<number> => {
    const sizes = await Promise.all(relatives.map(async (relative) => (await fs.stat(path.join(folder.home, ".claude", relative))).size));
    return sizes.reduce((sum, size) => sum + size, 0);
  };

  it("lists each project with a readable folder: its folder, sessions, and the size of everything a restore writes for it", async () => {
    const result = await scanBackup(options());
    if (!result.ok) throw new Error(result.failure.code);
    expect(result.scan.projects).toEqual([
      { source: "claude-code", label: "Claude Code", key: seeded.appKey, folder: seeded.app, sessions: 2, bytes: await sizeOf(seeded.appFiles) },
      { source: "claude-code", label: "Claude Code", key: seeded.otherKey, folder: seeded.other, sessions: 1, bytes: await sizeOf(seeded.otherFiles) },
    ]);
    expect(result.scan.noFolder).toBe(1);
  });

  it("finds a folder whose `cwd` is split between two data segments", async () => {
    const transcript = await fs.readFile(path.join(folder.home, ".claude", seeded.otherFiles[0] ?? ""), "utf8");
    expect(transcript.indexOf("\"cwd\":\"")).toBe(SEGMENT - 3);
    const result = await scanBackup(options());
    expect(result.ok && result.scan.projects.map((project) => project.folder)).toContain(seeded.other);
  });

  it("keeps the session ids out of the projects, for the restore pass only", async () => {
    const result = await scanBackup(options());
    if (!result.ok) throw new Error(result.failure.code);
    const [app] = result.scan.projects;
    if (app === undefined) throw new Error("no project");
    for (const id of Object.values(SESSIONS)) expect(JSON.stringify(result.scan)).not.toContain(id);
    expect([...sessionIdsOf(app)].sort()).toEqual([SESSIONS.app, SESSIONS.appSplit]);
    expect(sessionIdsOf({ ...app })).toEqual(new Set());
  });

  it("summarises the stores it cannot restore as verify does", async () => {
    const result = await scanBackup(options());
    if (!result.ok) throw new Error(result.failure.code);
    expect(result.scan.notRestorable).toEqual([
      { label: "Codex", files: 1, bytes: 8, skipped: 0 },
      { label: "OpenCode", files: 0, bytes: 0, skipped: 0 },
      { label: "Jarbas", files: 1, bytes: 13, skipped: 0 },
    ]);
    expect(result.scan.restorable).toEqual(["Claude Code"]);
  });

  it("reports a wrong password and a stop, and finds no project with no rules", async () => {
    expect(await scanBackup(options({ password: "not the password" }))).toEqual({ ok: false, failure: { code: "read-failed", read: { code: "wrong-password" } } });
    const controller = new AbortController();
    controller.abort();
    expect(await scanBackup(options({ signal: controller.signal }))).toEqual({ ok: false, failure: { code: "interrupted" } });
    const none = await scanBackup(options({ sources: [] }));
    expect(none.ok && [none.scan.projects.length, none.scan.noFolder, none.scan.notRestorable.length, none.scan.restorable.length]).toEqual([0, 0, 4, 0]);
  });
});
