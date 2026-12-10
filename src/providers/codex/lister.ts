import { z } from "zod";
import { nativeIdSchema, projectPathSchema } from "../../catalog/catalog.js";
import { CLI_NAMES, detectCli } from "../cli-detect.js";
import type { CliLookup } from "../cli-detect.js";
import { cleanText, cleanTitle, isoFromMilliseconds } from "../title.js";
import { JARBAS_VERSION } from "../../version.js";
import { ProviderUnavailableError } from "../types.js";
import type { DiscoveredSession, ListResult, SessionLister } from "../types.js";
import { AppServerError, withAppServer } from "./app-server.js";
import type { AppServerClient, AppServerOptions } from "./app-server.js";

/** The server caps the page size at 100. */
const PAGE_SIZE = 100;
const MAX_PAGES = 50;
const IMPORTED_SOURCES = new Set(["cli", "vscode"]);

/**
 * Page envelope. Items stay `unknown` so that one odd thread cannot fail the whole page. Other
 * keys are ignored.
 */
const pageSchema = z.object({
  data: z.array(z.unknown()),
  nextCursor: z.string().nullish(),
});

/** The only thread fields read. `.catch` turns a wrong type into "absent" instead of an error. Anything else, such as `path` or `gitInfo.originUrl`, is dropped by parsing. */
const threadSchema = z.object({
  id: z.string().optional().catch(undefined),
  cwd: z.string().optional().catch(undefined),
  createdAt: z.number().optional().catch(undefined),
  updatedAt: z.number().optional().catch(undefined),
  name: z.string().nullish().catch(undefined),
  preview: z.string().nullish().catch(undefined),
  gitInfo: z.object({ branch: z.string().nullish().catch(undefined) }).nullish().catch(undefined),
  source: z.unknown().optional(),
  parentThreadId: z.unknown().optional(),
  ephemeral: z.unknown().optional(),
});
type Thread = z.infer<typeof threadSchema>;

interface CodexListerDeps extends Omit<AppServerOptions, "command"> {
  /** Where `codex` is looked up on PATH (tests). */
  cli?: CliLookup;
}

function pageParams(cursor: string | undefined, archived: boolean): Record<string, unknown> {
  // `useStateDbOnly: true` must stay: without it `nextCursor` ends early and pagination is incomplete.
  // `modelProviders: []` means every provider. Left out, app-server lists only the provider that is configured now.
  // `recency_at` orders by last use, so a stop at the page cap keeps the most recently used threads.
  return {
    limit: PAGE_SIZE, useStateDbOnly: true, modelProviders: [], sortKey: "recency_at",
    ...(cursor !== undefined ? { cursor } : {}), ...(archived ? { archived: true } : {}),
  };
}

interface Listing {
  threads: unknown[];
  /** False when reading stopped early: at the page cap, or on a cursor that did not advance. */
  complete: boolean;
}

/**
 * Pages through `thread/list`, newest page first, and returns every thread once (by ID). A broken
 * server cannot make this run on or grow without bound: pages, items per page, and repeated
 * cursors are all limited, and hitting a limit returns what was read, marked incomplete.
 */
async function listThreads(client: AppServerClient, archived: boolean): Promise<Listing> {
  const threads: unknown[] = [];
  const seen = new Set<string>();
  const cursors = new Set<string>(); // Every cursor already followed. A repeat means the server is looping.
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const parsed = pageSchema.safeParse(await client.request("thread/list", pageParams(cursor, archived)));
    if (!parsed.success) throw new AppServerError("E_PROTOCOL");
    for (const item of parsed.data.data.slice(0, PAGE_SIZE)) {
      const id = threadSchema.safeParse(item).data?.id;
      if (id !== undefined && seen.has(id)) continue;
      if (id !== undefined) seen.add(id);
      threads.push(item);
    }
    const next = parsed.data.nextCursor ?? undefined;
    if (next === undefined) return { threads, complete: true };
    if (cursors.has(next)) return { threads, complete: false };
    cursors.add(next);
    cursor = next;
  }
  return { threads, complete: false };
}

function isInteractiveSource(thread: Thread): boolean {
  return typeof thread.source === "string" && IMPORTED_SOURCES.has(thread.source);
}

function hasParentOrIsEphemeral(thread: Thread): boolean {
  const parent = thread.parentThreadId !== undefined && thread.parentThreadId !== null;
  const ephemeral = thread.ephemeral !== undefined && thread.ephemeral !== null && thread.ephemeral !== false;
  return parent || ephemeral;
}

/** Codex reports Unix seconds. */
function isoFromSeconds(seconds: number | undefined): string | undefined {
  return seconds === undefined ? undefined : isoFromMilliseconds(seconds * 1000);
}

/** Returns undefined when the thread is not imported or cannot be stored safely. The preview is only compared, never returned. */
export function mapCodexThread(thread: Thread): DiscoveredSession | undefined {
  if (!isInteractiveSource(thread) || hasParentOrIsEphemeral(thread)) return undefined;
  const id = nativeIdSchema.safeParse(thread.id);
  const project = projectPathSchema.safeParse(thread.cwd);
  const updated = isoFromSeconds(thread.updatedAt);
  if (!id.success || !project.success || updated === undefined) return undefined;
  return {
    provider: "codex",
    nativeSessionId: id.data,
    projectPath: project.data,
    nativeTitle: cleanTitle(thread.name ?? undefined, thread.preview ?? undefined),
    nativeCreatedAt: isoFromSeconds(thread.createdAt), // Optional: a missing or invalid creation time is left out.
    nativeUpdatedAt: updated,
    gitBranch: cleanText(thread.gitInfo?.branch ?? "") || undefined,
  };
}

function validId(thread: Thread): string | undefined {
  return nativeIdSchema.safeParse(thread.id).success ? thread.id : undefined;
}

function parseThread(item: unknown): Thread {
  const parsed = threadSchema.safeParse(item);
  return parsed.success ? parsed.data : { source: undefined, parentThreadId: undefined, ephemeral: undefined };
}

function toResult(active: Listing, archived: Listing): ListResult {
  const sessions: DiscoveredSession[] = [];
  const skippedIds: string[] = [];
  let skipped = 0;
  for (const item of active.threads) {
    const thread = parseThread(item);
    const mapped = mapCodexThread(thread);
    if (mapped) { sessions.push(mapped); continue; }
    skipped += 1;
    const id = validId(thread);
    if (id !== undefined) skippedIds.push(id);
  }
  // Archived threads are not imported, but Codex did report them, so existing entries stay as they are.
  for (const item of archived.threads) {
    const id = validId(parseThread(item));
    if (id !== undefined) skippedIds.push(id);
  }
  const complete = active.complete && archived.complete;
  return { sessions, skipped, skippedIds, ...(complete ? {} : { complete: false }) };
}

/**
 * Lists Codex sessions by asking `codex app-server` for its thread index. One process serves
 * both passes (active, then archived) and one deadline covers them. The process is the exact
 * absolute path that detection found, looked up again at the start of every listing so that the
 * two always agree. Jarbas never reads Codex's conversation files, and it never stores a
 * preview or prompt text.
 */
export function createCodexLister(deps: CodexListerDeps = {}): SessionLister {
  const { cli, ...options } = deps;
  return {
    provider: "codex",
    needsCli: true,
    detect: () => detectCli(CLI_NAMES.codex, cli),
    async list() {
      const detection = await detectCli(CLI_NAMES.codex, cli);
      if (detection.cli !== "found" || detection.path === undefined) throw new ProviderUnavailableError();
      return withAppServer({ ...options, command: detection.path }, async (client) => {
        await client.initialize(JARBAS_VERSION);
        const active = await listThreads(client, false);
        const archived = await listThreads(client, true);
        return toResult(active, archived);
      });
    },
  };
}
