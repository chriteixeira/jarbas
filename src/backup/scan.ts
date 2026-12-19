import { byCodeUnit } from "../text.js";
import { readArchive } from "./archive.js";
import type { ReadFailure } from "./archive.js";
import type { SourceSummary } from "./create.js";
import { FolderSniffer } from "./folder-field.js";
import type { Manifest, Totals } from "./records.js";
import type { RestoreRules, RestoreSource } from "./restore-rules.js";

/** One project of a backup that can be restored: its store, its project folder name, the working folder it came from, and its size. */
export interface BackupProject {
  /** The source id of its store in the archive. */
  source: string;
  /** The store's label, such as `Claude Code`. */
  label: string;
  /** The name of its project folder in the store. */
  key: string;
  /** The absolute working folder it belonged to, read from its transcripts. */
  folder: string;
  sessions: number;
  /** Everything a restore would write for it. */
  bytes: number;
}

export interface BackupScan {
  /** By folder, then store. */
  projects: readonly BackupProject[];
  /** Projects whose folder could not be read from their transcripts: they cannot be restored. */
  noFolder: number;
  /** Stores without restore rules, summarised as `verify` does. */
  notRestorable: readonly SourceSummary[];
  /** The labels of the stores with restore rules that the backup lists, for the line that says what can be restored. */
  restorable: readonly string[];
}

export type ScanFailure = { code: "interrupted" } | { code: "read-failed"; read: ReadFailure };

export type ScanResult = { ok: true; scan: BackupScan } | { ok: false; failure: ScanFailure };

export interface ScanOptions {
  file: string;
  password: string;
  sources: readonly RestoreSource[];
  signal?: AbortSignal;
}

/** The session ids of each scanned project, for the restore pass only: they are never shown. */
const SESSION_IDS = new WeakMap<BackupProject, ReadonlySet<string>>();

/** The session ids of a project from `scanBackup`; empty for any other object. */
export function sessionIdsOf(project: BackupProject): ReadonlySet<string> {
  return SESSION_IDS.get(project) ?? new Set();
}

interface ProjectTally {
  source: string;
  key: string;
  rules: RestoreRules;
  folder?: string;
  sessionIds: Set<string>;
  bytes: number;
}

/** What the current file counts toward, and the sniffer reading it while its project's folder is unknown. */
interface CurrentFile {
  tally?: ProjectTally;
  sessionKey?: string;
  sniffer?: FolderSniffer;
}

const sessionKeyOf = (source: string, id: string): string => `${source}\0${id}`;

/** Gathers the projects of each store with rules while the archive streams by. */
class Scanner {
  private readonly rules: Map<string, RestoreRules>;
  private readonly projects = new Map<string, ProjectTally>();
  /** Bytes of the per-session stores, by source and session id: those stores come before `projects` in the archive. */
  private readonly sessionBytes = new Map<string, number>();
  private current: CurrentFile = {};

  constructor(sources: readonly RestoreSource[]) {
    this.rules = new Map(sources.map((source) => [source.id, source.rules]));
  }

  file(source: string, relative: string): void {
    this.current = {};
    const rules = this.rules.get(source);
    if (rules === undefined) return;
    const segments = relative.split("/");
    const [top, second] = segments;
    if (second === undefined) return;
    if (top === rules.projects && segments.length >= 3) this.current = this.projectFile(source, rules, segments, second);
    else if (top !== undefined && rules.sessionStores.includes(top)) this.current = { sessionKey: sessionKeyOf(source, second) };
  }

  private projectFile(source: string, rules: RestoreRules, segments: string[], key: string): CurrentFile {
    const id = `${source}\0${key}`;
    const tally = this.projects.get(id) ?? { source, key, rules, sessionIds: new Set<string>(), bytes: 0 };
    this.projects.set(id, tally);
    const name = segments[2];
    const session = segments.length === 3 && name !== undefined ? rules.sessionOf(name) : undefined;
    if (session !== undefined) tally.sessionIds.add(session);
    const reads = tally.folder === undefined && (segments.at(-1) ?? "").endsWith(rules.transcriptSuffix);
    return { tally, sniffer: reads ? new FolderSniffer(rules.folderField, (folder) => rules.keyOf(folder) === key) : undefined };
  }

  data(data: Buffer): void {
    const { tally, sniffer } = this.current;
    if (tally === undefined || sniffer === undefined || tally.folder !== undefined) return;
    sniffer.push(data);
    if (sniffer.found !== undefined) tally.folder = sniffer.found;
  }

  fileEnd(size: number): void {
    const { tally, sessionKey } = this.current;
    if (tally) tally.bytes += size;
    if (sessionKey !== undefined) this.sessionBytes.set(sessionKey, (this.sessionBytes.get(sessionKey) ?? 0) + size);
    this.current = {};
  }

  result(manifest: Manifest, totals: Totals): BackupScan {
    const labels = new Map(manifest.sources.map((source) => [source.id, source.label]));
    const tallies = [...this.projects.values()];
    const projects = tallies.flatMap((tally) => (tally.folder === undefined ? [] : [this.project(tally, tally.folder, labels.get(tally.source) ?? tally.source)]));
    projects.sort((a, b) => byCodeUnit(a.folder, b.folder) || byCodeUnit(a.source, b.source));
    const notRestorable = totals.sources.filter((source) => !this.rules.has(source.id))
      .map((source) => ({ label: labels.get(source.id) ?? source.id, files: source.files, bytes: source.bytes, skipped: source.skipped }));
    const restorable = manifest.sources.filter((source) => this.rules.has(source.id)).map((source) => source.label);
    return { projects, noFolder: tallies.length - projects.length, notRestorable, restorable };
  }

  private project(tally: ProjectTally, folder: string, label: string): BackupProject {
    let bytes = tally.bytes;
    for (const id of tally.sessionIds) bytes += this.sessionBytes.get(sessionKeyOf(tally.source, id)) ?? 0;
    const project = { source: tally.source, label, key: tally.key, folder, sessions: tally.sessionIds.size, bytes };
    SESSION_IDS.set(project, tally.sessionIds);
    return project;
  }
}

/**
 * Reads a whole backup and lists the projects a restore can put back. A project's folder is the first `cwd` of its transcripts that
 * names that project's folder; a project with none is only counted. Never throws.
 */
export async function scanBackup(options: ScanOptions): Promise<ScanResult> {
  const scanner = new Scanner(options.sources);
  let manifest: Manifest | undefined;
  for await (const event of readArchive(options.file, options.password)) {
    if (options.signal?.aborted) return { ok: false, failure: { code: "interrupted" } };
    if (event.kind === "failed") return { ok: false, failure: { code: "read-failed", read: event.failure } };
    if (event.kind === "manifest") manifest = event.manifest;
    else if (event.kind === "file") scanner.file(event.file.source, event.file.path);
    else if (event.kind === "data") scanner.data(event.data);
    else if (event.kind === "file-end") scanner.fileEnd(event.size);
    else if (event.kind === "end" && manifest !== undefined) return { ok: true, scan: scanner.result(manifest, event.totals) };
  }
  return { ok: false, failure: { code: "read-failed", read: { code: "invalid" } } };
}
