import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import { errnoOf, readArchive } from "./archive.js";
import type { ReadFailure } from "./archive.js";
import { isWithin } from "./create.js";
import { FolderRewriter } from "./folder-field.js";
import type { ArchiveEvent, Manifest } from "./records.js";
import type { RestoreSource } from "./restore-rules.js";
import { FolderMaker, destinationState, finishTemporary, openTemporary, placeFile, writeAll } from "./restore-files.js";
import { sessionIdsOf } from "./scan.js";
import type { BackupProject, BackupScan } from "./scan.js";

/** One project to restore: which one (from the scan) and the absolute working folder to restore it for. */
export interface RestoreSelection {
  source: string;
  key: string;
  target: string;
}

/** What a restore did for one project. Files that were there are kept and counted; a link in the way is counted as skipped. */
export interface ProjectRestore {
  source: string;
  label: string;
  folder: string;
  target: string;
  files: number;
  bytes: number;
  existing: number;
  skipped: number;
}

export interface RestoreSummary {
  projects: ProjectRestore[];
  files: number;
  bytes: number;
  existing: number;
  skipped: number;
}

/** Why a restore stopped, or refused before writing anything. The files placed before a stop are kept. */
export type RestoreFailure =
  | { code: "unknown-project" | "bad-target" | "duplicate" | "unsafe-store" | "interrupted" }
  | { code: "read-failed"; read: ReadFailure }
  | { code: "write-failed"; errno?: string };

/** A refusal has no summary: nothing was read or written. A stop has the summary of what was done before it. */
export type RestoreResult = { ok: true; summary: RestoreSummary } | { ok: false; failure: RestoreFailure; summary?: RestoreSummary };

export interface RestoreOptions {
  file: string;
  password: string;
  /** As `scanBackup` returned it: its project objects carry the session ids. */
  scan: BackupScan;
  selections: readonly RestoreSelection[];
  sources: readonly RestoreSource[];
  signal?: AbortSignal;
}

/** One selected project as the restore pass needs it. */
interface Target {
  outcome: ProjectRestore;
  destinationKey: string;
  /** Set when the folder changes: the transcripts get the new folder. */
  move?: { from: string; to: string };
}

/** The selected projects of one store, by project folder name and by session id. */
interface StorePlan {
  source: RestoreSource;
  byKey: Map<string, Target>;
  bySession: Map<string, Target>;
}

/** A folder as given, without trailing slashes (the root stays `/`). */
export const dropTrailingSlash = (folder: string): string => (folder.length > 1 ? folder.replace(/\/+$/, "") : folder);
const isSegment = (name: string): boolean => name !== "" && name !== "." && name !== ".." && !name.includes("/") && !name.includes("\0");

function targetOf(selection: RestoreSelection, project: BackupProject, source: RestoreSource): Target | RestoreFailure {
  const target = dropTrailingSlash(selection.target);
  if (!path.isAbsolute(target) || target.includes("\0")) return { code: "bad-target" };
  const moved = target !== project.folder;
  const destinationKey = moved ? source.rules.keyOf(target) : project.key;
  if (!isSegment(destinationKey)) return { code: "bad-target" };
  const outcome = { source: project.source, label: project.label, folder: project.folder, target, files: 0, bytes: 0, existing: 0, skipped: 0 };
  return { outcome, destinationKey, move: moved ? { from: project.folder, to: target } : undefined };
}

function addTarget(plan: StorePlan, project: BackupProject, target: Target): RestoreFailure | undefined {
  const keys = [...plan.byKey.values()].map((item) => item.destinationKey);
  if (plan.byKey.has(project.key) || keys.includes(target.destinationKey)) return { code: "duplicate" };
  plan.byKey.set(project.key, target);
  for (const id of sessionIdsOf(project)) if (!plan.bySession.has(id)) plan.bySession.set(id, target);
  return undefined;
}

/** Checks every selection and groups them by store. Nothing is read or written yet. */
function planOf(options: RestoreOptions): { plans: Map<string, StorePlan>; targets: Target[] } | RestoreFailure {
  const plans = new Map<string, StorePlan>();
  const targets: Target[] = [];
  for (const selection of options.selections) {
    const source = options.sources.find((item) => item.id === selection.source);
    const project = options.scan.projects.find((item) => item.source === selection.source && item.key === selection.key);
    // A copy of a scanned project has lost its session ids: refused rather than restored without its per-session stores.
    if (source === undefined || project === undefined || sessionIdsOf(project).size !== project.sessions) return { code: "unknown-project" };
    const target = targetOf(selection, project, source);
    if (!("outcome" in target)) return target;
    const plan = plans.get(source.id) ?? { source, byKey: new Map(), bySession: new Map() };
    plans.set(source.id, plan);
    const refused = addTarget(plan, project, target);
    if (refused) return refused;
    targets.push(target);
  }
  return { plans, targets };
}

/** Where an archived path goes in the store, or undefined when it is not restored. */
interface Destination {
  relative: string;
  target?: Target;
  /** Set for a transcript whose folder changes. */
  move?: Target["move"];
}

function destinationOf(plan: StorePlan, relative: string): Destination | undefined {
  const { rules } = plan.source;
  const segments = relative.split("/");
  const [top, second] = segments;
  if (top === undefined) return undefined;
  // The top-level folders themselves: only their modes matter, for creating them.
  if (second === undefined) return top === rules.projects || rules.sessionStores.includes(top) ? { relative } : undefined;
  if (top === rules.projects) {
    const target = plan.byKey.get(second);
    if (target === undefined) return undefined;
    const move = segments.length > 2 && relative.endsWith(rules.transcriptSuffix) ? target.move : undefined;
    return { relative: [top, target.destinationKey, ...segments.slice(2)].join("/"), target, move };
  }
  const target = rules.sessionStores.includes(top) ? plan.bySession.get(second) : undefined;
  return target === undefined ? undefined : { relative, target };
}

interface OpenFile {
  target: Target;
  handle: FileHandle;
  temporary: string;
  destination: string;
  mode: number;
  mtimeMs: number;
  rewriter?: FolderRewriter;
  written: number;
}

/** Applies the archive's events to the stores: records folder modes, writes the selected files, ignores the rest. */
class Restorer {
  private readonly modes = new Map<string, Map<string, number>>();
  private readonly makers = new Map<string, FolderMaker>();
  private rootModes = new Map<string, number | undefined>();
  private open: OpenFile | undefined;

  constructor(private readonly plans: Map<string, StorePlan>) {}

  manifest(manifest: Manifest): void {
    this.rootModes = new Map(manifest.sources.map((source) => [source.id, source.mode]));
  }

  folder(source: string, relative: string, mode: number): void {
    const plan = this.plans.get(source);
    const destination = plan === undefined ? undefined : destinationOf(plan, relative);
    if (destination !== undefined) this.modesOf(source).set(destination.relative, mode);
  }

  async file(source: string, relative: string, mode: number, mtimeMs: number): Promise<void> {
    const plan = this.plans.get(source);
    const destination = plan === undefined ? undefined : destinationOf(plan, relative);
    if (plan === undefined || destination?.target === undefined) return;
    const { target } = destination;
    const absolute = path.join(plan.source.root, ...destination.relative.split("/"));
    if (!isWithin(absolute, plan.source.root) || !(await this.makerOf(plan).ensure(path.posix.dirname(destination.relative)))) {
      target.outcome.skipped += 1;
      return;
    }
    const state = await destinationState(absolute);
    if (state !== "free") {
      target.outcome[state === "link" ? "skipped" : "existing"] += 1;
      return;
    }
    const { handle, file } = await openTemporary(path.dirname(absolute));
    const { move } = destination;
    const rewriter = move ? new FolderRewriter(plan.source.rules.folderField, move.from, move.to) : undefined;
    this.open = { target, handle, temporary: file, destination: absolute, mode, mtimeMs, rewriter, written: 0 };
  }

  async data(data: Buffer): Promise<void> {
    if (this.open === undefined) return;
    this.open.written += await writeAll(this.open.handle, this.open.rewriter ? this.open.rewriter.push(data) : [data]);
  }

  /** The file's bytes checked out: it gets its mode, time, and name, unless a file took the name meanwhile. */
  async fileEnd(): Promise<void> {
    const open = this.open;
    if (open === undefined) return;
    open.written += await writeAll(open.handle, open.rewriter?.end() ?? []);
    // Until here a failure leaves `open` for `discard`; `placeFile` removes the temporary name itself.
    await finishTemporary(open.handle, open.mode, open.mtimeMs);
    this.open = undefined;
    if ((await placeFile(open.temporary, open.destination)) === "exists") {
      open.target.outcome.existing += 1;
      return;
    }
    open.target.outcome.files += 1;
    open.target.outcome.bytes += open.written;
  }

  /** Removes the file being written, if any. Files already placed stay. */
  async discard(): Promise<void> {
    const open = this.open;
    this.open = undefined;
    if (open === undefined) return;
    await open.handle.close().catch(() => undefined);
    await fs.rm(open.temporary, { force: true }).catch(() => undefined);
  }

  private modesOf(source: string): Map<string, number> {
    const modes = this.modes.get(source) ?? new Map<string, number>();
    this.modes.set(source, modes);
    return modes;
  }

  private makerOf(plan: StorePlan): FolderMaker {
    const id = plan.source.id;
    const maker = this.makers.get(id) ?? new FolderMaker(plan.source.root, this.modesOf(id), this.rootModes.get(id));
    this.makers.set(id, maker);
    return maker;
  }
}

async function apply(restorer: Restorer, event: ArchiveEvent): Promise<void> {
  if (event.kind === "manifest") restorer.manifest(event.manifest);
  else if (event.kind === "folder") restorer.folder(event.folder.source, event.folder.path, event.folder.mode);
  else if (event.kind === "file") await restorer.file(event.file.source, event.file.path, event.file.mode, event.file.mtimeMs);
  else if (event.kind === "data") await restorer.data(event.data);
  else if (event.kind === "file-end") await restorer.fileEnd();
}

/** A store root that exists but is a link or not a folder: nothing is written into it. */
async function unsafeRoots(plans: Map<string, StorePlan>): Promise<boolean> {
  for (const plan of plans.values()) {
    const stat = await fs.lstat(plan.source.root).catch(() => undefined);
    if (stat !== undefined && !stat.isDirectory()) return true;
  }
  return false;
}

function summaryOf(targets: readonly Target[]): RestoreSummary {
  const projects = targets.map((target) => target.outcome);
  const sum = (field: "files" | "bytes" | "existing" | "skipped"): number => projects.reduce((total, project) => total + project[field], 0);
  return { projects, files: sum("files"), bytes: sum("bytes"), existing: sum("existing"), skipped: sum("skipped") };
}

async function run(options: RestoreOptions, restorer: Restorer): Promise<RestoreFailure | undefined> {
  try {
    for await (const event of readArchive(options.file, options.password)) {
      if (options.signal?.aborted) return { code: "interrupted" };
      if (event.kind === "failed") return { code: "read-failed", read: event.failure };
      if (event.kind === "end") return undefined;
      await apply(restorer, event);
    }
    return { code: "read-failed", read: { code: "invalid" } };
  } catch (error) {
    return { code: "write-failed", errno: errnoOf(error) };
  } finally {
    await restorer.discard();
  }
}

/**
 * Restores the selected projects of a scanned backup into the stores under the home folder: each project folder (renamed for a new
 * folder, with its transcripts' `cwd` moved along) and its sessions' entries of the per-session stores. Only new files are written;
 * a file that exists is kept and counted. A file is placed only after its checksum is confirmed. Never throws.
 */
export async function restoreBackup(options: RestoreOptions): Promise<RestoreResult> {
  const planned = planOf(options);
  if (!("plans" in planned)) return { ok: false, failure: planned };
  if (await unsafeRoots(planned.plans)) return { ok: false, failure: { code: "unsafe-store" } };
  const failure = await run(options, new Restorer(planned.plans));
  const summary = summaryOf(planned.targets);
  return failure === undefined ? { ok: true, summary } : { ok: false, failure, summary };
}
