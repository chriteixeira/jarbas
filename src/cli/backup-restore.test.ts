import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupFolder, FAST_SCRYPT, PASSWORD, SESSIONS, SMALL_CHUNK, filesBelow, seedProjects, writeBackup } from "../../test/backup-fixtures.js";
import type { SeededProjects } from "../../test/backup-fixtures.js";
import { CliHarness } from "../../test/cli-harness.js";
import { claudeProjectKey } from "../providers/claude/restore.js";
import type { CliDeps } from "./context.js";
import type { AskPassword } from "./password-prompt.js";
import { BACKUP_TEXTS, formatSize } from "../backup/texts.js";

describe("jarbas backup list and restore", () => {
  const harness = new CliHarness();
  const folder = new BackupFolder();
  let seeded: SeededProjects;
  let passwordFile = "";
  /** The home a restore writes into. */
  let home = "";
  beforeEach(async () => {
    await harness.setup();
    await folder.setup();
    seeded = await seedProjects(folder, claudeProjectKey);
    await writeBackup(folder, path.join(folder.root, "backup.jbk"));
    passwordFile = path.join(folder.root, "password.txt");
    await fs.writeFile(passwordFile, `${PASSWORD}\n`);
    home = path.join(folder.root, "new-home");
    await fs.mkdir(home);
    await fs.mkdir(seeded.app, { recursive: true });
  });
  afterEach(async () => {
    await folder.teardown();
    await harness.teardown();
  });

  const asking = (): { ask: AskPassword; asked: string[] } => {
    const asked: string[] = [];
    return { asked, ask: vi.fn(async (prompt: string) => { asked.push(prompt); return { kind: "entered" as const, value: PASSWORD }; }) };
  };

  const run = (args: string[], deps: CliDeps = {}): Promise<string> =>
    harness.run(["backup", ...args], { home, cwd: folder.root, backupScrypt: FAST_SCRYPT, backupChunkSize: SMALL_CHUNK, askPassword: asking().ask, ...deps });

  const withPassword = ["--password-file", "password.txt"];
  const sizeOf = async (relatives: string[], root = path.join(folder.home, ".claude")): Promise<string> =>
    formatSize((await Promise.all(relatives.map(async (relative) => (await fs.stat(path.join(root, relative))).size))).reduce((sum, size) => sum + size, 0));

  it("lists the restorable projects with their folder, sessions, and size, then the one-line disclaimer", async () => {
    const output = await run(["list", "backup.jbk", ...withPassword]);
    expect(output.split("\n")).toEqual([
      `${seeded.app}: 2 sessions, ${await sizeOf(seeded.appFiles)}`,
      `${seeded.other}: 1 session, ${await sizeOf(seeded.otherFiles)}`,
      "1 project with no readable folder, cannot be restored.",
      "The backup also holds files of Codex and Jarbas. Only Claude Code sessions can be restored for now.",
      "",
    ]);
  });

  it("restores a project into its folder and prints what it wrote and kept", async () => {
    const output = await run(["restore", "backup.jbk", "--project", `${seeded.app}/`, ...withPassword]);
    const size = await sizeOf(seeded.appFiles);
    expect(output.split("\n")).toEqual([
      `${seeded.app}: ${seeded.appFiles.length} files restored, ${size}, 0 already there`,
      `Total: ${seeded.appFiles.length} files restored, ${size}, 0 already there`,
      "",
    ]);
    expect(await filesBelow(path.join(home, ".claude"))).toEqual([...seeded.appFiles].sort());
    const again = await run(["restore", "backup.jbk", "--project", seeded.app, ...withPassword]);
    expect(again.split("\n")[1]).toBe(`Total: 0 files restored, 0 B, ${seeded.appFiles.length} already there`);
  });

  it("restores into the folder given with --as, and counts a link in the way as skipped", async () => {
    const moved = path.join(folder.root, "moved");
    await fs.mkdir(moved);
    const historyFile = path.join(home, ".claude", "file-history", SESSIONS.app, "abc123@v1");
    await fs.mkdir(path.dirname(historyFile), { recursive: true });
    await fs.symlink(path.join(folder.root, "nowhere"), historyFile);
    const output = await run(["restore", "backup.jbk", "--project", seeded.app, "--as", "moved", ...withPassword]);
    const files = seeded.appFiles.length - 1;
    const store = path.join(home, ".claude");
    const size = await sizeOf((await filesBelow(store)).filter((relative) => !relative.startsWith("file-history/")), store);
    expect(output.split("\n")).toEqual([
      `${seeded.app} as ${moved}: ${files} files restored, ${size}, 0 already there, 1 skipped`,
      `Total: ${files} files restored, ${size}, 0 already there, 1 skipped`,
      BACKUP_TEXTS.restore.skippedWhy,
      "",
    ]);
    expect(await filesBelow(path.join(home, ".claude", "projects", claudeProjectKey(moved)))).toHaveLength(5);
  });

  it("refuses before asking the password: no project, --as with several, a missing folder, a relative folder", async () => {
    const prompt = asking();
    const refused = async (args: string[], text: string): Promise<void> => {
      await expect(run(["restore", "backup.jbk", ...args], { askPassword: prompt.ask })).rejects.toThrow(new Error(text));
    };
    await refused([], BACKUP_TEXTS.restore.needsProject);
    await refused(["--project", seeded.app, "--project", seeded.other, "--as", "x"], BACKUP_TEXTS.restore.asNeedsOne);
    await refused(["--project", seeded.other], BACKUP_TEXTS.restore.noFolder);
    await refused(["--project", seeded.app, "--as", "missing"], BACKUP_TEXTS.restore.noAsFolder);
    await refused(["--project", "work/app"], BACKUP_TEXTS.restore["unknown-project"]);
    expect(prompt.asked).toEqual([]);
  });

  it("refuses a folder that is no project of the backup, writing nothing", async () => {
    await expect(run(["restore", "backup.jbk", "--project", folder.root, ...withPassword])).rejects.toThrow(new Error(BACKUP_TEXTS.restore["unknown-project"]));
    expect(await filesBelow(home)).toEqual([]);
  });

  it("fails with one plain line on a wrong password, and stops on Ctrl+C, releasing the handler", async () => {
    await fs.writeFile(passwordFile, "not the password\n");
    await expect(run(["list", "backup.jbk", ...withPassword])).rejects.toThrow(new Error(BACKUP_TEXTS.read["wrong-password"]));
    await fs.writeFile(passwordFile, `${PASSWORD}\n`);
    const release = vi.fn();
    const onInterrupt = vi.fn((stop: () => void) => {
      stop();
      return release;
    });
    await expect(run(["restore", "backup.jbk", "--project", seeded.app, ...withPassword], { onInterrupt })).rejects.toThrow(new Error(BACKUP_TEXTS.scanStopped));
    expect(release).toHaveBeenCalledTimes(1);
    expect(harness.stdout).toBe("");
    expect(await filesBelow(home)).toEqual([]);
  });

  it("names the store's refusal and prints no project line when nothing was done", async () => {
    await fs.symlink(path.join(folder.root, "nowhere"), path.join(home, ".claude"));
    await expect(run(["restore", "backup.jbk", "--project", seeded.app, ...withPassword])).rejects.toThrow(new Error(BACKUP_TEXTS.restore["unsafe-store"]));
    expect(harness.stdout).toBe("");
  });

  it("prints project folders but no session id, project folder name, store file name, or password", async () => {
    let output = await run(["list", "backup.jbk", ...withPassword]);
    output += await run(["restore", "backup.jbk", "--project", seeded.app, ...withPassword]);
    output += harness.stderr;
    const names = [...seeded.appFiles, ...seeded.neverRestored].map((relative) => path.posix.basename(relative));
    for (const secret of [...Object.values(SESSIONS), seeded.appKey, seeded.otherKey, seeded.goneKey, ...names, "/somewhere/else", PASSWORD]) expect(output, secret).not.toContain(secret);
  });
});
