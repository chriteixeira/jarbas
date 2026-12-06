import os from "node:os";
import { catalogEntrySchema, isNativeId, nativeSchema, projectPathSchema } from "../catalog/catalog.js";
import type { CatalogEntry, Provider, SessionCatalog, Transaction, TransactionContext } from "../catalog/catalog.js";
import { raceTimeout, TIMED_OUT } from "../process/within.js";
import { canonicalIfExists, isInside } from "../storage/paths.js";
import { ProviderUnavailableError, ProviderUnsupportedError } from "../providers/types.js";
import type { DiscoveredSession, ListResult, SessionLister } from "../providers/types.js";

export const LISTER_TIMEOUT_MS = 5000;
const FIXED_TEMP_ROOTS = ["/tmp", "/private/tmp", "/var/folders", "/private/var/folders"];

export interface SyncOptions {
  include: string[];
  exclude: string[];
  /** Overrides the always-excluded temporary roots (tests). */
  tempRoots?: string[];
  timeoutMs?: number;
}
export interface SyncCounts {
  added: number;
  updated: number;
  markedMissing: number;
  skipped: number;
  filteredOut: number;
}
export interface SyncFailure {
  provider: Provider;
  message: string;
  /** The reason alone, as fixed text: the error name and code, or the timeout. Safe to print. */
  detail: string;
}
/** A provider that listed successfully, with the number of sessions that passed mapping (before filters). */
interface ProviderListing {
  provider: Provider;
  sessions: number;
}
/** A provider whose CLI is installed but too old to list. A fixed notice, not a failure: it does not change the exit code. */
interface SyncUnsupported {
  provider: Provider;
  /** The provider module's own fixed text. Safe to print. */
  message: string;
}
/** A provider that listed successfully but whose result was not applied in full. */
export interface SyncWarning {
  provider: Provider;
  /** `empty`: the provider listed nothing while the catalog holds its entries. `incomplete`: it has more sessions than Jarbas reads, or its listing stopped early. */
  kind: "empty" | "incomplete";
  message: string;
}
export interface SyncOutcome {
  counts: SyncCounts;
  listed: ProviderListing[];
  failures: SyncFailure[];
  /** Providers whose CLI went missing between detection and start. Not a failure. */
  unavailable: Provider[];
  /** Providers whose CLI is too old. Their entries are left untouched. */
  unsupported: SyncUnsupported[];
  warnings: SyncWarning[];
}
interface Merged {
  counts: SyncCounts;
  warnings: SyncWarning[];
}

interface Listed {
  provider: Provider;
  sessions: DiscoveredSession[];
  skipped: number;
  skippedIds: string[];
  complete: boolean;
}
interface Unavailable {
  provider: Provider;
  unavailable: true;
}
interface Unsupported {
  provider: Provider;
  unsupported: string;
}
interface FilterRules {
  include: string[];
  exclude: string[];
  tempRoots: string[];
}

function keyOf(provider: Provider, nativeSessionId: string): string {
  return JSON.stringify([provider, nativeSessionId]);
}

export async function defaultTempRoots(): Promise<string[]> {
  return [...new Set([await canonicalIfExists(os.tmpdir()), os.tmpdir(), ...FIXED_TEMP_ROOTS])];
}

/** Exclude wins over include. An empty include list means everything is included. */
export function passesFilters(projectPath: string, rules: FilterRules): boolean {
  const inside = (roots: string[]): boolean => roots.some((root) => isInside(projectPath, root));
  if (inside(rules.tempRoots) || inside(rules.exclude)) return false;
  return rules.include.length === 0 || inside(rules.include);
}

/** Jarbas's own timeout. Its message is fixed text, so it is safe to print. */
class TimeoutError extends Error {}

async function withTimeout<T>(task: () => Promise<T>, milliseconds: number, message: string): Promise<T> {
  const result = await raceTimeout(task, milliseconds);
  if (result === TIMED_OUT) throw new TimeoutError(message);
  return result;
}

const PLAIN_TOKEN = /^[A-Za-z0-9_.-]{1,40}$/;

/**
 * A provider's error message may quote conversation content, so it is never printed. Only a fixed
 * sentence, the error's name, and its code (when each is a short plain token) are reported.
 */
function describeListingError(error: unknown): string {
  const name = error instanceof Error && PLAIN_TOKEN.test(error.name) ? error.name : "UnknownError";
  const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" && PLAIN_TOKEN.test(error.code)
    ? error.code : undefined;
  return `${name}${code !== undefined ? `, code ${code}` : ""}`;
}

/** Real path when the directory exists, as reported otherwise. */
async function canonicaliseProjects(sessions: DiscoveredSession[]): Promise<DiscoveredSession[]> {
  const cache = new Map<string, Promise<string>>();
  const resolve = (reported: string): Promise<string> => {
    let found = cache.get(reported);
    if (!found) {
      found = canonicalIfExists(reported).then((real) => (projectPathSchema.safeParse(real).success ? real : reported));
      cache.set(reported, found);
    }
    return found;
  };
  return Promise.all(sessions.map(async (session) => ({ ...session, projectPath: await resolve(session.projectPath) })));
}

async function listAndCanonicalise(lister: SessionLister): Promise<Listed> {
  const result: ListResult = await lister.list();
  return {
    provider: lister.provider, sessions: await canonicaliseProjects(result.sessions),
    skipped: result.skipped, skippedIds: result.skippedIds ?? [], complete: result.complete !== false,
  };
}

/** Listing and project canonicalisation share one time budget per provider. */
async function listOne(lister: SessionLister, timeoutMs: number): Promise<Listed | SyncFailure | Unavailable | Unsupported> {
  const provider = lister.provider;
  try {
    return await withTimeout(() => listAndCanonicalise(lister), timeoutMs, `${provider} listing timed out after ${timeoutMs} ms`);
  } catch (error) {
    if (error instanceof ProviderUnavailableError) return { provider, unavailable: true };
    if (error instanceof ProviderUnsupportedError) return { provider, unsupported: error.message };
    if (error instanceof TimeoutError) return { provider, message: error.message, detail: `timed out after ${timeoutMs} ms` };
    const detail = describeListingError(error);
    return { provider, message: `${provider} listing failed (${detail})`, detail };
  }
}

/** Each root as stored plus its real path when it exists now, so either spelling matches. */
async function withCanonicalSpelling(roots: string[]): Promise<string[]> {
  const spellings = await Promise.all(roots.map(async (root) => [root, await canonicalIfExists(root)]));
  return [...new Set(spellings.flat())];
}

/** Resolves the filter roots inside the same time budget as the listing. */
async function resolveRules(options: SyncOptions, timeoutMs: number): Promise<FilterRules> {
  const build = async (): Promise<FilterRules> => {
    const [include, exclude, tempRoots] = await Promise.all([
      withCanonicalSpelling(options.include), withCanonicalSpelling(options.exclude), options.tempRoots ?? defaultTempRoots(),
    ]);
    return { include, exclude, tempRoots };
  };
  return withTimeout(build, timeoutMs, `resolving project filters timed out after ${timeoutMs} ms`);
}

type Native = NonNullable<CatalogEntry["native"]>;

/** The stored form of a session's provider fields, or undefined when the catalog would reject it. */
function toNative(session: DiscoveredSession): Native | undefined {
  const parsed = nativeSchema.safeParse({
    ...(session.nativeTitle !== undefined ? { title: session.nativeTitle } : {}),
    ...(session.nativeCreatedAt !== undefined ? { createdAt: session.nativeCreatedAt } : {}),
    updatedAt: session.nativeUpdatedAt,
    ...(session.gitBranch !== undefined ? { gitBranch: session.gitBranch } : {}),
    ...(session.sizeBytes !== undefined ? { sizeBytes: session.sizeBytes } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

function sameNative(a: CatalogEntry["native"], b: Native): boolean {
  return a !== undefined && a.title === b.title && a.createdAt === b.createdAt && a.updatedAt === b.updatedAt && a.gitBranch === b.gitBranch
    && a.sizeBytes === b.sizeBytes;
}

/**
 * Refreshes only provider-reported fields. The user's title, purpose, archive flag, project,
 * and source are never touched. `firstSeenAt` is set once, when a sync first sees the session,
 * and never moves. A sync that learns nothing new writes nothing.
 */
function refresh(entry: CatalogEntry, native: Native, now: string): boolean {
  if (sameNative(entry.native, native) && !entry.missing && entry.firstSeenAt !== undefined) return false;
  entry.native = native;
  entry.missing = false;
  entry.firstSeenAt ??= now;
  return true;
}

function newEntry(session: DiscoveredSession, native: Native, context: TransactionContext): CatalogEntry | undefined {
  const parsed = catalogEntrySchema.safeParse({
    id: context.newId(), provider: session.provider, nativeSessionId: session.nativeSessionId,
    projectPath: session.projectPath, source: "discovered", native, missing: false,
    firstSeenAt: context.now, createdAt: context.now, updatedAt: context.now, archived: false,
  });
  return parsed.success ? parsed.data : undefined;
}

function dedupe(sessions: DiscoveredSession[]): Map<string, DiscoveredSession> {
  return new Map(sessions.map((session) => [keyOf(session.provider, session.nativeSessionId), session]));
}

const EMPTY_LISTING = "reported no sessions; existing entries were left unchanged";
const INCOMPLETE_LISTING = "returned more sessions than Jarbas reads; missing sessions were not checked";

/**
 * Providers that listed nothing at all (no sessions, none skipped, no skipped IDs) while the
 * catalog holds entries of theirs that were seen and are not missing. Such a result is more
 * likely a broken listing than a real clean slate, so those entries are not marked missing. A
 * provider that reported skipped IDs did report something, so the guard leaves it alone.
 */
function emptyListings(entries: CatalogEntry[], listed: Listed[]): Set<Provider> {
  const guarded = listed.filter((item) => item.complete && item.sessions.length === 0 && item.skipped === 0 && item.skippedIds.length === 0
    && entries.some((entry) => entry.provider === item.provider && entry.firstSeenAt !== undefined && !entry.missing));
  return new Set(guarded.map((item) => item.provider));
}

function markMissing(entries: CatalogEntry[], reported: Set<string>, providers: Set<Provider>): number {
  let marked = 0;
  for (const entry of entries) {
    const gone = providers.has(entry.provider) && entry.firstSeenAt !== undefined && !entry.missing
      && !reported.has(keyOf(entry.provider, entry.nativeSessionId));
    if (gone) { entry.missing = true; marked += 1; }
  }
  return marked;
}

function mergeSessions(entries: CatalogEntry[], context: TransactionContext, sessions: Map<string, DiscoveredSession>, rules: FilterRules, counts: SyncCounts): void {
  const index = new Map(entries.map((entry) => [keyOf(entry.provider, entry.nativeSessionId), entry]));
  for (const [key, session] of sessions) {
    const native = toNative(session);
    const existing = index.get(key);
    // An ID without its provider's shape is neither added nor refreshed. It stays reported, so an entry is not marked missing.
    if (!native || !isNativeId(session.provider, session.nativeSessionId)) {
      counts.skipped += 1; // One unstorable session must not make the whole write fail.
    } else if (existing) {
      if (refresh(existing, native, context.now)) counts.updated += 1;
    } else if (!passesFilters(session.projectPath, rules)) {
      counts.filteredOut += 1;
    } else {
      const entry = newEntry(session, native, context);
      if (entry) { entries.push(entry); counts.added += 1; } else counts.skipped += 1;
    }
  }
}

/** The whole merge, run inside one catalog transaction. Entries are never deleted. */
function merge(entries: CatalogEntry[], context: TransactionContext, listed: Listed[], rules: FilterRules): Transaction<Merged> {
  const counts: SyncCounts = { added: 0, updated: 0, markedMissing: 0, skipped: listed.reduce((sum, item) => sum + item.skipped, 0), filteredOut: 0 };
  const sessions = dedupe(listed.flatMap((item) => item.sessions));
  mergeSessions(entries, context, sessions, rules, counts);
  const guarded = emptyListings(entries, listed);
  const reported = new Set([...sessions.keys(), ...listed.flatMap((item) => item.skippedIds.map((id) => keyOf(item.provider, id)))]);
  const incomplete = new Set(listed.filter((item) => !item.complete).map((item) => item.provider));
  // An incomplete listing still adds and refreshes entries above, but cannot tell what is gone.
  const checked = new Set(listed.map((item) => item.provider).filter((provider) => !guarded.has(provider) && !incomplete.has(provider)));
  counts.markedMissing = markMissing(entries, reported, checked);
  const warnings = [
    ...[...guarded].map((provider): SyncWarning => ({ provider, kind: "empty", message: `${provider} ${EMPTY_LISTING}` })),
    ...[...incomplete].map((provider): SyncWarning => ({ provider, kind: "incomplete", message: `${provider} ${INCOMPLETE_LISTING}` })),
  ];
  return { result: { counts, warnings }, changed: counts.added + counts.updated + counts.markedMissing > 0 };
}

/** A sync that read nothing. Copy it before changing it. */
export const NO_COUNTS: SyncCounts = { added: 0, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 };

/**
 * Lists every provider, then merges the successful results into the catalog as one write.
 * A provider that fails or times out is reported and leaves its entries untouched. Listing,
 * project canonicalisation, and filter resolution share one time budget; a call that is
 * abandoned at the deadline is not cancelled.
 */
export async function syncCatalog(catalog: SessionCatalog, listers: SessionLister[], options: SyncOptions): Promise<SyncOutcome> {
  const timeoutMs = options.timeoutMs ?? LISTER_TIMEOUT_MS;
  const rulesPending = resolveRules(options, timeoutMs);
  rulesPending.catch(() => undefined); // Awaited below. This only stops an unhandled rejection when every provider failed first.
  const results = await Promise.all(listers.map((lister) => listOne(lister, timeoutMs)));
  const failures = results.filter((item): item is SyncFailure => "message" in item);
  const unavailable = results.filter((item): item is Unavailable => "unavailable" in item).map((item) => item.provider);
  const unsupported = results.filter((item): item is Unsupported => "unsupported" in item)
    .map((item): SyncUnsupported => ({ provider: item.provider, message: item.unsupported }));
  const listed = results.filter((item): item is Listed => "sessions" in item);
  const summary = listed.map((item): ProviderListing => ({ provider: item.provider, sessions: item.sessions.length }));
  if (listed.length === 0) return { counts: { ...NO_COUNTS }, listed: summary, failures, unavailable, unsupported, warnings: [] };
  const rules = await rulesPending;
  const { counts, warnings } = await catalog.transact((entries, context) => merge(entries, context, listed, rules));
  return { counts, listed: summary, failures, unavailable, unsupported, warnings };
}
