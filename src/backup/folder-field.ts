/**
 * Byte-level work on the folder field of transcripts (`"cwd":"<folder>"`), as data segments stream by. Lines can be many megabytes,
 * so neither class parses or holds a line: each keeps only a short tail between segments.
 */

const QUOTE = 0x22;
const SLASH = 0x2f;
const BACKSLASH = 0x5c;
const EMPTY = Buffer.alloc(0);
/** The longest encoded value the sniffer reads; a longer one is passed over. */
export const MAX_FOLDER_BYTES = 4096;

const fieldStart = (field: string): string => `${JSON.stringify(field)}:`;

/** Finds the first value of `"<field>":"..."` that `accept` takes, across segment boundaries. */
export class FolderSniffer {
  private readonly marker: Buffer;
  /** While seeking: the last bytes, which may begin a marker. */
  private carry = EMPTY;
  /** While inside a value: its bytes so far. */
  private value: Buffer[] | undefined;
  private valueLength = 0;
  private escaped = false;
  found: string | undefined;

  constructor(field: string, private readonly accept: (folder: string) => boolean) {
    this.marker = Buffer.from(`${fieldStart(field)}"`);
  }

  push(data: Buffer): void {
    let rest = data;
    while (rest.length > 0 && this.found === undefined) rest = this.value === undefined ? this.seek(rest) : this.collect(rest);
  }

  private seek(data: Buffer): Buffer {
    const all = this.carry.length > 0 ? Buffer.concat([this.carry, data]) : data;
    const at = all.indexOf(this.marker);
    if (at < 0) {
      this.carry = Buffer.from(all.subarray(Math.max(0, all.length - this.marker.length + 1)));
      return EMPTY;
    }
    this.carry = EMPTY;
    this.value = [];
    this.valueLength = 0;
    this.escaped = false;
    return all.subarray(at + this.marker.length);
  }

  /** Reads value bytes up to the closing quote; a value longer than the cap is dropped and the seek goes on after it. */
  private collect(data: Buffer): Buffer {
    const room = MAX_FOLDER_BYTES - this.valueLength;
    for (let index = 0; index < data.length && index <= room; index += 1) {
      const byte = data[index];
      if (this.escaped) this.escaped = false;
      else if (byte === BACKSLASH) this.escaped = true;
      else if (byte === QUOTE) {
        this.value?.push(Buffer.from(data.subarray(0, index)));
        this.decide();
        return data.subarray(index + 1);
      }
    }
    if (data.length > room) {
      this.value = undefined;
      return data.subarray(room);
    }
    this.value?.push(Buffer.from(data));
    this.valueLength += data.length;
    return EMPTY;
  }

  private decide(): void {
    const encoded = Buffer.concat(this.value ?? []).toString("utf8");
    this.value = undefined;
    let folder: unknown;
    try {
      folder = JSON.parse(`"${encoded}"`);
    } catch {
      return;
    }
    if (typeof folder === "string" && this.accept(folder)) this.found = folder;
  }
}

/**
 * Replaces `"<field>":"<from>"` with the same field holding `to`, and `"<field>":"<from>/` with `"<field>":"<to>/` (a folder below
 * is moved along). Every other byte stays as it was. `push` returns the bytes that are final; `end` returns the held tail.
 */
export class FolderRewriter {
  private readonly prefix: Buffer;
  private readonly exact: Buffer;
  private readonly below: Buffer;
  private carry = EMPTY;

  constructor(field: string, from: string, to: string) {
    const open = (folder: string): string => `${fieldStart(field)}${JSON.stringify(folder).slice(0, -1)}`;
    this.prefix = Buffer.from(open(from));
    this.exact = Buffer.from(`${open(to)}"`);
    this.below = Buffer.from(`${open(to)}/`);
  }

  push(data: Buffer): Buffer[] {
    const all = this.carry.length > 0 ? Buffer.concat([this.carry, data]) : data;
    const out: Buffer[] = [];
    let position = 0;
    for (;;) {
      const at = all.indexOf(this.prefix, position);
      // A prefix with no byte after it yet is decided with the next segment.
      if (at < 0 || at + this.prefix.length >= all.length) break;
      const next = all[at + this.prefix.length];
      if (next === QUOTE || next === SLASH) {
        out.push(all.subarray(position, at), next === QUOTE ? this.exact : this.below);
        position = at + this.prefix.length + 1;
      } else {
        out.push(all.subarray(position, at + 1));
        position = at + 1;
      }
    }
    const keepFrom = Math.max(position, all.length - this.prefix.length);
    out.push(all.subarray(position, keepFrom));
    this.carry = Buffer.from(all.subarray(keepFrom));
    return out.filter((part) => part.length > 0);
  }

  end(): Buffer[] {
    const rest = this.carry;
    this.carry = EMPTY;
    return rest.length > 0 ? [rest] : [];
  }
}
