import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";

// Reject terminal controls, invisible formatting, and line separators at the boundary.
const visibleText = z.string().refine((value) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value), "control characters are not allowed");
const label = visibleText.min(1).max(500).refine((value) => value === value.trim(), "leading/trailing whitespace is not allowed");
export const providerSchema = z.enum(["claude-code", "codex"]);
const nativeId = visibleText.min(1).max(512)
  .refine((value) => value === value.trim() && !value.startsWith("-"), "session ID must not start with '-' or have surrounding whitespace");
const projectPath = visibleText.min(1).refine(path.isAbsolute, "project path must be absolute");

export const catalogEntrySchema = z.object({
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

const catalogSchema = z.object({
  version: z.literal(1),
  entries: z.array(catalogEntrySchema),
}).strict().superRefine(({ entries }, context) => {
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
});

export type CatalogEntry = z.infer<typeof catalogEntrySchema>;
export type Provider = z.infer<typeof providerSchema>;
type Catalog = z.infer<typeof catalogSchema>;
export interface CatalogDeps {
  now?: () => Date;
  newId?: () => string;
  /** Directory that relative project paths resolve against (default: process.cwd()). */
  cwd?: string;
}
export interface AddSession {
  provider: Provider;
  nativeSessionId: string;
  projectPath: string;
  title: string;
  purpose?: string;
}
export interface CatalogFilter {
  provider?: Provider;
  projectPath?: string;
  search?: string;
  includeArchived?: boolean;
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function unlinkIfPresent(file: string): Promise<void> {
  try { await fs.unlink(file); } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

async function assertRegularFileOrMissing(file: string): Promise<void> {
  try {
    if (!(await fs.lstat(file)).isFile()) throw new Error(`Catalog target is not a regular file: ${file}`);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export async function canonicalProject(directory: string, cwd: string): Promise<string> {
  visibleText.min(1).parse(directory);
  const canonical = await fs.realpath(path.resolve(cwd, directory));
  if (!(await fs.stat(canonical)).isDirectory()) throw new Error("Project must be an existing directory");
  return projectPath.parse(canonical);
}

/** Metadata only: this store never reads a provider's session files or invokes a provider. */
export class SessionCatalog {
  readonly file: string;
  constructor(file: string, private readonly deps: CatalogDeps = {}) {
    visibleText.min(1).parse(file);
    this.file = path.resolve(deps.cwd ?? process.cwd(), file);
  }

  private async read(): Promise<Catalog> {
    await assertRegularFileOrMissing(this.file);
    let handle;
    try {
      handle = await fs.open(this.file, constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (error) {
      if (isMissing(error)) return { version: 1, entries: [] };
      throw error;
    }
    try {
      const raw: unknown = JSON.parse(await handle.readFile("utf8"));
      return catalogSchema.parse(raw);
    } catch (error) {
      throw new Error(`Cannot read catalog ${this.file}: invalid or unsupported catalog; file left unchanged`, { cause: error });
    } finally {
      await handle.close();
    }
  }

  async list(filter: CatalogFilter = {}): Promise<CatalogEntry[]> {
    const query = filter.search?.toLowerCase();
    return (await this.read()).entries.filter((entry) =>
      (filter.includeArchived || !entry.archived)
      && (!filter.provider || entry.provider === filter.provider)
      && (!filter.projectPath || entry.projectPath === filter.projectPath)
      && (!query || [entry.id, entry.provider, entry.nativeSessionId, entry.projectPath, entry.title, entry.purpose ?? ""]
        .some((value) => value.toLowerCase().includes(query))),
    ).sort((a, b) => a.updatedAt === b.updatedAt
      ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      : (a.updatedAt > b.updatedAt ? -1 : 1));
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
        return { entry: existing, changed: false };
      }
      const timestamp = (this.deps.now?.() ?? new Date()).toISOString();
      const entry = catalogEntrySchema.parse({
        ...parsed, projectPath: canonical, id: this.deps.newId?.() ?? randomUUID(),
        createdAt: timestamp, updatedAt: timestamp, archived: false,
      });
      catalog.entries.push(entry);
      return { entry, changed: true };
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

  private find(entries: CatalogEntry[], id: string): CatalogEntry {
    z.uuid().parse(id);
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
      if (changed) entry.updatedAt = (this.deps.now?.() ?? new Date()).toISOString();
      return { entry, changed };
    });
  }

  private async mutate(change: (catalog: Catalog) => { entry: CatalogEntry; changed: boolean }): Promise<CatalogEntry> {
    const directory = path.dirname(this.file);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    if (!(await fs.lstat(directory)).isDirectory()) throw new Error("Catalog parent must be a directory, not a symlink");
    const lock = `${this.file}.lock`;
    let lockHandle;
    try {
      lockHandle = await fs.open(lock, "wx", 0o600);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EEXIST") {
        throw new Error(`Catalog is locked: ${lock}. Retry after the writer finishes; stale locks require manual inspection.`);
      }
      throw error;
    }
    let temporary: string | undefined;
    try {
      const catalog = await this.read();
      const result = change(catalog);
      if (!result.changed) return result.entry;
      catalogSchema.parse(catalog);
      const candidate = path.join(directory, `.${path.basename(this.file)}.${randomUUID()}.tmp`);
      const handle = await fs.open(candidate, "wx", 0o600);
      temporary = candidate;
      try {
        await handle.writeFile(`${JSON.stringify(catalog, null, 2)}\n`, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      await assertRegularFileOrMissing(this.file);
      await fs.rename(temporary, this.file);
      temporary = undefined;
      return result.entry;
    } finally {
      try {
        if (temporary) await unlinkIfPresent(temporary);
      } finally {
        try { await lockHandle.close(); } finally { await unlinkIfPresent(lock); }
      }
    }
  }
}
