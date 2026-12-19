import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupFolder, FAST_SCRYPT, PASSWORD, SESSIONS, filesBelow, seedProjects, writeBackup } from "../../test/backup-fixtures.js";
import type { SeededProjects } from "../../test/backup-fixtures.js";
import { CliHarness } from "../../test/cli-harness.js";
import { claudeProjectKey } from "../providers/claude/restore.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/screens/sessions/result.js";

/**
 * The Restore area's operations as `jarbas tui` wires them: the real scan and restore over a backup of a fake home, into the harness's own fake
 * home. The backup's cheap parameters come from the writer; the reader takes them from the file's header.
 */
describe("jarbas tui, the Restore area's backup operations", () => {
  const harness = new CliHarness();
  const folder = new BackupFolder();
  let seeded: SeededProjects;
  let file = "";

  beforeEach(async () => {
    await harness.setup();
    await folder.setup();
    seeded = await seedProjects(folder, claudeProjectKey);
    file = path.join(folder.root, "backup.jbk");
    await writeBackup(folder, file);
    // A real home always exists; the restore creates the store's folder in it, not the home itself.
    await fs.mkdir(harness.home, { recursive: true });
  });
  afterEach(async () => {
    await folder.teardown();
    await harness.teardown();
  });

  async function props(): Promise<TuiProps> {
    const runTui = vi.fn<(given: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
    await harness.program({ runTui, isTerminal: () => true, backupScrypt: FAST_SCRYPT }).parseAsync(["node", "jarbas", "tui"]);
    const given = runTui.mock.calls[0]?.[0];
    if (!given) throw new Error("the screen was not started");
    return given;
  }

  it("passes the folder Jarbas runs in, for a backup file typed as a relative path", async () => {
    expect((await props()).backup.cwd).toBe(harness.project);
  });

  it("scans with the password given, and restores the scan as it came back into the Claude Code store under the injected home, new files only", async () => {
    const { backup } = await props();
    const scanned = await backup.scan(file, PASSWORD, new AbortController().signal);
    if (!scanned.ok) throw new Error(scanned.failure.code);
    expect(scanned.scan.projects.map((item) => item.folder)).toEqual([seeded.app, seeded.other]);
    const app = scanned.scan.projects[0];
    if (app === undefined) throw new Error("no project");
    const result = await backup.restore({ file, password: PASSWORD, scan: scanned.scan, selections: [{ source: app.source, key: app.key, target: app.folder }] }, new AbortController().signal);
    expect(result).toEqual({ ok: true, summary: expect.anything() });
    const claude = path.join(harness.home, ".claude");
    expect(await filesBelow(claude)).toEqual([...seeded.appFiles].sort());
    expect(await filesBelow(claude)).toContain(`projects/${seeded.appKey}/${SESSIONS.app}.jsonl`);
  });

  it("refuses a copy of a scanned project, which has lost its sessions, and writes nothing", async () => {
    const { backup } = await props();
    const scanned = await backup.scan(file, PASSWORD, new AbortController().signal);
    if (!scanned.ok) throw new Error(scanned.failure.code);
    const copied = { ...scanned.scan, projects: scanned.scan.projects.map((item) => ({ ...item })) };
    const app = copied.projects[0];
    if (app === undefined) throw new Error("no project");
    const result = await backup.restore({ file, password: PASSWORD, scan: copied, selections: [{ source: app.source, key: app.key, target: app.folder }] }, new AbortController().signal);
    expect(result).toEqual({ ok: false, failure: { code: "unknown-project" } });
    expect(await filesBelow(path.join(harness.home, ".claude"))).toEqual([]);
  });

  it("answers a wrong password with its fixed code, and an aborted scan as stopped", async () => {
    const { backup } = await props();
    expect(await backup.scan(file, "not the password", new AbortController().signal)).toEqual({ ok: false, failure: { code: "read-failed", read: { code: "wrong-password" } } });
    const controller = new AbortController();
    controller.abort();
    expect(await backup.scan(file, PASSWORD, controller.signal)).toEqual({ ok: false, failure: { code: "interrupted" } });
  });

  it("checks a folder with the real check: a folder is one, a file or a missing path is not", async () => {
    const { backup } = await props();
    await fs.mkdir(seeded.app, { recursive: true });
    expect(await backup.folderExists(seeded.app)).toBe(true);
    expect(await backup.folderExists(file)).toBe(false);
    expect(await backup.folderExists(path.join(folder.root, "missing"))).toBe(false);
  });
});
