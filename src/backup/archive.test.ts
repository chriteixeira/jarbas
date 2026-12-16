import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BackupFolder, FAST_SCRYPT, PASSWORD, SMALL_CHUNK, readBack } from "../../test/backup-fixtures.js";
import { writeArchive } from "./archive.js";
import { HEADER_LENGTH } from "./frame.js";
import type { ArchiveEvent, Manifest } from "./records.js";

const FULL_FRAME = 5 + SMALL_CHUNK + 16;
const sha256 = (data: Buffer): Buffer => createHash("sha256").update(data).digest();

const MANIFEST: Manifest = {
  format: 1, jarbasVersion: "0.1.1", createdAt: "2026-12-16T10:00:00.000Z", platform: "linux", home: "/home/someone",
  sources: [{ id: "codex", label: "Codex", root: ".codex" }],
};

function fileEvents(relative: string, data: Buffer, hash = sha256(data)): ArchiveEvent[] {
  return [
    { kind: "file", file: { source: "codex", path: relative, mode: 0o644, mtimeMs: 0 } },
    { kind: "data", data },
    { kind: "file-end", size: data.length, sha256: hash },
  ];
}

function endEvent(files: number, bytes: number): ArchiveEvent {
  return { kind: "end", totals: { files, bytes, sources: [{ id: "codex", files, bytes, skipped: 0 }] } };
}

describe("backup archive reader", () => {
  const folder = new BackupFolder();
  let file = "";
  beforeEach(async () => {
    await folder.setup();
    file = path.join(folder.root, "test.jbk");
  });
  afterEach(async () => { await folder.teardown(); });

  async function write(events: ArchiveEvent[], manifest: Manifest = MANIFEST): Promise<void> {
    async function* all(): AsyncGenerator<ArchiveEvent> {
      yield { kind: "manifest", manifest };
      yield* events;
    }
    await writeArchive(all(), fs.createWriteStream(file), { password: PASSWORD, scrypt: FAST_SCRYPT, chunkSize: SMALL_CHUNK });
  }

  /** A valid archive with one random file of about ten chunks. */
  async function writeLarge(): Promise<Buffer> {
    const data = randomBytes(10 * SMALL_CHUNK);
    await write([...fileEvents("sessions/a.jsonl", data), endEvent(1, data.length)]);
    return fsp.readFile(file);
  }

  const failureOf = async (password = PASSWORD): Promise<string | undefined> => (await readBack(file, password)).failure?.code;

  it("reads back a valid archive with no failure", async () => {
    const bytes = await writeLarge();
    expect(bytes.length).toBeGreaterThan(HEADER_LENGTH + 9 * FULL_FRAME);
    const back = await readBack(file);
    expect(back.failure).toBeUndefined();
    expect(back.files.get("codex:sessions/a.jsonl")?.data.length).toBe(10 * SMALL_CHUNK);
  });

  it("names a wrong password", async () => {
    await writeLarge();
    expect(await failureOf("not the password")).toBe("wrong-password");
  });

  it("finds a flipped byte inside a chunk", async () => {
    const bytes = await writeLarge();
    bytes[HEADER_LENGTH + FULL_FRAME + 100] = (bytes[HEADER_LENGTH + FULL_FRAME + 100] ?? 0) ^ 0x01;
    await fsp.writeFile(file, bytes);
    expect(await failureOf()).toBe("damaged");
  });

  it("finds a truncated file, cut inside a chunk or right after one", async () => {
    const bytes = await writeLarge();
    await fsp.writeFile(file, bytes.subarray(0, bytes.length - 10));
    expect(await failureOf()).toBe("truncated");
    await fsp.writeFile(file, bytes.subarray(0, HEADER_LENGTH + 2 * FULL_FRAME));
    expect(await failureOf()).toBe("truncated");
  });

  it("finds a cut that is passed off as the end by setting the last-chunk flag", async () => {
    const bytes = Buffer.from((await writeLarge()).subarray(0, HEADER_LENGTH + 2 * FULL_FRAME));
    bytes[HEADER_LENGTH + FULL_FRAME] = 1;
    await fsp.writeFile(file, bytes);
    expect(await failureOf()).toBe("damaged");
  });

  it("finds two chunks swapped", async () => {
    const bytes = await writeLarge();
    const first = Buffer.from(bytes.subarray(HEADER_LENGTH, HEADER_LENGTH + FULL_FRAME));
    bytes.copy(bytes, HEADER_LENGTH, HEADER_LENGTH + FULL_FRAME, HEADER_LENGTH + 2 * FULL_FRAME);
    first.copy(bytes, HEADER_LENGTH + FULL_FRAME);
    await fsp.writeFile(file, bytes);
    expect(await failureOf()).toBe("damaged");
  });

  it("finds bytes added after the last chunk", async () => {
    await fsp.writeFile(file, Buffer.concat([await writeLarge(), Buffer.from("x")]));
    expect(await failureOf()).toBe("damaged");
  });

  it("rejects a file that is not a backup, and a newer format version", async () => {
    const bytes = await writeLarge();
    await fsp.writeFile(file, Buffer.concat([Buffer.from("NOTABACK"), bytes.subarray(8)]));
    expect(await failureOf()).toBe("not-backup");
    const newer = Buffer.from(bytes);
    newer.writeUInt16BE(2, 8);
    await fsp.writeFile(file, newer);
    expect(await failureOf()).toBe("unknown-format");
  });

  it("rejects a manifest of an unknown format version", async () => {
    await write([endEvent(0, 0)], { ...MANIFEST, format: 2 });
    expect(await failureOf()).toBe("unknown-format");
  });

  it("names a missing file by its system code only", async () => {
    expect((await readBack(path.join(folder.root, "missing.jbk"))).failure).toEqual({ code: "unreadable", errno: "ENOENT" });
  });

  for (const [name, unsafe] of [["a .. segment", "sessions/../../escape"], ["an absolute path", "/etc/passwd"], ["a NUL", "sessions/a\0b"], ["an empty segment", "sessions//a"]] as const) {
    it(`rejects a record path with ${name}`, async () => {
      const data = Buffer.from("x");
      await write([...fileEvents(unsafe, data), endEvent(1, 1)]);
      expect(await failureOf()).toBe("unsafe-path");
    });
  }

  it("rejects a folder record with a .. segment", async () => {
    await write([{ kind: "folder", folder: { source: "codex", path: "sessions/../..", mode: 0o700, mtimeMs: 0 } }, endEvent(0, 0)]);
    expect(await failureOf()).toBe("unsafe-path");
  });

  it("rejects a source root that leaves the home folder", async () => {
    await write([endEvent(0, 0)], { ...MANIFEST, sources: [{ id: "codex", label: "Codex", root: "../elsewhere" }] });
    expect(await failureOf()).toBe("unsafe-path");
  });

  it("rejects a file whose bytes do not match its SHA-256", async () => {
    const data = Buffer.from("the real bytes");
    await write([...fileEvents("sessions/a.jsonl", data, sha256(Buffer.from("other bytes"))), endEvent(1, data.length)]);
    expect(await failureOf()).toBe("checksum");
  });

  it("rejects totals that do not match the files, and a stated size that does not match the bytes", async () => {
    const data = Buffer.from("bytes");
    await write([...fileEvents("sessions/a.jsonl", data), endEvent(2, data.length)]);
    expect(await failureOf()).toBe("invalid");
    await write([{ kind: "file", file: { source: "codex", path: "a", mode: 0o644, mtimeMs: 0 } }, { kind: "data", data }, { kind: "file-end", size: 4, sha256: sha256(data) }, endEvent(1, 4)]);
    expect(await failureOf()).toBe("invalid");
  });

  it("rejects a file of a source the manifest does not name", async () => {
    await write([{ kind: "file", file: { source: "other", path: "a", mode: 0o644, mtimeMs: 0 } }, { kind: "file-end", size: 0, sha256: sha256(Buffer.alloc(0)) }, endEvent(1, 0)]);
    expect(await failureOf()).toBe("invalid");
  });
});
