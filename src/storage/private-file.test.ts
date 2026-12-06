import { constants as fsConstants, readFileSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOOT_MARGIN_MS, BREAKER_STALE_MS, UNREADABLE_LOCK_STALE_MS } from "./lock-file.js";
import type { LockClock } from "./lock-file.js";
import { ABANDONED_TEMPORARY_MS, mutatePrivateFile, readPrivateFile } from "./private-file.js";

const DEAD_PID = 4_000_001;
const LIVE_PID = 4_000_002;
const NOW = Date.parse("2026-11-26T12:00:00.000Z");
const UPTIME_SECONDS = 86_400; // Booted a day before NOW.
const BOOT = NOW - UPTIME_SECONDS * 1000;
const CLOCK: LockClock = { now: () => NOW, uptime: () => UPTIME_SECONDS };

describe("mutatePrivateFile lock", () => {
  let temporary: string;
  let file: string;
  let lock: string;
  let breaker: string;

  beforeEach(async () => {
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), "mp-"));
    file = path.join(temporary, "data", "thing.json");
    lock = `${file}.lock`;
    breaker = `${lock}.break`;
    await fs.mkdir(path.dirname(file));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(temporary, { recursive: true, force: true });
  });

  /** Pretends that only `alive` PIDs exist; any other PID is gone (ESRCH). A live process of another user gives EPERM. */
  function fakeProcesses(alive: number[], foreign: number[] = []) {
    const real = process.kill.bind(process);
    return vi.spyOn(process, "kill").mockImplementation((pid: number, signal?: string | number) => {
      if (signal !== 0) return real(pid, signal);
      if (foreign.includes(pid)) throw Object.assign(new Error("EPERM"), { code: "EPERM" });
      if (pid === process.pid || alive.includes(pid)) return true;
      throw Object.assign(new Error("ESRCH"), { code: "ESRCH" });
    });
  }

  /** Writes a file whose modification time is `ageMs` before the injected `NOW`. */
  async function writeAged(target: string, content: string, ageMs = 0): Promise<void> {
    await fs.writeFile(target, content, { mode: 0o600 });
    const when = new Date(NOW - ageMs);
    await fs.utimes(target, when, when);
  }

  const owner = (pid: number, createdMs = NOW - 1000): string => JSON.stringify({ pid, createdAt: new Date(createdMs).toISOString() });
  const write = (text = "x", clock: LockClock = CLOCK): Promise<string> => mutatePrivateFile(file, "Thing", () => ({ result: "done", next: text }), { clock });
  const exists = (target: string): Promise<boolean> => fs.lstat(target).then(() => true, () => false);

  it("writes its own PID and a creation time into the lock while it holds it, and removes it afterwards", async () => {
    let held: unknown;
    await mutatePrivateFile(file, "Thing", () => {
      held = JSON.parse(readFileSync(lock, "utf8"));
      return { result: 1 };
    }, { clock: CLOCK });
    expect(held).toEqual({ pid: process.pid, createdAt: new Date(NOW).toISOString() });
    expect(await exists(lock)).toBe(false);
  });

  it("does not remove, on release, a lock that no longer holds its own record", async () => {
    const foreign = owner(LIVE_PID);
    await mutatePrivateFile(file, "Thing", () => {
      writeFileSync(lock, foreign); // Someone else replaced the lock while this writer worked.
      return { result: 1, next: "x" };
    }, { clock: CLOCK });
    expect(readFileSync(lock, "utf8")).toBe(foreign);
  });

  it("does not remove, on release, a lock that holds someone else's record, even an empty one", async () => {
    await mutatePrivateFile(file, "Thing", () => ({ result: 1 }), { clock: CLOCK });
    await mutatePrivateFile(file, "Thing", () => {
      writeFileSync(lock, "");
      return { result: 1 };
    }, { clock: CLOCK });
    expect(readFileSync(lock, "utf8")).toBe("");
  });

  it("replaces a lock whose PID is no longer alive, and finishes the write", async () => {
    fakeProcesses([]);
    await writeAged(lock, owner(DEAD_PID));
    expect(await write("fresh")).toBe("done");
    expect(await fs.readFile(file, "utf8")).toBe("fresh");
    expect(await exists(lock)).toBe(false);
    expect(await exists(breaker)).toBe(false);
  });

  it("replaces a dead PID's lock whatever its age, even a brand new one", async () => {
    fakeProcesses([]);
    await writeAged(lock, owner(DEAD_PID, NOW), 0);
    await expect(write()).resolves.toBe("done");
  });

  it("respects a lock whose PID is alive, however old it is, and leaves it untouched", async () => {
    fakeProcesses([LIVE_PID]);
    const old = owner(LIVE_PID, BOOT + 1000);
    await writeAged(lock, old, 10 * 24 * 3600 * 1000);
    await expect(write()).rejects.toThrow(`Thing is locked: ${lock}`);
    expect(await fs.readFile(lock, "utf8")).toBe(old);
    expect(await exists(file)).toBe(false);
    expect(await exists(breaker)).toBe(false);
  });

  it("treats EPERM as alive", async () => {
    fakeProcesses([], [LIVE_PID]);
    await writeAged(lock, owner(LIVE_PID), 120_000);
    await expect(write()).rejects.toThrow("is locked");
    expect(await fs.readFile(lock, "utf8")).toBe(owner(LIVE_PID));
  });

  describe("a lock created before the machine booted", () => {
    it("is replaced even when its PID is alive now, because the PID may have been reused", async () => {
      fakeProcesses([LIVE_PID]);
      await writeAged(lock, owner(LIVE_PID, BOOT - BOOT_MARGIN_MS - 60_000));
      await expect(write("after reboot")).resolves.toBe("done");
      expect(await fs.readFile(file, "utf8")).toBe("after reboot");
    });

    it("is respected when it was created after boot, or within the margin before it", async () => {
      fakeProcesses([LIVE_PID]);
      for (const created of [BOOT + 1000, BOOT, BOOT - BOOT_MARGIN_MS + 1000]) {
        await writeAged(lock, owner(LIVE_PID, created));
        await expect(write()).rejects.toThrow("is locked");
        await fs.unlink(lock);
      }
    });

    it("ignores an unreadable creation time and goes by the PID", async () => {
      fakeProcesses([LIVE_PID]);
      await writeAged(lock, JSON.stringify({ pid: LIVE_PID, createdAt: "not a date" }));
      await expect(write()).rejects.toThrow("is locked");
    });
  });

  it("respects an unparseable lock that is fresh", async () => {
    fakeProcesses([]);
    for (const content of ["", "owned by another writer", "{\"pid\":", "{\"pid\":\"7\"}", "{\"pid\":-3,\"createdAt\":\"x\"}", "{\"pid\":1.5,\"createdAt\":\"x\"}"]) {
      await writeAged(lock, content);
      await expect(write()).rejects.toThrow("is locked");
      expect(await fs.readFile(lock, "utf8")).toBe(content);
      await fs.unlink(lock);
    }
  });

  it("replaces an unparseable lock only once it is older than 30 seconds, by the injected clock", async () => {
    fakeProcesses([]);
    for (const [age, replaced] of [[UNREADABLE_LOCK_STALE_MS - 1, false], [UNREADABLE_LOCK_STALE_MS, false], [UNREADABLE_LOCK_STALE_MS + 1, true]] as const) {
      await writeAged(lock, "", age);
      if (replaced) {
        await expect(write("after old")).resolves.toBe("done");
        expect(await fs.readFile(file, "utf8")).toBe("after old");
      } else {
        await expect(write()).rejects.toThrow("is locked");
        await fs.unlink(lock);
      }
    }
    await writeAged(lock, "garbage that is not json", 120_000);
    await expect(write()).resolves.toBe("done");
  });

  it("retries only once: a lock that comes back after the removal is respected, and is not removed", async () => {
    fakeProcesses([]);
    await writeAged(lock, owner(DEAD_PID));
    const real = fs.unlink.bind(fs);
    const unlink = vi.spyOn(fs, "unlink").mockImplementation(async (target) => {
      await real(target);
      if (target === lock) await fs.writeFile(lock, owner(LIVE_PID), { mode: 0o600 }); // Another writer wins the race.
    });
    await expect(write()).rejects.toThrow("is locked");
    expect(unlink.mock.calls.filter(([target]) => target === lock)).toHaveLength(1);
    expect(await fs.readFile(lock, "utf8")).toBe(owner(LIVE_PID));
    expect(await exists(breaker)).toBe(false);
  });

  it("lets only one process break an abandoned lock: a writer that cannot get the breaker fails and touches nothing", async () => {
    fakeProcesses([]);
    await writeAged(lock, owner(DEAD_PID));
    const real = fs.unlink.bind(fs);
    let second: unknown;
    vi.spyOn(fs, "unlink").mockImplementation(async (target) => {
      if (target === lock && second === undefined) {
        // A second writer arrives while the first is about to remove the abandoned lock.
        second = await write("second").catch((error: unknown) => error);
      }
      await real(target);
    });
    await expect(write("first")).resolves.toBe("done");
    expect(second).toBeInstanceOf(Error);
    expect((second as Error).message).toContain("is locked");
    expect(await fs.readFile(file, "utf8")).toBe("first");
    expect(await exists(lock)).toBe(false);
    expect(await exists(breaker)).toBe(false);
  });

  it("does not steal a live writer's lock that replaced the abandoned one between the check and the removal", async () => {
    fakeProcesses([LIVE_PID]);
    await writeAged(lock, owner(DEAD_PID));
    const real = fs.unlink.bind(fs);
    vi.spyOn(fs, "unlink").mockImplementation(async (target) => {
      await real(target);
      if (target === lock) await fs.writeFile(lock, owner(LIVE_PID), { mode: 0o600 });
    });
    await expect(write()).rejects.toThrow("is locked");
    expect(await fs.readFile(lock, "utf8")).toBe(owner(LIVE_PID));
  });

  it("fails with the locked error when the breaker is held by another process, and leaves lock and breaker alone", async () => {
    fakeProcesses([]);
    await writeAged(lock, owner(DEAD_PID));
    await writeAged(breaker, "", 1000);
    await expect(write()).rejects.toThrow("is locked");
    expect(await fs.readFile(lock, "utf8")).toBe(owner(DEAD_PID));
    expect(await exists(breaker)).toBe(true);
  });

  it("removes a breaker older than 10 seconds and retries once", async () => {
    fakeProcesses([]);
    await writeAged(lock, owner(DEAD_PID));
    await writeAged(breaker, "", BREAKER_STALE_MS + 1);
    await expect(write("after stale breaker")).resolves.toBe("done");
    expect(await exists(breaker)).toBe(false);
    expect(await fs.readFile(file, "utf8")).toBe("after stale breaker");
  });

  it("keeps a breaker that is exactly 10 seconds old, and one that is not a regular file", async () => {
    fakeProcesses([]);
    await writeAged(lock, owner(DEAD_PID));
    await writeAged(breaker, "", BREAKER_STALE_MS);
    await expect(write()).rejects.toThrow("is locked");
    await fs.unlink(breaker);
    await fs.mkdir(breaker);
    await expect(write()).rejects.toThrow("is locked");
    expect((await fs.lstat(breaker)).isDirectory()).toBe(true);
  });

  it("does not follow a symlink as the lock, and leaves it and its target alone", async () => {
    fakeProcesses([]);
    const target = path.join(temporary, "elsewhere");
    await fs.writeFile(target, owner(DEAD_PID));
    await fs.symlink(target, lock);
    await expect(write()).rejects.toThrow("is locked");
    expect((await fs.lstat(lock)).isSymbolicLink()).toBe(true);
    expect(await fs.readFile(target, "utf8")).toBe(owner(DEAD_PID));
  });

  describe("a lock path that is not a regular file", () => {
    // A FIFO would hang an open for ever. It cannot be made here without starting `mkfifo`, which the
    // test rules do not allow, so a directory and a unix socket (also not regular, and also refused by
    // the lstat check) stand in, and the test checks that the lock path is never opened for reading.
    function readOpensOf(target: string, open: ReturnType<typeof vi.spyOn>): number {
      return open.mock.calls.filter((call: unknown[]) => call[0] === target && typeof call[1] === "number").length;
    }

    it("leaves a directory alone, without opening it, and fails with the locked error", async () => {
      await fs.mkdir(lock);
      const open = vi.spyOn(fs, "open");
      await expect(write()).rejects.toThrow("is locked");
      expect(readOpensOf(lock, open)).toBe(0);
      expect((await fs.lstat(lock)).isDirectory()).toBe(true);
      expect(await exists(breaker)).toBe(false);
    });

    it("leaves a unix socket alone, without opening it, and fails with the locked error", async () => {
      const socket = net.createServer();
      await new Promise<void>((resolve) => { socket.listen(lock, resolve); });
      try {
        const open = vi.spyOn(fs, "open");
        await expect(write()).rejects.toThrow("is locked");
        expect(readOpensOf(lock, open)).toBe(0);
        expect((await fs.lstat(lock)).isSocket()).toBe(true);
      } finally {
        await new Promise<void>((resolve) => { socket.close(() => { resolve(); }); });
      }
    });

    it("opens a regular lock without blocking and refusing symlinks", async () => {
      fakeProcesses([]);
      await writeAged(lock, owner(DEAD_PID));
      const open = vi.spyOn(fs, "open");
      await write();
      const flags = open.mock.calls.filter((call) => call[0] === lock && typeof call[1] === "number").map((call) => call[1] as number);
      expect(flags).toHaveLength(2);
      for (const flag of flags) expect(flag & (fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK)).toBe(fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
    });
  });

  it("gives the short error text and no longer says stale locks need manual inspection", async () => {
    await writeAged(lock, "owned by another writer");
    const error = await write().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(`Thing is locked: ${lock}. Retry in a moment; if no Jarbas is running, delete that file.`);
    expect((error as Error).message).not.toContain("manual inspection");
  });

  describe("abandoned temporary files", () => {
    const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const temporaryName = (n: number, name = "thing.json"): string => path.join(path.dirname(file), `.${name}.${id(n)}.tmp`);

    it("removes this target's temporary files older than 60 seconds while it holds the lock, and keeps the rest", async () => {
      const old = temporaryName(1);
      const young = temporaryName(2);
      const exactly = temporaryName(3);
      const other = temporaryName(4, "other.json");
      const unrelated = path.join(path.dirname(file), ".thing.json.notes.tmp");
      await writeAged(old, "a", ABANDONED_TEMPORARY_MS + 1000);
      await writeAged(young, "b", ABANDONED_TEMPORARY_MS - 1000);
      await writeAged(exactly, "c", ABANDONED_TEMPORARY_MS);
      await writeAged(other, "d", ABANDONED_TEMPORARY_MS * 10);
      await writeAged(unrelated, "e", ABANDONED_TEMPORARY_MS * 10);
      await write("next");
      expect(await exists(old)).toBe(false);
      expect(await exists(young)).toBe(true);
      expect(await exists(exactly)).toBe(true);
      expect(await exists(other)).toBe(true);
      expect(await exists(unrelated)).toBe(true);
      expect(await fs.readFile(file, "utf8")).toBe("next");
    });

    it("removes them also when the change writes nothing, and never follows a symlink named like one", async () => {
      const old = temporaryName(5);
      const link = temporaryName(6);
      const target = path.join(temporary, "target");
      await fs.writeFile(target, "keep");
      await writeAged(old, "a", ABANDONED_TEMPORARY_MS * 2);
      await fs.symlink(target, link);
      await mutatePrivateFile(file, "Thing", () => ({ result: 1 }), { clock: CLOCK });
      expect(await exists(old)).toBe(false);
      expect(await fs.readFile(target, "utf8")).toBe("keep");
      expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
    });
  });
});

describe("mutatePrivateFile data directory mode", () => {
  let temporary: string;
  let directory: string;
  let file: string;

  beforeEach(async () => {
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-private-mode-"));
    directory = path.join(temporary, ".jarbas");
    file = path.join(directory, "thing.json");
    await fs.mkdir(directory);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(temporary, { recursive: true, force: true });
  });

  const modeOf = async (target: string): Promise<number> => (await fs.stat(target)).mode & 0o777;
  const write = (managedDirectory?: string): Promise<string> => mutatePrivateFile(file, "Thing", () => ({ result: "done", next: "x" }), { managedDirectory });

  it.each([0o755, 0o750, 0o770, 0o701])("tightens the managed directory from %o to 0700", async (mode) => {
    await fs.chmod(directory, mode);
    await write(directory);
    expect(await modeOf(directory)).toBe(0o700);
  });

  it("leaves a directory that is already 0700 alone", async () => {
    await fs.chmod(directory, 0o700);
    const chmod = vi.spyOn(fs, "chmod");
    await write(directory);
    expect(chmod).not.toHaveBeenCalled();
  });

  it("never changes the directory of a custom path", async () => {
    await fs.chmod(directory, 0o755);
    await write(undefined);
    expect(await modeOf(directory)).toBe(0o755);
    await write(path.join(temporary, "some-other-directory"));
    expect(await modeOf(directory)).toBe(0o755);
  });

  it("does not change a directory the current user does not own", async () => {
    await fs.chmod(directory, 0o755);
    const uid = process.getuid?.() ?? 0;
    vi.spyOn(process, "getuid").mockReturnValue(uid + 1);
    await write(directory);
    expect(await modeOf(directory)).toBe(0o755);
  });

  it("writes the file itself with mode 0600 after tightening the directory", async () => {
    await fs.chmod(directory, 0o755);
    await write(directory);
    expect(await modeOf(file)).toBe(0o600);
  });
});

describe("readPrivateFile", () => {
  let temporary: string;

  beforeEach(async () => {
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), "rp-"));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(temporary, { recursive: true, force: true });
  });

  it("opens the file without blocking and refusing symlinks", async () => {
    const file = path.join(temporary, "thing.json");
    await fs.writeFile(file, "text", { mode: 0o600 });
    const open = vi.spyOn(fs, "open");
    expect(await readPrivateFile(file, "Thing")).toBe("text");
    const flags = open.mock.calls.filter((call) => call[0] === file).map((call) => call[1] as number);
    expect(flags).toHaveLength(1);
    for (const flag of flags) expect(flag & (fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK)).toBe(fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
  });

  it("checks the opened file again and refuses one that is not a regular file, as when a FIFO is swapped in after the first check", async () => {
    // A FIFO is not made here (an open of it without O_NONBLOCK would hang the worker). A directory stands
    // in, and the first check is made to see a regular file, so only the check on the opened file can refuse.
    const swapped = path.join(temporary, "swapped");
    await fs.mkdir(swapped);
    const lstat = fs.lstat.bind(fs);
    vi.spyOn(fs, "lstat").mockImplementation(async (target, ...rest) => {
      const stat = await lstat(target, ...rest);
      return target === swapped ? Object.assign(stat, { isFile: () => true }) : stat;
    });
    await expect(readPrivateFile(swapped, "Thing")).rejects.toThrow("Thing target is not a regular file");
  });
});
