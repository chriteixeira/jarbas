import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { mutatePrivateFile, readPrivateFile } from "../storage/private-file.js";
import { isObject, unknownKeys } from "../storage/unknown-keys.js";
import type { JsonObject } from "../storage/unknown-keys.js";

/** Rejects terminal controls, invisible formatting, and line separators. Shared with the config path check. */
export const visibleText = z.string().refine((value) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value), "control characters are not allowed");
const label = visibleText.min(1).max(500).refine((value) => value === value.trim(), "leading/trailing whitespace is not allowed");
export const providerSchema = z.enum(["claude-code", "codex", "opencode"]);
const nativeId = visibleText.min(1).max(512)
  .refine((value) => value === value.trim() && !value.startsWith("-"), "session ID must not start with '-' or have surrounding whitespace");
const projectPath = visibleText.min(1).refine(path.isAbsolute, "project path must be absolute");
const nativeText = visibleText.min(1).max(200).refine((value) => value === value.trim(), "leading/trailing whitespace is not allowed");

/**
 * The catalog's loose native session ID rules. A stored entry only has to pass these, so an entry with an
 * odd ID still loads, lists, and can be removed. Anything that adds an ID by hand, imports one, or starts
 * or asks a program about one uses `isNativeId` instead.
 */
export const nativeIdSchema = nativeId;

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
/**
 * The strict shape of a real session ID, per provider. Claude Code session IDs and Codex thread IDs are
 * UUIDs (Codex uses version 7; no version is pinned). OpenCode IDs are `ses_` and letters and digits.
 */
const NATIVE_ID_PATTERNS: Record<Provider, RegExp> = {
  "claude-code": UUID,
  codex: UUID,
  opencode: /^ses_[A-Za-z0-9]{1,100}$/,
};

/** True when `id` has the shape of a real session ID of `provider`: no space, slash, dot, quote, `$`, `;`, or leading `-` can pass. */
export function isNativeId(provider: Provider, id: unknown): id is string {
  return typeof id === "string" && NATIVE_ID_PATTERNS[provider].test(id);
}

/** A schema for `parseValue`: the session ID of `provider`. Its message never carries the value. */
export function nativeIdFor(provider: Provider): z.ZodType<string> {
  return z.string().refine((id) => isNativeId(provider, id), "not a valid session ID for this provider");
}
/** A Jarbas catalog ID. */
export const catalogIdSchema = z.uuid();
/** The catalog's project path rules, shared with discovery. */
export const projectPathSchema = projectPath;
const sourceSchema = z.enum(["manual", "discovered"]);

// A catalog written by a newer version must not break this one. No object here is strict: a key this version does not know is ignored
// on read and kept on a write (`withUnknown`). An entry of a provider this version does not know is left out of what the program sees
// and kept as it is on a write. A known key with a wrong type or value is still an error, and fails the whole catalog.

/** Provider-reported fields, refreshed on every sync. Never holds the first prompt or conversation content. */
export const nativeSchema = z.object({
  title: nativeText.optional(),
  createdAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime(),
  gitBranch: nativeText.optional(),
  /** Size of the native session file in bytes. Optional, so files written before it existed stay valid. */
  sizeBytes: z.int().nonnegative().optional(),
});

export const catalogEntrySchema = z.object({
  id: z.uuid(),
  provider: providerSchema,
  nativeSessionId: nativeId,
  projectPath,
  title: label.optional(),
  purpose: label.optional(),
  source: sourceSchema,
  native: nativeSchema.optional(),
  missing: z.boolean(),
  firstSeenAt: z.iso.datetime().optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  archived: z.boolean(),
});

const entryV1Schema = z.object({
  id: z.uuid(),
  provider: providerSchema,
  nativeSessionId: nativeId,
  projectPath,
  title: label,
  purpose: label.optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  archived: z.boolean(),
}).strict();

function rejectDuplicates({ entries }: { entries: { id: string; provider: string; nativeSessionId: string }[] }, context: z.RefinementCtx): void {
  const ids = new Set<string>();
  const nativeIds = new Set<string>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.provider, entry.nativeSessionId]);
    if (ids.has(entry.id) || nativeIds.has(key)) {
      context.addIssue({ code: "custom", message: "duplicate catalog ID or provider/session ID" });
    }
    ids.add(entry.id);
    nativeIds.add(key);
  }
}

const catalogSchema = z.object({
  /** 2, or higher when a newer version wrote the file: its known parts are read with the same rules, and a write keeps its number. */
  version: z.int().min(2),
  entries: z.array(catalogEntrySchema),
}).superRefine(rejectDuplicates);

/** True for an entry a newer version wrote for a provider this one does not know: an object whose `provider` is another string. */
function isForeignEntry(value: unknown): boolean {
  return isObject(value) && typeof value.provider === "string" && !providerSchema.safeParse(value.provider).success;
}

/** The stored catalog as the program sees it: the entries of unknown providers left out before the known ones are checked. */
const storedCatalogSchema = z.object({
  version: z.int().min(2),
  entries: z.array(z.unknown()).transform((entries) => entries.filter((entry) => !isForeignEntry(entry))),
}).pipe(catalogSchema);

// Version 1 catalogs (written before this rule, never by a newer version) stay strict. They are accepted on read and become version 2 on the next write.
const catalogV1Schema = z.object({
  version: z.literal(1),
  entries: z.array(entryV1Schema),
}).strict().superRefine(rejectDuplicates).transform((catalog): z.infer<typeof catalogSchema> => ({
  version: 2,
  entries: catalog.entries.map((entry) => ({ ...entry, source: "manual" as const, missing: false })),
}));

const readableCatalogSchema = z.union([storedCatalogSchema, catalogV1Schema]);

export type CatalogEntry = z.infer<typeof catalogEntrySchema>;
export type Provider = z.infer<typeof providerSchema>;
type Catalog = z.infer<typeof catalogSchema>;
export interface CatalogDeps {
  now?: () => Date;
  newId?: () => string;
  /** Directory that relative project paths resolve against (default: process.cwd()). */
  cwd?: string;
  /** Set only when the file is the default one: the data directory Jarbas owns, which a write tightens to 0700. */
  managedDirectory?: string;
}
export interface AddSession {
  provider: Provider;
  nativeSessionId: string;
  projectPath: string;
  title: string;
  purpose?: string;
}
interface CatalogFilter {
  provider?: Provider;
  projectPath?: string;
  search?: string;
  includeArchived?: boolean;
}

export function displayTitle(entry: CatalogEntry): string {
  return entry.title ?? entry.native?.title ?? "Untitled";
}

const CATALOG_KEYS = Object.keys(catalogSchema.shape);
const ENTRY_KEYS = Object.keys(catalogEntrySchema.shape);
const NATIVE_KEYS = Object.keys(nativeSchema.shape);

/** `entry` as stored: a fresh object with the keys this version does not know from its stored form `raw`, also inside `native`. */
function storedEntry(entry: CatalogEntry, raw: JsonObject): JsonObject {
  const stored: JsonObject = { ...entry, ...unknownKeys(raw, ENTRY_KEYS) };
  if (entry.native !== undefined && isObject(raw.native)) stored.native = { ...entry.native, ...unknownKeys(raw.native, NATIVE_KEYS) };
  return stored;
}

/**
 * The entries as stored, in the order of the file: an unknown provider's entry as it was, a known one with its unknown keys, a removed
 * one left out. Entries that are not in the file yet (just added) go last, in their order.
 */
function storedEntries(rawEntries: unknown[], entries: CatalogEntry[]): unknown[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const placed = new Set<string>();
  const stored: unknown[] = [];
  for (const raw of rawEntries) {
    if (isForeignEntry(raw)) {
      stored.push(raw);
      continue;
    }
    const entry = isObject(raw) && typeof raw.id === "string" ? byId.get(raw.id) : undefined;
    if (entry === undefined || !isObject(raw)) continue; // removed by this write
    stored.push(storedEntry(entry, raw));
    placed.add(entry.id);
  }
  return [...stored, ...entries.filter((entry) => !placed.has(entry.id))];
}

/**
 * `catalog` as stored: with what a newer version wrote in `file` that this one does not know (top-level keys, entry keys, and the
 * entries of unknown providers), so going back and forth between versions loses nothing. Nothing is kept from version 1.
 */
function withUnknown(file: unknown, catalog: Catalog): JsonObject {
  if (!isObject(file) || file.version === 1 || !Array.isArray(file.entries)) return catalog;
  return { ...catalog, ...unknownKeys(file, CATALOG_KEYS), entries: storedEntries(file.entries, catalog.entries) };
}

function lastActivity(entry: CatalogEntry): number {
  return Date.parse(entry.native?.updatedAt ?? entry.updatedAt);
}

/** Newest last activity first, then by catalog ID so the order is stable. Shared with the TUI. */
export function compareEntries(a: CatalogEntry, b: CatalogEntry): number {
  return lastActivity(b) - lastActivity(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The fixed text when a project folder cannot be resolved. It never carries the path: a file system error quotes it. */
const PROJECT_UNUSABLE = "Project must be an existing directory";

/** The real path of an existing project directory, relative paths resolved from `cwd`. Any failure is the fixed `PROJECT_UNUSABLE`. */
export async function canonicalProject(directory: string, cwd: string): Promise<string> {
  visibleText.min(1).parse(directory);
  let canonical: string;
  try {
    canonical = await fs.realpath(path.resolve(cwd, directory));
    if (!(await fs.stat(canonical)).isDirectory()) throw new Error(PROJECT_UNUSABLE);
  } catch (error) {
    throw new Error(PROJECT_UNUSABLE, { cause: error });
  }
  return projectPath.parse(canonical);
}

/** What a transaction receives to build new entries: the clock reading and the ID generator. */
export interface TransactionContext {
  now: string;
  newId: () => string;
}
export interface Transaction<T> {
  result: T;
  changed: boolean;
}

/** Metadata only: this store never reads a provider's session files or invokes a provider. */
export class SessionCatalog {
  readonly file: string;
  constructor(file: string, private readonly deps: CatalogDeps = {}) {
    visibleText.min(1).parse(file);
    this.file = path.resolve(deps.cwd ?? process.cwd(), file);
  }

  private parse(text: string | undefined): Catalog {
    if (text === undefined) return { version: 2, entries: [] };
    try {
      return readableCatalogSchema.parse(JSON.parse(text));
    } catch (error) {
      throw new Error(`Cannot read catalog ${this.file}: invalid or unsupported catalog; file left unchanged`, { cause: error });
    }
  }

  private async read(): Promise<Catalog> {
    return this.parse(await readPrivateFile(this.file, "Catalog"));
  }

  async list(filter: CatalogFilter = {}): Promise<CatalogEntry[]> {
    const query = filter.search?.toLowerCase();
    return (await this.read()).entries.filter((entry) =>
      (filter.includeArchived || !entry.archived)
      && (!filter.provider || entry.provider === filter.provider)
      && (!filter.projectPath || entry.projectPath === filter.projectPath)
      && (!query || [entry.id, entry.provider, entry.nativeSessionId, entry.projectPath, entry.title ?? "", entry.native?.title ?? "", entry.purpose ?? ""]
        .some((value) => value.toLowerCase().includes(query))),
    ).sort(compareEntries);
  }

  async show(id: string): Promise<CatalogEntry> {
    return this.find((await this.read()).entries, id);
  }

  async add(input: AddSession): Promise<CatalogEntry> {
    // Validate before touching the catalog, and canonicalize existing projects, including aliases.
    const parsed = z.object({
      provider: providerSchema, nativeSessionId: nativeId, projectPath: visibleText.min(1), title: label, purpose: label.optional(),
    }).strict().parse(input);
    const canonical = await canonicalProject(parsed.projectPath, this.deps.cwd ?? process.cwd());
    return this.mutate((catalog) => {
      const existing = catalog.entries.find((entry) => entry.provider === parsed.provider && entry.nativeSessionId === parsed.nativeSessionId);
      if (existing) {
        if (existing.projectPath !== canonical) throw new Error("Session already registered to a different project; it was not relinked");
        return { result: existing, changed: false };
      }
      const timestamp = this.timestamp();
      const entry = catalogEntrySchema.parse({
        ...parsed, projectPath: canonical, id: this.newId(), source: "manual", missing: false,
        createdAt: timestamp, updatedAt: timestamp, archived: false,
      });
      catalog.entries.push(entry);
      return { result: entry, changed: true };
    });
  }

  async rename(id: string, title: string): Promise<CatalogEntry> {
    label.parse(title);
    return this.update(id, (entry) => {
      if (entry.title === title) return false;
      entry.title = title;
      return true;
    });
  }

  async setArchived(id: string, archived: boolean): Promise<CatalogEntry> {
    return this.update(id, (entry) => {
      if (entry.archived === archived) return false;
      entry.archived = archived;
      return true;
    });
  }

  /** Deletes one entry from the catalog. The native session is not touched. Throws "not found" for an unknown ID. */
  async remove(id: string): Promise<void> {
    await this.transact((entries) => {
      entries.splice(entries.indexOf(this.find(entries, id)), 1);
      return { result: undefined, changed: true };
    });
  }

  /**
   * Deletes the entries of the given providers that discovery added (`source: "discovered"`), as one locked
   * write, and returns how many were removed. Entries added by hand (`source: "manual"`) are always kept.
   */
  async removeDiscovered(providers: readonly Provider[]): Promise<number> {
    return this.transact((entries) => {
      const kept = entries.filter((entry) => entry.source !== "discovered" || !providers.includes(entry.provider));
      const removed = entries.length - kept.length;
      entries.splice(0, entries.length, ...kept);
      return { result: removed, changed: removed > 0 };
    });
  }

  /**
   * Applies a change to every entry as one locked write. `change` may mutate `entries` in
   * place. When it reports no change, nothing is written and no lock or directory is created.
   * `change` runs once on a copy to decide that, then again under the lock on the current data.
   */
  async transact<T>(change: (entries: CatalogEntry[], context: TransactionContext) => Transaction<T>): Promise<T> {
    const context = (): TransactionContext => ({ now: this.timestamp(), newId: () => this.newId() });
    const preview = change(structuredClone((await this.read()).entries), context());
    if (!preview.changed) return preview.result;
    return this.mutate((catalog) => change(catalog.entries, context()));
  }

  private timestamp(): string {
    return (this.deps.now?.() ?? new Date()).toISOString();
  }

  private newId(): string {
    return this.deps.newId?.() ?? randomUUID();
  }

  private find(entries: CatalogEntry[], id: string): CatalogEntry {
    catalogIdSchema.parse(id);
    const entry = entries.find((item) => item.id === id);
    if (!entry) throw new Error(`Catalog entry not found: ${id}`);
    return entry;
  }

  private async update(id: string, change: (entry: CatalogEntry) => boolean): Promise<CatalogEntry> {
    // Fail on an unknown entry before mutate() creates the data directory or lock.
    this.find((await this.read()).entries, id);
    return this.mutate((catalog) => {
      const entry = this.find(catalog.entries, id);
      const changed = change(entry);
      if (changed) entry.updatedAt = this.timestamp();
      return { result: entry, changed };
    });
  }

  private async mutate<T>(change: (catalog: Catalog) => Transaction<T>): Promise<T> {
    return mutatePrivateFile(this.file, "Catalog", (text) => {
      const catalog = this.parse(text);
      const { result, changed } = change(catalog);
      if (!changed) return { result };
      catalogSchema.parse(catalog);
      const stored = text === undefined ? catalog : withUnknown(JSON.parse(text), catalog);
      return { result, next: `${JSON.stringify(stored, null, 2)}\n` };
    }, { managedDirectory: this.deps.managedDirectory });
  }
}
