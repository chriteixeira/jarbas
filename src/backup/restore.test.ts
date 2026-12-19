import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupFolder, OLD_TIME, PASSWORD, SEGMENT, SESSIONS, SMALL_CHUNK, filesBelow, seedProjects, writeBackup } from "../../test/backup-fixtures.js";
import type { SeededProjects } from "../../test/backup-fixtures.js";
import { claudeProjectKey } from "../providers/claude/restore.js";
import { providerRestoreSources } from "../providers/restore.js";
import { restoreBackup } from "./restore.js";
import type { RestoreOptions, RestoreSelection } from "./restore.js";
import { scanBackup } from "./scan.js";
import type { BackupScan } from "./scan.js";

describe("restoreBackup", () => {
  const folder = new BackupFolder();
  let seeded: SeededProjects;
  let file = "";
  let scan: BackupScan;
  /** The home the restore writes into, and its Claude Code store. */
  let home = "";
  let store = "";
  beforeEach(async () => {
    await folder.setup();
    seeded = await seedProjects(folder, claudeProjectKey);
    file = path.join(folder.root, "backup.jbk");
    await writeBackup(folder, file);
    const scanned = await scanBackup({ file, password: PASSWORD, sources: providerRestoreSources(folder.home) });
    if (!scanned.ok) throw new Error(scanned.failure.code);
    scan = scanned.scan;
    home = path.join(folder.root, "new-home");
    store = path.join(home, ".claude");
    await fs.mkdir(home);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await folder.teardown();
  });

  const select = (target: string, key = seeded.appKey): RestoreSelection => ({ source: "claude-code", key, target });
  const options = (selections: RestoreSelection[], overrides: Partial<RestoreOptions> = {}): RestoreOptions => ({
    file, password: PASSWORD, scan, selections, sources: providerRestoreSources(home), ...overrides,
  });
  const original = (relative: string): Promise<Buffer> => fs.readFile(path.join(folder.home, ".claude", relative));
  const restored = (relative: string): Promise<Buffer> => fs.readFile(path.join(store, relative));
  const leftovers = async (): Promise<string[]> => (await filesBelow(home)).filter((name) => name.includes(".jarbas-restore-"));

  it("restores a project to its own folder byte for byte, with modes and modification times, and only its sessions' other stores", async () => {
    const result = await restoreBackup(options([select(seeded.app)]));
    expect(result.ok).toBe(true);
    expect(await filesBelow(store)).toEqual([...seeded.appFiles].sort());
    for (const relative of seeded.appFiles) {
      expect((await restored(relative)).equals(await original(relative)), relative).toBe(true);
      const [before, after] = await Promise.all([fs.stat(path.join(folder.home, ".claude", relative)), fs.stat(path.join(store, relative))]);
      expect(after.mode & 0o777, relative).toBe(before.mode & 0o777);
      expect(after.mtimeMs, relative).toBe(before.mtimeMs);
    }
    expect((await fs.stat(path.join(store, seeded.appFiles[0] ?? ""))).mtimeMs).toBe(OLD_TIME.getTime());
    expect((await fs.stat(path.join(store, "projects", seeded.appKey))).mode & 0o777).toBe(0o750);
    expect((await fs.stat(store)).mode & 0o777).toBe(0o700);
    const bytes = (await Promise.all(seeded.appFiles.map(async (relative) => (await restored(relative)).length))).reduce((sum, size) => sum + size, 0);
    expect(result.summary).toEqual({
      projects: [{ source: "claude-code", label: "Claude Code", folder: seeded.app, target: seeded.app, files: seeded.appFiles.length, bytes, existing: 0, skipped: 0 }],
      files: seeded.appFiles.length, bytes, existing: 0, skipped: 0,
    });
    for (const relative of seeded.neverRestored) expect(await filesBelow(store), relative).not.toContain(relative);
  });

  it("restores into another folder: the project folder is renamed and every transcript's exact and nested `cwd` moves, nothing else", async () => {
    const target = path.join(folder.root, "moved", "app");
    const result = await restoreBackup(options([select(`${target}/`)]));
    expect(result.ok && result.summary.projects[0]?.target).toBe(target);
    const newKey = claudeProjectKey(target);
    const moved = (relative: string): string => relative.replace(`projects/${seeded.appKey}/`, `projects/${newKey}/`);
    expect(await filesBelow(store)).toEqual(seeded.appFiles.map(moved).sort());
    const swap = (text: string): string => text.replaceAll(`"cwd":"${seeded.app}"`, `"cwd":"${target}"`).replaceAll(`"cwd":"${seeded.app}/`, `"cwd":"${target}/`);
    for (const relative of seeded.appFiles) {
      const before = (await original(relative)).toString("utf8");
      const want = relative.startsWith("projects/") && relative.endsWith(".jsonl") ? swap(before) : before;
      expect((await restored(moved(relative))).toString("utf8"), relative).toBe(want);
    }
    const transcript = (await restored(moved(seeded.appFiles[0] ?? ""))).toString("utf8");
    expect(transcript).toContain(`"cwd":"${target}/sub"`);
    expect(transcript).toContain(`"cwd":"${seeded.app}ication"`);
    expect(transcript).toContain("\"cwd\":\"/elsewhere\"");
    expect(transcript).toContain(`\\"cwd\\":\\"${seeded.app}\\"`);
    expect((await restored(moved(seeded.appFiles[2] ?? ""))).toString("utf8")).toBe(`"cwd":"${seeded.app}"`);
  });

  it("rewrites a `cwd` split between two data segments", async () => {
    const split = seeded.appFiles[3] ?? "";
    expect((await original(split)).indexOf(`"cwd":"${seeded.app}"`)).toBe(SEGMENT - 9);
    const target = path.join(folder.root, "moved");
    await restoreBackup(options([select(target)]));
    const text = (await restored(split.replace(seeded.appKey, claudeProjectKey(target)))).toString("utf8");
    expect(text.indexOf(`"cwd":"${target}"`)).toBe(SEGMENT - 9);
    expect(text).toContain(`"cwd":"${target}/deeper"`);
    expect(text).not.toContain(seeded.app);
  });

  it("writes only new files: a file that is there is kept as it was and counted", async () => {
    const kept = path.join(store, seeded.appFiles[4] ?? "");
    await fs.mkdir(path.dirname(kept), { recursive: true });
    await fs.writeFile(kept, "mine");
    const first = await restoreBackup(options([select(seeded.app)]));
    expect(await fs.readFile(kept, "utf8")).toBe("mine");
    expect(first.summary).toMatchObject({ files: seeded.appFiles.length - 1, existing: 1, skipped: 0 });
    const again = await restoreBackup(options([select(seeded.app)]));
    expect(again.summary).toMatchObject({ files: 0, bytes: 0, existing: seeded.appFiles.length, skipped: 0 });
  });

  it("never writes through a link: a linked folder or file is skipped and counted, and what it points to is untouched", async () => {
    const elsewhere = path.join(folder.root, "elsewhere");
    await fs.mkdir(path.join(store, "projects"), { recursive: true });
    await fs.mkdir(elsewhere);
    await fs.symlink(elsewhere, path.join(store, "projects", seeded.appKey));
    await fs.mkdir(path.join(store, "file-history", SESSIONS.app), { recursive: true });
    const linkedFile = path.join(store, seeded.appFiles[5] ?? "");
    await fs.symlink(path.join(elsewhere, "target.txt"), linkedFile);
    const result = await restoreBackup(options([select(seeded.app)]));
    expect(result.summary).toMatchObject({ files: 1, existing: 0, skipped: seeded.appFiles.length - 1 });
    expect(await fs.readdir(elsewhere)).toEqual([]);
    expect((await fs.lstat(linkedFile)).isSymbolicLink()).toBe(true);
  });

  it("refuses a store root that is a link, writing nothing", async () => {
    await fs.mkdir(path.join(folder.root, "real-store"));
    await fs.symlink(path.join(folder.root, "real-store"), store);
    expect(await restoreBackup(options([select(seeded.app)]))).toEqual({ ok: false, failure: { code: "unsafe-store" } });
    expect(await filesBelow(path.join(folder.root, "real-store"))).toEqual([]);
  });

  it("refuses an unknown project, a copied project (its session ids are lost), a relative folder, and a project or folder named twice, before writing", async () => {
    expect(await restoreBackup(options([select(seeded.app, seeded.goneKey)]))).toEqual({ ok: false, failure: { code: "unknown-project" } });
    const copied = { ...scan, projects: scan.projects.map((project) => ({ ...project })) };
    expect(await restoreBackup(options([select(seeded.app)], { scan: copied }))).toEqual({ ok: false, failure: { code: "unknown-project" } });
    expect(await restoreBackup(options([select("work/app")]))).toEqual({ ok: false, failure: { code: "bad-target" } });
    expect(await restoreBackup(options([select(seeded.app), select(path.join(folder.root, "b"))]))).toEqual({ ok: false, failure: { code: "duplicate" } });
    expect(await restoreBackup(options([select(seeded.app), select(seeded.app, seeded.otherKey)]))).toEqual({ ok: false, failure: { code: "duplicate" } });
    expect(await filesBelow(home)).toEqual([]);
  });

  it("restores several projects, each with its own sessions' stores", async () => {
    const result = await restoreBackup(options([select(seeded.other, seeded.otherKey), select(seeded.app)]));
    expect(result.summary?.projects.map((project) => [project.folder, project.files])).toEqual([[seeded.other, 2], [seeded.app, seeded.appFiles.length]]);
    expect(await filesBelow(store)).toEqual([...seeded.appFiles, ...seeded.otherFiles].sort());
  });

  it("stops on a damaged backup: the files placed before stay, the one being written is removed", async () => {
    // A large random file last in the project, so 90% into the backup falls inside its bytes, past what the reader buffers ahead.
    const big = `projects/${seeded.appKey}/zz-big.bin`;
    await folder.write(`.claude/${big}`, randomBytes(40 * SMALL_CHUNK));
    await fs.rm(file);
    await writeBackup(folder, file);
    const bytes = await fs.readFile(file);
    const middle = Math.floor(bytes.length * 0.9);
    bytes[middle] = (bytes[middle] ?? 0) ^ 0xff;
    await fs.writeFile(file, bytes);
    const opened = vi.spyOn(fs, "open");
    const result = await restoreBackup(options([select(seeded.app)]));
    expect(!result.ok && result.failure).toEqual({ code: "read-failed", read: { code: "damaged" } });
    const before = seeded.appFiles.filter((relative) => !relative.startsWith("session-env/"));
    expect(result.summary?.files).toBe(before.length);
    expect(await filesBelow(store)).toEqual([...before].sort());
    expect(opened.mock.calls.filter(([name]) => String(name).includes(".jarbas-restore-"))).toHaveLength(before.length + 1);
    expect(await leftovers()).toEqual([]);
  });

  it("stops on Ctrl+C and on a failed write, keeping the files placed and removing the temporary file", async () => {
    const controller = new AbortController();
    const link = fs.link.bind(fs);
    vi.spyOn(fs, "link").mockImplementationOnce(async (from, to) => {
      await link(from, to);
      controller.abort();
    });
    const stopped = await restoreBackup(options([select(seeded.app)], { signal: controller.signal }));
    expect(!stopped.ok && stopped.failure).toEqual({ code: "interrupted" });
    expect(stopped.summary?.files).toBe(1);
    expect(await filesBelow(store)).toHaveLength(1);
    vi.spyOn(fs, "link").mockRejectedValueOnce(Object.assign(new Error("no space left"), { code: "ENOSPC" }));
    const failed = await restoreBackup(options([select(seeded.app)]));
    expect(!failed.ok && failed.failure).toEqual({ code: "write-failed", errno: "ENOSPC" });
    expect(failed.summary).toMatchObject({ files: 0, existing: 1 });
    expect(await leftovers()).toEqual([]);
  });
});
