import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { Readable } from "node:stream";
import type { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pipeline as pipelineWithCallback } from "node:stream";
import { createGzip, createGunzip } from "node:zlib";
import type { Gunzip } from "node:zlib";
import { ArchiveError, checkPassword, newHeader, openChunks, paramsAllowed, readHeader, sealChunks } from "./frame.js";
import type { ReadCode, ScryptParams } from "./frame.js";
import { encodeEvent, parseRecords } from "./records.js";
import type { ArchiveEvent } from "./records.js";

/**
 * The backup file format, version 1: a plain header, then a gzip stream of records (`records.ts`) cut into chunks that are each
 * sealed with AES-256-GCM (`frame.ts`). The writer and the reader stream, so memory stays bounded whatever the size.
 */

interface WriteOptions {
  password: string;
  scrypt: ScryptParams;
  chunkSize: number;
  signal?: AbortSignal;
}

async function* encoded(events: AsyncIterable<ArchiveEvent>): AsyncGenerator<Buffer> {
  for await (const event of events) yield* encodeEvent(event);
}

/**
 * Writes `events` as a backup to `out`. This is the low-level writer: it encodes what it is given, so the caller makes the events
 * consistent. Rejects when a stream fails or `signal` is aborted.
 */
export async function writeArchive(events: AsyncIterable<ArchiveEvent>, out: Writable, options: WriteOptions): Promise<void> {
  if (!paramsAllowed(options.scrypt, options.chunkSize)) throw new RangeError("scrypt parameters or chunk size out of range");
  const { header, keys } = await newHeader(options.password, options.scrypt, options.chunkSize);
  await pipeline(encoded(events), createGzip(), sealChunks(header, keys.key), out, { signal: options.signal });
}

/** Why a read failed: a fixed code, and the system error code when the file itself could not be read. */
export interface ReadFailure {
  code: ReadCode;
  errno?: string;
}

type ReadEvent = ArchiveEvent | { kind: "failed"; failure: ReadFailure };

/** A system error code such as `ENOENT`, never its message (it carries the path). */
export function errnoOf(error: unknown): string | undefined {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return typeof code === "string" && /^E[A-Z0-9]{1,15}$/.test(code) ? code : undefined;
}

function failureOf(error: unknown, opened: boolean): ReadFailure {
  if (error instanceof ArchiveError) return { code: error.code };
  const errno = errnoOf(error);
  if (!opened && errno !== undefined) return { code: "unreadable", errno };
  return { code: "invalid" };
}

/**
 * Reads a backup and yields its records in order, each checked before it is yielded: every chunk's tag, every path, every file's size
 * and SHA-256, and the totals. Never throws: a problem is one last `failed` event. A restore can consume the same stream (a file's
 * `data` events come before its `file-end`, which is where its hash is confirmed).
 */
export async function* readArchive(file: string, password: string): AsyncGenerator<ReadEvent> {
  let handle: FileHandle | undefined;
  let inflated: Gunzip | undefined;
  let opened = false;
  try {
    handle = await fs.open(file, "r");
    if (!(await handle.stat()).isFile()) throw new ArchiveError("not-backup");
    opened = true;
    const header = await readHeader(handle);
    const keys = await checkPassword(header, password);
    inflated = createGunzip();
    // Byte mode, so at most about one chunk waits ahead of gunzip (object mode would hold 16).
    pipelineWithCallback(Readable.from(openChunks(handle, header, keys.key), { objectMode: false }), inflated, () => undefined);
    yield* parseRecords(inflated);
  } catch (error) {
    yield { kind: "failed", failure: failureOf(error, opened) };
  } finally {
    inflated?.destroy();
    await handle?.close();
  }
}
