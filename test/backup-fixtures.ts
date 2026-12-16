import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readArchive } from "../src/backup/archive.js";
import type { ReadFailure } from "../src/backup/archive.js";
import type { ScryptParams } from "../src/backup/frame.js";
import type { Manifest, Totals } from "../src/backup/records.js";

/** Cheap key derivation and small chunks, so tests run fast and a modest file spans many chunks. */
export const FAST_SCRYPT: ScryptParams = { log2N: 10, r: 8, p: 1 };
export const SMALL_CHUNK = 4096;
export const PASSWORD = "correct horse battery";

/** A file as the archive holds it, keyed by `<source id>:<relative path>`. */
export interface StoredFile {
  mode: number;
  mtimeMs: number;
  data: Buffer;
}

export interface ReadBack {
  manifest?: Manifest;
  files: Map<string, StoredFile>;
  /** Each folder's mode, keyed like the files. */
  folders: Map<string, number>;
  totals?: Totals;
  failure?: ReadFailure;
}

/** Reads a whole backup through the reader, gathering each file's bytes. */
export async function readBack(file: string, password = PASSWORD): Promise<ReadBack> {
  const result: ReadBack = { files: new Map(), folders: new Map() };
  let current: { key: string; mode: number; mtimeMs: number; parts: Buffer[] } | undefined;
  for await (const event of readArchive(file, password)) {
    if (event.kind === "failed") result.failure = event.failure;
    else if (event.kind === "manifest") result.manifest = event.manifest;
    else if (event.kind === "folder") result.folders.set(`${event.folder.source}:${event.folder.path}`, event.folder.mode);
    else if (event.kind === "file") current = { key: `${event.file.source}:${event.file.path}`, mode: event.file.mode, mtimeMs: event.file.mtimeMs, parts: [] };
    else if (event.kind === "data") current?.parts.push(Buffer.from(event.data));
    else if (event.kind === "file-end" && current) {
      result.files.set(current.key, { mode: current.mode, mtimeMs: current.mtimeMs, data: Buffer.concat(current.parts) });
      current = undefined;
    } else if (event.kind === "end") result.totals = event.totals;
  }
  return result;
}

/** A temporary folder with a fake home inside it. Nothing touches the real home. */
export class BackupFolder {
  root = "";
  home = "";

  async setup(): Promise<void> {
    this.root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-backup-test-")));
    this.home = path.join(this.root, "home");
    await fs.mkdir(this.home);
  }

  async teardown(): Promise<void> {
    await fs.rm(this.root, { recursive: true, force: true });
  }

  /** Writes a file under the fake home (`relative` uses `/`), creating its folders. */
  async write(relative: string, content: string | Buffer, mode = 0o644): Promise<Buffer> {
    const file = path.join(this.home, ...relative.split("/"));
    await fs.mkdir(path.dirname(file), { recursive: true });
    const data = typeof content === "string" ? Buffer.from(content) : content;
    await fs.writeFile(file, data);
    await fs.chmod(file, mode);
    return data;
  }

  /** Creates a folder under the fake home (also an empty one) and sets its mode. */
  async folder(relative: string, mode: number): Promise<void> {
    const directory = path.join(this.home, ...relative.split("/"));
    await fs.mkdir(directory, { recursive: true });
    await fs.chmod(directory, mode);
  }

  async link(target: string, relative: string): Promise<void> {
    const file = path.join(this.home, ...relative.split("/"));
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.symlink(target, file);
  }

  async listAll(): Promise<string[]> {
    return (await fs.readdir(this.root, { recursive: true })).map((entry) => entry.split(path.sep).join("/"));
  }
}

/** One file per input class the backup must keep, and one per thing it must leave out. */
export interface SeededStores {
  /** Every file the backup must hold, by `<source id>:<relative path>`, with its bytes and mode. */
  expected: Map<string, { data: Buffer; mode: number }>;
  /** Every folder below a root the backup must record, keyed the same way, with its mode. */
  folders: Map<string, number>;
  /** Paths under the fake home that must never be in the backup, including link names. */
  excluded: string[];
}

/** Fills the fake home with a store for every source. The large file is random, so gzip cannot shrink it below several chunks. */
export async function seedStores(folder: BackupFolder): Promise<SeededStores> {
  const expected = new Map<string, { data: Buffer; mode: number }>();
  const keep = async (source: string, root: string, relative: string, content: string | Buffer, mode = 0o644): Promise<void> => {
    expected.set(`${source}:${relative}`, { data: await folder.write(`${root}/${relative}`, content, mode), mode });
  };
  const excluded: string[] = [];
  const drop = async (relative: string, content = "secret-token-do-not-copy"): Promise<void> => {
    await folder.write(relative, content);
    excluded.push(relative);
  };

  await keep("claude-code", ".claude", "projects/-work-app/session one ünï.jsonl", "{\"type\":\"user\"}\n");
  await keep("claude-code", ".claude", "projects/-work-app/sub/deep/nested.jsonl", "nested\n", 0o600);
  await keep("claude-code", ".claude", "__store.db", randomBytes(3 * SMALL_CHUNK * 20 + 123));
  await keep("claude-code", ".claude", "sessions/empty.json", "");
  await keep("claude-code", ".claude", "history.jsonl", "history\n");
  await drop(".claude/.credentials.json");
  await drop(".claude/settings.json");
  await drop(".claude/plugins/marketplace.json");
  await folder.write("outside/secret.txt", "linked-secret");
  await folder.link(path.join(folder.home, "outside", "secret.txt"), ".claude/projects/linked-file.jsonl");
  await folder.link(path.join(folder.home, "outside"), ".claude/projects/linked-folder");
  excluded.push(".claude/projects/linked-file.jsonl", ".claude/projects/linked-folder", "outside/secret.txt");

  await keep("codex", ".codex", "sessions/2026/12/rollout.jsonl", "rollout\n", 0o640);
  await keep("codex", ".codex", "state_5.sqlite", "sqlite");
  await keep("codex", ".codex", "state_5.sqlite-wal", "wal");
  await keep("codex", ".codex", "session_index.jsonl", "index\n");
  await keep("codex", ".codex", "memories/note.md", "memory\n", 0o755);
  await drop(".codex/auth.json");
  await drop(".codex/packages/standalone/bin/codex");
  await drop(".codex/logs_2.sqlite");
  await drop(".codex/config.toml");

  await keep("opencode", ".local/share/opencode", "storage/session/ses_1.json", "{}");
  await keep("opencode", ".local/share/opencode", "opencode.db", "db");
  await drop(".local/share/opencode/auth.json");
  await drop(".local/share/opencode/bin/opencode");
  await drop(".local/share/opencode/log/today.log");
  await drop(".local/share/opencode/snapshot/abc/objects");

  await keep("jarbas", ".jarbas", "catalog.json", "{\"version\":2}");
  await keep("jarbas", ".jarbas", "config.json", "{\"version\":3}");
  await drop(".jarbas/update.json");
  await drop(".jarbas/catalog.json.lock");

  await drop(".claude.json");

  // Folder modes are set last, as writing the files above created the folders. An empty folder and private ones on purpose.
  const folders = new Map<string, number>();
  const keepFolder = async (source: string, root: string, relative: string, mode: number): Promise<void> => {
    await folder.folder(`${root}/${relative}`, mode);
    folders.set(`${source}:${relative}`, mode);
  };
  for (const relative of ["projects", "projects/-work-app", "projects/-work-app/sub", "projects/-work-app/sub/deep", "sessions"]) await keepFolder("claude-code", ".claude", relative, 0o755);
  await keepFolder("claude-code", ".claude", "session-env", 0o755);
  await keepFolder("claude-code", ".claude", "session-env/empty-session", 0o700);
  for (const relative of ["sessions", "sessions/2026/12", "memories"]) await keepFolder("codex", ".codex", relative, 0o755);
  await keepFolder("codex", ".codex", "sessions/2026", 0o700);
  for (const relative of ["storage", "storage/session"]) await keepFolder("opencode", ".local/share/opencode", relative, 0o755);
  await folder.folder(".claude", 0o700);
  return { expected, folders, excluded };
}
