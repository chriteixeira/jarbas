import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ArchiveError } from "./frame.js";

/**
 * The records inside the gzip stream, in this order: one manifest, then folder records and files (a file record, its data segments,
 * and its end) in walk order, a folder before what it holds, then one end record. Lengths are big-endian.
 *
 * - `M` u32 length, manifest JSON
 * - `P` u32 length, folder JSON (source id, path, mode, mtime): every folder below a root, empty ones too
 * - `F` u32 length, file JSON (source id, path, mode, mtime)
 * - `D` u32 length (1..1 MiB), bytes
 * - `E` u64 size, 32-byte SHA-256 of the file's bytes
 * - `Z` u32 length, totals JSON
 *
 * The size and the hash come after the bytes, so a file that changes size while it is read is stored with exactly what was read.
 */
const TAG = { manifest: 0x4d, folder: 0x50, file: 0x46, data: 0x44, fileEnd: 0x45, end: 0x5a } as const;
const MAX_JSON_LENGTH = 1024 * 1024;
const MAX_SEGMENT_LENGTH = 1024 * 1024;
const SHA256_LENGTH = 32;
/** The format version the manifest repeats, so it travels with the content too. */
export const CONTENT_VERSION = 1;

interface ManifestSource {
  id: string;
  label: string;
  /** Relative to the manifest's home, with `/` separators. */
  root: string;
  /** The root folder's mode, when it existed. */
  mode?: number;
}

export interface Manifest {
  format: number;
  jarbasVersion: string;
  createdAt: string;
  platform: string;
  /** The home folder the source roots are relative to, on the machine that made the backup. */
  home: string;
  sources: ManifestSource[];
}

/** A file or folder below a source root. */
interface EntryHeader {
  source: string;
  /** Relative to the source root, with `/` separators. */
  path: string;
  mode: number;
  /** May be negative (before 1970). */
  mtimeMs: number;
}

export interface SourceTotals {
  id: string;
  files: number;
  bytes: number;
  /** Links, special files, and entries that could not be opened, left out. */
  skipped: number;
}

export interface Totals {
  files: number;
  bytes: number;
  sources: SourceTotals[];
}

/** What the writer takes and the reader yields, in archive order. A restore consumes the same stream. */
export type ArchiveEvent =
  | { kind: "manifest"; manifest: Manifest }
  | { kind: "folder"; folder: EntryHeader }
  | { kind: "file"; file: EntryHeader }
  | { kind: "data"; data: Buffer }
  | { kind: "file-end"; size: number; sha256: Buffer }
  | { kind: "end"; totals: Totals };

/** A relative path with `/` separators that stays inside its root: not empty, not absolute, no NUL, no empty, `.`, or `..` segment. */
function isSafePath(value: string): boolean {
  if (value === "" || value.length > 4096 || value.includes("\0") || value.startsWith("/")) return false;
  return value.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

const count = z.number().int().nonnegative();
const mode = z.number().int().min(0).max(0o7777);
const sourceId = z.string().regex(/^[a-z0-9-]{1,40}$/);
const manifestSchema = z.object({
  format: z.number().int(),
  jarbasVersion: z.string().max(64),
  createdAt: z.string().max(64),
  platform: z.string().max(64),
  home: z.string().max(4096),
  sources: z.array(z.object({ id: sourceId, label: z.string().regex(/^[A-Za-z0-9 ._-]{1,40}$/), root: z.string(), mode: mode.optional() })).max(64),
});
const entrySchema = z.object({ source: sourceId, path: z.string(), mode, mtimeMs: z.number() });
const totalsSchema = z.object({
  files: count,
  bytes: count,
  sources: z.array(z.object({ id: sourceId, files: count, bytes: count, skipped: count })).max(64),
});

function lengthPrefixed(tag: number, body: Buffer): Buffer[] {
  const head = Buffer.alloc(5);
  head.writeUInt8(tag, 0);
  head.writeUInt32BE(body.length, 1);
  return [head, body];
}

const json = (tag: number, value: unknown): Buffer[] => lengthPrefixed(tag, Buffer.from(JSON.stringify(value), "utf8"));

/** The bytes of one event. The writer encodes what it is given: checking paths and hashes is the reader's job. */
export function encodeEvent(event: ArchiveEvent): Buffer[] {
  switch (event.kind) {
    case "manifest": return json(TAG.manifest, event.manifest);
    case "folder": return json(TAG.folder, event.folder);
    case "file": return json(TAG.file, event.file);
    case "data": return lengthPrefixed(TAG.data, event.data);
    case "end": return json(TAG.end, event.totals);
    case "file-end": {
      const head = Buffer.alloc(9);
      head.writeUInt8(TAG.fileEnd, 0);
      head.writeBigUInt64BE(BigInt(event.size), 1);
      return [head, event.sha256];
    }
  }
}

/** Exact reads from a stream of buffers. */
class ByteReader {
  private buffered: Buffer[] = [];
  private length = 0;
  private done = false;

  constructor(private readonly source: AsyncIterator<Buffer>) {}

  private async fill(wanted: number): Promise<void> {
    while (this.length < wanted && !this.done) {
      const next = await this.source.next();
      if (next.done) this.done = true;
      else if (next.value.length > 0) {
        this.buffered.push(next.value);
        this.length += next.value.length;
      }
    }
  }

  async take(wanted: number): Promise<Buffer> {
    await this.fill(wanted);
    if (this.length < wanted) throw new ArchiveError("invalid");
    const all = this.buffered.length === 1 ? (this.buffered[0] ?? Buffer.alloc(0)) : Buffer.concat(this.buffered, this.length);
    const rest = all.subarray(wanted);
    this.buffered = rest.length > 0 ? [rest] : [];
    this.length = rest.length;
    return all.subarray(0, wanted);
  }

  async atEnd(): Promise<boolean> {
    await this.fill(1);
    return this.length === 0;
  }
}

async function readJson(reader: ByteReader): Promise<unknown> {
  const length = (await reader.take(4)).readUInt32BE(0);
  if (length > MAX_JSON_LENGTH) throw new ArchiveError("invalid");
  try {
    return JSON.parse((await reader.take(length)).toString("utf8"));
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    throw new ArchiveError("invalid");
  }
}

function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ArchiveError("invalid");
  return result.data;
}

async function readManifest(reader: ByteReader): Promise<Manifest> {
  if ((await reader.take(1)).readUInt8(0) !== TAG.manifest) throw new ArchiveError("invalid");
  const manifest = parsed(manifestSchema, await readJson(reader));
  if (manifest.format !== CONTENT_VERSION) throw new ArchiveError("unknown-format");
  if (!manifest.sources.every((source) => isSafePath(source.root))) throw new ArchiveError("unsafe-path");
  if (new Set(manifest.sources.map((source) => source.id)).size !== manifest.sources.length) throw new ArchiveError("invalid");
  return manifest;
}

/** What the reader has seen so far, to check the end record against. */
class Tally {
  private readonly bySource = new Map<string, { files: number; bytes: number }>();

  constructor(ids: string[]) {
    for (const id of ids) this.bySource.set(id, { files: 0, bytes: 0 });
  }

  has(id: string): boolean {
    return this.bySource.has(id);
  }

  add(id: string, size: number): void {
    const entry = this.bySource.get(id);
    if (entry) {
      entry.files += 1;
      entry.bytes += size;
    }
  }

  matches(totals: Totals): boolean {
    let files = 0;
    let bytes = 0;
    for (const entry of this.bySource.values()) {
      files += entry.files;
      bytes += entry.bytes;
    }
    if (totals.files !== files || totals.bytes !== bytes || totals.sources.length !== this.bySource.size) return false;
    return totals.sources.every((source) => {
      const seen = this.bySource.get(source.id);
      return seen !== undefined && seen.files === source.files && seen.bytes === source.bytes;
    });
  }
}

/** One file's data segments and end: the segments are yielded as they come, the size and hash are checked at the end. */
async function* readFileBody(reader: ByteReader): AsyncGenerator<ArchiveEvent, number> {
  const hash = createHash("sha256");
  let size = 0;
  for (;;) {
    const tag = (await reader.take(1)).readUInt8(0);
    if (tag === TAG.data) {
      const length = (await reader.take(4)).readUInt32BE(0);
      if (length === 0 || length > MAX_SEGMENT_LENGTH) throw new ArchiveError("invalid");
      const data = await reader.take(length);
      hash.update(data);
      size += length;
      yield { kind: "data", data };
      continue;
    }
    if (tag !== TAG.fileEnd) throw new ArchiveError("invalid");
    const stated = (await reader.take(8)).readBigUInt64BE(0);
    const sha256 = await reader.take(SHA256_LENGTH);
    if (stated !== BigInt(size)) throw new ArchiveError("invalid");
    if (!timingSafeEqual(hash.digest(), sha256)) throw new ArchiveError("checksum");
    yield { kind: "file-end", size, sha256: Buffer.from(sha256) };
    return size;
  }
}

/** Parses the inner records, checks each as it comes, and yields them. The end record is yielded only once the stream is over. */
export async function* parseRecords(source: AsyncIterable<Buffer>): AsyncGenerator<ArchiveEvent> {
  const reader = new ByteReader(source[Symbol.asyncIterator]());
  const manifest = await readManifest(reader);
  yield { kind: "manifest", manifest };
  const tally = new Tally(manifest.sources.map((entry) => entry.id));
  for (;;) {
    const tag = (await reader.take(1)).readUInt8(0);
    if (tag === TAG.end) {
      const totals = parsed(totalsSchema, await readJson(reader));
      if (!tally.matches(totals) || !(await reader.atEnd())) throw new ArchiveError("invalid");
      yield { kind: "end", totals };
      return;
    }
    if (tag !== TAG.file && tag !== TAG.folder) throw new ArchiveError("invalid");
    const entry = parsed(entrySchema, await readJson(reader));
    if (!isSafePath(entry.path)) throw new ArchiveError("unsafe-path");
    if (!tally.has(entry.source)) throw new ArchiveError("invalid");
    if (tag === TAG.folder) {
      yield { kind: "folder", folder: entry };
      continue;
    }
    yield { kind: "file", file: entry };
    tally.add(entry.source, yield* readFileBody(reader));
  }
}
