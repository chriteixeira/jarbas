import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupFolder, FAST_SCRYPT, PASSWORD, SMALL_CHUNK, seedStores } from "../../test/backup-fixtures.js";
import type { SeededStores } from "../../test/backup-fixtures.js";
import { CliHarness } from "../../test/cli-harness.js";
import type { CliDeps } from "./context.js";
import type { AskPassword, PasswordAnswer } from "./password-prompt.js";
import { BACKUP_TEXTS, formatSize } from "../backup/texts.js";

describe("jarbas backup", () => {
  const harness = new CliHarness();
  const folder = new BackupFolder();
  let stores: SeededStores;
  let passwordFile = "";
  beforeEach(async () => {
    await harness.setup();
    await folder.setup();
    stores = await seedStores(folder);
    passwordFile = path.join(folder.root, "password.txt");
    await fs.writeFile(passwordFile, `${PASSWORD}\n`);
  });
  afterEach(async () => {
    await folder.teardown();
    await harness.teardown();
  });

  const backupFile = (): string => path.join(folder.root, "backup.jbk");

  /** Answers the prompts in order and records what each asked. */
  function prompts(...answers: PasswordAnswer[]): { ask: AskPassword; asked: string[] } {
    const asked: string[] = [];
    const ask = vi.fn(async (prompt: string) => {
      asked.push(prompt);
      return answers.shift() ?? { kind: "cancelled" as const };
    });
    return { ask, asked };
  }

  const entered = (value: string): PasswordAnswer => ({ kind: "entered", value });

  const run = (args: string[], deps: CliDeps = {}): Promise<string> =>
    harness.run(["backup", ...args], { home: folder.home, cwd: folder.root, backupScrypt: FAST_SCRYPT, backupChunkSize: SMALL_CHUNK, askPassword: prompts().ask, ...deps });

  it("creates with --password-file, then verifies it, printing counts and sizes per source and the archive's size and name", async () => {
    const created = await run(["create", "backup.jbk", "--password-file", passwordFile]);
    const size = formatSize((await fs.stat(backupFile())).size);
    expect(harness.stderr).toBe(`${BACKUP_TEXTS.closeClis}\n`);
    expect(created.split("\n")).toEqual([
      expect.stringMatching(/^Claude Code: 5 files, \d+\.\d KB, 2 skipped$/),
      expect.stringMatching(/^Codex: 5 files, \d+ B$/),
      expect.stringMatching(/^OpenCode: 2 files, \d+ B$/),
      expect.stringMatching(/^Jarbas: 2 files, \d+ B$/),
      `Backup written: ${size}, backup.jbk`,
      "The backup also holds files of Codex, OpenCode and Jarbas. Only Claude Code sessions can be restored for now.",
      "",
    ]);
    // Verify has no disclaimer: it says nothing about restore.
    const verified = await run(["verify", "backup.jbk", "--password-file", passwordFile]);
    expect(verified).toBe(created.replace(`Backup written: ${size}, backup.jbk`, `Backup verified, every file checks: ${size}, backup.jbk`).replace(/The backup also holds.*\n/, ""));
  });

  it("names only the stores that have files in this backup in its disclaimer, and prints none when only Claude Code has files", async () => {
    for (const store of [".codex", ".local"]) await fs.rm(path.join(folder.home, store), { recursive: true, force: true });
    const some = await run(["create", "some.jbk", "--password-file", passwordFile]);
    expect(some.split("\n").slice(-3)).toEqual([expect.stringMatching(/^Backup written: /), "The backup also holds files of Jarbas. Only Claude Code sessions can be restored for now.", ""]);
    await fs.rm(path.join(folder.home, ".jarbas"), { recursive: true, force: true });
    const none = await run(["create", "none.jbk", "--password-file", passwordFile]);
    expect(none.split("\n").slice(-3)).toEqual([expect.stringMatching(/^Jarbas: no files$/), expect.stringMatching(/^Backup written: /), ""]);
    expect(none).not.toContain("also holds");
  });

  it("prints no path, folder name, or file name from the stores, and no password", async () => {
    await run(["create", "backup.jbk", "--password-file", passwordFile]);
    let output = harness.stdout + harness.stderr;
    await run(["verify", "backup.jbk", "--password-file", passwordFile]);
    output += harness.stdout + harness.stderr;
    const names = [...stores.expected.keys(), ...stores.excluded].flatMap((key) => {
      const relative = key.slice(key.indexOf(":") + 1);
      return [relative, path.posix.basename(relative)];
    });
    for (const name of [...names, folder.home, folder.root, ".claude", ".codex", "opencode/", "-work-app", PASSWORD]) expect(output, name).not.toContain(name);
  });

  it("asks twice on a terminal for create and once for verify", async () => {
    const create = prompts(entered(PASSWORD), entered(PASSWORD));
    await run(["create", "backup.jbk"], { askPassword: create.ask });
    expect(create.asked).toEqual([BACKUP_TEXTS.askNew, BACKUP_TEXTS.askAgain]);
    const verify = prompts(entered(PASSWORD));
    await run(["verify", "backup.jbk"], { askPassword: verify.ask });
    expect(verify.asked).toEqual([BACKUP_TEXTS.askExisting]);
  });

  it("refuses two different entries and a password that is too short, writing nothing", async () => {
    await expect(run(["create", "backup.jbk"], { askPassword: prompts(entered(PASSWORD), entered(`${PASSWORD}x`)).ask })).rejects.toThrow(BACKUP_TEXTS.mismatch);
    await expect(run(["create", "backup.jbk"], { askPassword: prompts(entered("short")).ask })).rejects.toThrow(BACKUP_TEXTS.tooShort);
    await fs.writeFile(passwordFile, "1234567\n");
    await expect(run(["create", "backup.jbk", "--password-file", passwordFile])).rejects.toThrow(BACKUP_TEXTS.tooShort);
    expect((await folder.listAll()).filter((name) => name.startsWith("backup"))).toEqual([]);
  });

  it("reads only the first line of the password file, without its line ending", async () => {
    await fs.writeFile(passwordFile, `${PASSWORD}\r\nsecond line\n`);
    await run(["create", "backup.jbk", "--password-file", passwordFile]);
    await run(["verify", "backup.jbk"], { askPassword: prompts(entered(PASSWORD)).ask });
    expect(harness.stdout).toContain("Backup verified");
    await expect(run(["verify", "backup.jbk", "--password-file", path.join(folder.root, "missing.txt")])).rejects.toThrow(BACKUP_TEXTS.passwordFile);
  });

  it("verify fails with one plain line on a wrong password and on a changed byte", async () => {
    await run(["create", "backup.jbk", "--password-file", passwordFile]);
    await expect(run(["verify", "backup.jbk"], { askPassword: prompts(entered("wrong password")).ask })).rejects.toThrow(new Error(BACKUP_TEXTS.read["wrong-password"]));
    const bytes = await fs.readFile(backupFile());
    bytes[200] = (bytes[200] ?? 0) ^ 0xff;
    await fs.writeFile(backupFile(), bytes);
    await expect(run(["verify", "backup.jbk", "--password-file", passwordFile])).rejects.toThrow(new Error(BACKUP_TEXTS.read.damaged));
    expect(harness.stdout).toBe("");
  });

  it("refuses an existing file, an output inside a store, and an empty backup before asking for a password", async () => {
    const asking = prompts(entered(PASSWORD), entered(PASSWORD));
    await fs.writeFile(backupFile(), "");
    await expect(run(["create", "backup.jbk"], { askPassword: asking.ask })).rejects.toThrow(BACKUP_TEXTS.create.exists);
    await expect(run(["create", path.join(folder.home, ".claude", "projects", "b.jbk")], { askPassword: asking.ask })).rejects.toThrow(BACKUP_TEXTS.create["inside-source"]);
    await expect(run(["create", "other.jbk"], { askPassword: asking.ask, home: path.join(folder.root, "empty-home") })).rejects.toThrow(BACKUP_TEXTS.create.empty);
    expect(asking.asked).toEqual([]);
    expect(harness.stderr).toBe("");
  });

  it("stops on Ctrl+C, removes the partial file, and releases the handler", async () => {
    const release = vi.fn();
    const onInterrupt = vi.fn((stop: () => void) => {
      stop();
      return release;
    });
    await expect(run(["create", "backup.jbk", "--password-file", passwordFile], { onInterrupt })).rejects.toThrow(BACKUP_TEXTS.create.interrupted);
    expect(onInterrupt).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect((await folder.listAll()).filter((name) => name.startsWith("backup"))).toEqual([]);
  });

  it("says so when there is no terminal to ask on, and when the prompt is cancelled", async () => {
    await expect(run(["create", "backup.jbk"], { askPassword: prompts({ kind: "no-terminal" }).ask })).rejects.toThrow(BACKUP_TEXTS.noTerminal);
    await expect(run(["create", "backup.jbk"], { askPassword: prompts({ kind: "cancelled" }).ask })).rejects.toThrow(BACKUP_TEXTS.cancelled);
  });

  it("has texts with no path and no em dash", () => {
    const all = JSON.stringify(BACKUP_TEXTS) + BACKUP_TEXTS.written("1 B", "x") + BACKUP_TEXTS.verified("1 B", "x");
    expect(all).not.toContain("—");
    expect(all).not.toMatch(/[~/\\]\w/);
  });
});
