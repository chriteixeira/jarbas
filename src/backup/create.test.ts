import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupFolder, FAST_SCRYPT, PASSWORD, SMALL_CHUNK, readBack, seedStores } from "../../test/backup-fixtures.js";
import { providerBackupSources } from "../providers/backup.js";
import { createBackup } from "./create.js";
import type { CreateOptions } from "./create.js";
import { jarbasBackupSource } from "./jarbas-source.js";

describe("createBackup", () => {
  const folder = new BackupFolder();
  beforeEach(async () => { await folder.setup(); });
  afterEach(async () => {
    vi.restoreAllMocks();
    await folder.teardown();
  });

  const options = (overrides: Partial<CreateOptions> = {}): CreateOptions => ({
    file: path.join(folder.root, "backup.jbk"),
    sources: [...providerBackupSources(folder.home), jarbasBackupSource(folder.home)],
    home: folder.home, password: PASSWORD, now: () => new Date("2026-12-16T10:00:00.000Z"), platform: "darwin",
    scrypt: FAST_SCRYPT, chunkSize: SMALL_CHUNK,
    ...overrides,
  });

  it("round trip: the backup holds every kept file with its bytes, path, and mode, every folder with its mode, and nothing else", async () => {
    const { expected, folders } = await seedStores(folder);
    const result = await createBackup(options());
    expect(result.ok).toBe(true);
    const back = await readBack(options().file);
    expect(back.failure).toBeUndefined();
    expect([...back.files.keys()].sort()).toEqual([...expected.keys()].sort());
    for (const [key, want] of expected) {
      const stored = back.files.get(key);
      expect(stored?.data.equals(want.data), key).toBe(true);
      expect(stored?.mode, key).toBe(want.mode);
    }
    expect(Object.fromEntries(back.folders)).toEqual(Object.fromEntries(folders));
    const large = expected.get("claude-code:__store.db");
    expect(large && large.data.length > 2 * SMALL_CHUNK).toBe(true);
    expect(back.manifest).toMatchObject({
      format: 1, createdAt: "2026-12-16T10:00:00.000Z", platform: "darwin", home: folder.home,
      sources: [
        { id: "claude-code", label: "Claude Code", root: ".claude", mode: 0o700 },
        { id: "codex", label: "Codex", root: ".codex" },
        { id: "opencode", label: "OpenCode", root: ".local/share/opencode" },
        { id: "jarbas", label: "Jarbas", root: ".jarbas" },
      ],
    });
  });

  it("leaves out credentials, excluded entries, and links, and counts the links as skipped", async () => {
    const { excluded } = await seedStores(folder);
    const result = await createBackup(options());
    const back = await readBack(options().file);
    const stored = [...back.files.keys()].join("\n");
    for (const name of ["auth.json", ".credentials.json", "packages", "settings.json", "linked", "secret", "update.json", "lock", "logs_2", "snapshot", "bin/"]) {
      expect(stored, name).not.toContain(name);
    }
    for (const file of back.files.values()) expect(file.data.toString("utf8")).not.toContain("secret");
    expect(excluded.length).toBeGreaterThan(10);
    expect(result.ok && result.summary.sources.find((source) => source.label === "Claude Code")?.skipped).toBe(2);
    expect(back.totals?.sources.find((source) => source.id === "claude-code")?.skipped).toBe(2);
  });

  it("writes the archive with mode 0600 and summarises each source", async () => {
    await seedStores(folder);
    const result = await createBackup(options());
    expect((await fsp.stat(options().file)).mode & 0o777).toBe(0o600);
    if (!result.ok) throw new Error(result.failure.code);
    expect(result.summary.sources.map((source) => [source.label, source.files])).toEqual([["Claude Code", 5], ["Codex", 5], ["OpenCode", 2], ["Jarbas", 2]]);
    expect(result.summary.archiveBytes).toBe((await fsp.stat(options().file)).size);
    expect(await folder.listAll()).not.toContain("backup.jbk.partial");
  });

  it("refuses an existing file and leaves it unchanged", async () => {
    await seedStores(folder);
    await fsp.writeFile(options().file, "keep me");
    expect(await createBackup(options())).toEqual({ ok: false, failure: { code: "exists" } });
    expect(await fsp.readFile(options().file, "utf8")).toBe("keep me");
  });

  it("refuses an output inside a source root, also through a link to it", async () => {
    await seedStores(folder);
    expect(await createBackup(options({ file: path.join(folder.home, ".codex", "sessions", "b.jbk") }))).toEqual({ ok: false, failure: { code: "inside-source" } });
    expect(await createBackup(options({ file: path.join(folder.home, ".claude", "b.jbk") }))).toEqual({ ok: false, failure: { code: "inside-source" } });
    await fsp.symlink(path.join(folder.home, ".jarbas"), path.join(folder.root, "data-link"));
    expect(await createBackup(options({ file: path.join(folder.root, "data-link", "b.jbk") }))).toEqual({ ok: false, failure: { code: "inside-source" } });
  });

  it("refuses an empty backup (only excluded files), a missing folder, and a partial file in the way", async () => {
    await folder.write(".codex/auth.json", "token");
    await folder.write(".claude/.credentials.json", "token");
    expect(await createBackup(options())).toEqual({ ok: false, failure: { code: "empty" } });
    await folder.write(".jarbas/config.json", "{}");
    expect(await createBackup(options({ file: path.join(folder.root, "missing", "b.jbk") }))).toEqual({ ok: false, failure: { code: "no-folder" } });
    await fsp.writeFile(`${options().file}.partial`, "someone else's");
    expect(await createBackup(options())).toEqual({ ok: false, failure: { code: "partial-exists" } });
    expect(await fsp.readFile(`${options().file}.partial`, "utf8")).toBe("someone else's");
  });

  it("removes the partial file when interrupted", async () => {
    await seedStores(folder);
    const controller = new AbortController();
    controller.abort();
    expect(await createBackup(options({ signal: controller.signal }))).toEqual({ ok: false, failure: { code: "interrupted" } });
    expect((await folder.listAll()).filter((name) => name.startsWith("backup"))).toEqual([]);
  });

  it("removes the partial file when a write fails half way", async () => {
    await seedStores(folder);
    const real = fs.createWriteStream;
    vi.spyOn(fs, "createWriteStream").mockImplementationOnce((file, streamOptions) => {
      const stream = real(file, streamOptions);
      const write = stream.write.bind(stream) as (chunk: Buffer) => boolean;
      let writes = 0;
      stream.write = ((chunk: Buffer) => {
        writes += 1;
        if (writes < 3) return write(chunk);
        stream.destroy(Object.assign(new Error("disk full"), { code: "ENOSPC" }));
        return false;
      }) as typeof stream.write;
      return stream;
    });
    expect(await createBackup(options())).toEqual({ ok: false, failure: { code: "write-failed", errno: "ENOSPC" } });
    expect((await folder.listAll()).filter((name) => name.startsWith("backup"))).toEqual([]);
  });

  it("keeps a modification time from before 1970", async () => {
    await folder.write(".jarbas/catalog.json", "{}");
    const old = new Date("1965-06-01T00:00:00.000Z");
    await fsp.utimes(path.join(folder.home, ".jarbas", "catalog.json"), old, old);
    expect((await createBackup(options())).ok).toBe(true);
    const back = await readBack(options().file);
    expect(back.failure).toBeUndefined();
    expect(back.files.get("jarbas:catalog.json")?.mtimeMs).toBe(old.getTime());
  });

  it("stores a missing source as nothing, silently", async () => {
    await folder.write(".jarbas/catalog.json", "{}");
    const result = await createBackup(options());
    if (!result.ok) throw new Error(result.failure.code);
    expect(result.summary.sources.map((source) => [source.files, source.skipped])).toEqual([[0, 0], [0, 0], [0, 0], [1, 0]]);
  });
});
