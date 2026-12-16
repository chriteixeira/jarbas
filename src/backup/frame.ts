import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { FileHandle } from "node:fs/promises";

/**
 * The plain header of a backup file, format version 1 (74 bytes, integers big-endian):
 *
 * | offset | size | field |
 * | 0  | 8  | magic `JARBASBK` |
 * | 8  | 2  | format version (1) |
 * | 10 | 1  | key derivation (1 = scrypt) |
 * | 11 | 1  | scrypt log2(N) |
 * | 12 | 1  | scrypt r |
 * | 13 | 1  | scrypt p |
 * | 14 | 16 | salt |
 * | 30 | 8  | nonce prefix |
 * | 38 | 4  | chunk size (plaintext bytes of every chunk but the last) |
 * | 42 | 32 | HMAC-SHA256 of bytes 0..42 under the password's check key |
 *
 * Then the chunks, each `flags (1) | length (4) | ciphertext (length) | GCM tag (16)`. `flags` is 1 on the last chunk and 0 on
 * the others; every chunk but the last holds exactly the chunk size. A chunk's nonce is the nonce prefix and its index (4 bytes);
 * its additional data is the whole header, its index (8 bytes), and its flags, so a changed header, a moved, dropped, or
 * reordered chunk, and a cut that is passed off as the end all fail the tag.
 */
const MAGIC = Buffer.from("JARBASBK", "ascii");
const FORMAT_VERSION = 1;
export const HEADER_LENGTH = 74;
const KDF_SCRYPT = 1;
const SALT_LENGTH = 16;
const NONCE_PREFIX_LENGTH = 8;
const MAC_OFFSET = 42;
const KEY_LENGTH = 32;
const TAG_LENGTH = 16;
const FRAME_HEAD_LENGTH = 5;
const LAST_FLAG = 1;
/** The nonce counter has 4 bytes. */
const MAX_CHUNKS = 2 ** 32;

/** scrypt cost: N = 2^log2N, block size r, parallelism p. Memory is about 128 * N * r bytes. */
export interface ScryptParams {
  log2N: number;
  r: number;
  p: number;
}

/** 128 MiB and about half a second on a laptop: the usual interactive-login strength, run once per backup. */
export const DEFAULT_SCRYPT: ScryptParams = { log2N: 17, r: 8, p: 1 };
/** 1 MiB: the overhead is 21 bytes per MiB, and a reader holds about two chunks at once. */
export const DEFAULT_CHUNK_SIZE = 1024 * 1024;

const MIN_CHUNK_SIZE = 1024;
const MAX_CHUNK_SIZE = 16 * 1024 * 1024;
/** A crafted header must not make a reader allocate gigabytes. */
const MAX_SCRYPT_MEMORY = 256 * 1024 * 1024;
const SCRYPT_MAXMEM = 2 * MAX_SCRYPT_MEMORY;

/** Why a backup file cannot be read. Fixed codes; the reader adds no text of its own. */
export type ReadCode = "unreadable" | "not-backup" | "unknown-format" | "wrong-password" | "damaged" | "truncated" | "unsafe-path" | "checksum" | "invalid";

/** A failure inside the reader. Caught at the reader's top and turned into its `failed` event; never leaves the module. */
export class ArchiveError extends Error {
  constructor(readonly code: ReadCode) {
    super(code);
    this.name = "ArchiveError";
  }
}

export interface Header {
  bytes: Buffer;
  scrypt: ScryptParams;
  salt: Buffer;
  noncePrefix: Buffer;
  chunkSize: number;
}

/** True when a reader accepts these parameters. The writer checks them too, so it never writes a file it cannot read. */
export function paramsAllowed(params: ScryptParams, chunkSize: number): boolean {
  const { log2N, r, p } = params;
  const whole = (value: number, min: number, max: number): boolean => Number.isInteger(value) && value >= min && value <= max;
  return whole(log2N, 10, 20) && whole(r, 1, 32) && whole(p, 1, 16) && 128 * 2 ** log2N * r <= MAX_SCRYPT_MEMORY && whole(chunkSize, MIN_CHUNK_SIZE, MAX_CHUNK_SIZE);
}

/** The encryption key and the header check key, from one scrypt run. */
interface Keys {
  key: Buffer;
  checkKey: Buffer;
}

function deriveKeys(password: string, salt: Buffer, params: ScryptParams): Promise<Keys> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFC"), salt, 2 * KEY_LENGTH, { N: 2 ** params.log2N, r: params.r, p: params.p, maxmem: SCRYPT_MAXMEM }, (error, derived) => {
      if (error) reject(error);
      else resolve({ key: derived.subarray(0, KEY_LENGTH), checkKey: derived.subarray(KEY_LENGTH) });
    });
  });
}

const headerMac = (checkKey: Buffer, body: Buffer): Buffer => createHmac("sha256", checkKey).update(body).digest();

/** A new header with a fresh salt and nonce prefix, and the keys for it. */
export async function newHeader(password: string, params: ScryptParams, chunkSize: number): Promise<{ header: Header; keys: Keys }> {
  const salt = randomBytes(SALT_LENGTH);
  const noncePrefix = randomBytes(NONCE_PREFIX_LENGTH);
  const keys = await deriveKeys(password, salt, params);
  const bytes = Buffer.alloc(HEADER_LENGTH);
  MAGIC.copy(bytes, 0);
  bytes.writeUInt16BE(FORMAT_VERSION, 8);
  bytes.writeUInt8(KDF_SCRYPT, 10);
  bytes.writeUInt8(params.log2N, 11);
  bytes.writeUInt8(params.r, 12);
  bytes.writeUInt8(params.p, 13);
  salt.copy(bytes, 14);
  noncePrefix.copy(bytes, 30);
  bytes.writeUInt32BE(chunkSize, 38);
  headerMac(keys.checkKey, bytes.subarray(0, MAC_OFFSET)).copy(bytes, MAC_OFFSET);
  return { header: { bytes, scrypt: params, salt, noncePrefix, chunkSize }, keys };
}

/** Reads `length` bytes at `position`, fewer only at the end of the file. */
async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await handle.read(buffer, filled, length - filled, position + filled);
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return buffer.subarray(0, filled);
}

/** Reads and checks the plain header: magic, version, and parameters. The password is checked later, by `checkPassword`. */
export async function readHeader(handle: FileHandle): Promise<Header> {
  const bytes = await readAt(handle, 0, HEADER_LENGTH);
  if (bytes.length < MAGIC.length || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) throw new ArchiveError("not-backup");
  if (bytes.length < 10) throw new ArchiveError("truncated");
  if (bytes.readUInt16BE(8) !== FORMAT_VERSION) throw new ArchiveError("unknown-format");
  if (bytes.length < HEADER_LENGTH) throw new ArchiveError("truncated");
  const scryptParams = { log2N: bytes.readUInt8(11), r: bytes.readUInt8(12), p: bytes.readUInt8(13) };
  const chunkSize = bytes.readUInt32BE(38);
  if (bytes.readUInt8(10) !== KDF_SCRYPT || !paramsAllowed(scryptParams, chunkSize)) throw new ArchiveError("damaged");
  return { bytes, scrypt: scryptParams, salt: bytes.subarray(14, 30), noncePrefix: bytes.subarray(30, 38), chunkSize };
}

/** Derives the keys and checks them against the header's MAC. A mismatch is a wrong password (or a changed header). */
export async function checkPassword(header: Header, password: string): Promise<Keys> {
  const keys = await deriveKeys(password, header.salt, header.scrypt);
  const expected = headerMac(keys.checkKey, header.bytes.subarray(0, MAC_OFFSET));
  if (!timingSafeEqual(expected, header.bytes.subarray(MAC_OFFSET))) throw new ArchiveError("wrong-password");
  return keys;
}

function nonce(header: Header, index: number): Buffer {
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(index);
  return Buffer.concat([header.noncePrefix, counter]);
}

function additionalData(header: Header, index: number, flags: number): Buffer {
  const tail = Buffer.alloc(9);
  tail.writeBigUInt64BE(BigInt(index));
  tail.writeUInt8(flags, 8);
  return Buffer.concat([header.bytes, tail]);
}

function sealChunk(header: Header, key: Buffer, index: number, plain: Buffer, last: boolean): Buffer {
  if (index >= MAX_CHUNKS) throw new RangeError("too many chunks");
  const flags = last ? LAST_FLAG : 0;
  const cipher = createCipheriv("aes-256-gcm", key, nonce(header, index), { authTagLength: TAG_LENGTH });
  cipher.setAAD(additionalData(header, index, flags));
  const head = Buffer.alloc(FRAME_HEAD_LENGTH);
  head.writeUInt8(flags, 0);
  head.writeUInt32BE(plain.length, 1);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([head, body, cipher.getAuthTag()]);
}

/**
 * A pipeline step that writes the header, then cuts its input into chunks and seals each. A full chunk is held back until more
 * input arrives, so the chunk sealed at the end is always the one flagged last (even when the input is an exact multiple).
 */
export function sealChunks(header: Header, key: Buffer): (source: AsyncIterable<Buffer>) => AsyncGenerator<Buffer> {
  return async function* seal(source) {
    yield header.bytes;
    let pending: Buffer[] = [];
    let length = 0;
    let index = 0;
    for await (const piece of source) {
      pending.push(piece);
      length += piece.length;
      while (length > header.chunkSize) {
        const all = Buffer.concat(pending, length);
        yield sealChunk(header, key, index, all.subarray(0, header.chunkSize), false);
        index += 1;
        const rest = all.subarray(header.chunkSize);
        pending = [rest];
        length = rest.length;
      }
    }
    yield sealChunk(header, key, index, Buffer.concat(pending, length), true);
  };
}

/** Opens one chunk. The plaintext is returned only after `final()` checked the tag, never before. */
function openChunk(header: Header, key: Buffer, index: number, flags: number, body: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, nonce(header, index), { authTagLength: TAG_LENGTH });
  decipher.setAAD(additionalData(header, index, flags));
  decipher.setAuthTag(body.subarray(body.length - TAG_LENGTH));
  try {
    return Buffer.concat([decipher.update(body.subarray(0, body.length - TAG_LENGTH)), decipher.final()]);
  } catch {
    throw new ArchiveError("damaged");
  }
}

/**
 * The plaintext of every chunk after the header, in order, each authenticated before it is yielded. The file must end right after
 * the chunk flagged last: an end before it is a truncated file, bytes after it are damage.
 */
export async function* openChunks(handle: FileHandle, header: Header, key: Buffer): AsyncGenerator<Buffer> {
  let position = HEADER_LENGTH;
  for (let index = 0; index < MAX_CHUNKS; index += 1) {
    const head = await readAt(handle, position, FRAME_HEAD_LENGTH);
    if (head.length < FRAME_HEAD_LENGTH) throw new ArchiveError("truncated");
    const flags = head.readUInt8(0);
    const length = head.readUInt32BE(1);
    if (flags > LAST_FLAG || length > header.chunkSize || (flags !== LAST_FLAG && length !== header.chunkSize)) throw new ArchiveError("damaged");
    const body = await readAt(handle, position + FRAME_HEAD_LENGTH, length + TAG_LENGTH);
    if (body.length < length + TAG_LENGTH) throw new ArchiveError("truncated");
    yield openChunk(header, key, index, flags, body);
    position += FRAME_HEAD_LENGTH + length + TAG_LENGTH;
    if (flags === LAST_FLAG) {
      if ((await readAt(handle, position, 1)).length > 0) throw new ArchiveError("damaged");
      return;
    }
  }
  throw new ArchiveError("damaged");
}
