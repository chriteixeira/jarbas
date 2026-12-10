import { z } from "zod";
import { projectPathSchema } from "../../catalog/catalog.js";
import { CLI_NAMES, detectCli } from "../cli-detect.js";
import type { CliLookup } from "../cli-detect.js";
import { cleanTitle, isoFromMilliseconds } from "../title.js";
import { ProviderUnavailableError, ProviderUnsupportedError } from "../types.js";
import type { DiscoveredSession, ListResult, SessionLister } from "../types.js";
import { checkOpencodeSessionWithin } from "./exists.js";
import { isOpencodeId } from "./id.js";
import { GRACE_MS, OpencodeError, runOpencode } from "./run.js";
import type { OpencodeOptions } from "./run.js";
import { UPGRADE_NOTICE, requireVersionTwo } from "./version.js";

/** One deadline for the version check and every page. */
const DEADLINE_MS = 3000;
/**
 * The longest a listing can take from start until the child is gone: the deadline, then a wait after
 * SIGTERM and one after SIGKILL. A test checks it against the provider budget (`LISTER_TIMEOUT_MS`).
 */
export const WORST_CASE_MS = DEADLINE_MS + 2 * GRACE_MS;
/** No new page is started with less than this much of the deadline left. */
const MIN_PAGE_MS = 600;
const PAGE_SIZE = 1000;
const MAX_PAGES = 10;
/** What a cursor may look like before it is sent back (the observed ones are base64url). */
const CURSOR = /^[A-Za-z0-9_-]{1,4096}$/;
/**
 * A title OpenCode writes when it has none: `New session - <ISO time>` or `Child session - <ISO time>`
 * (`packages/util/src/session-title-fallback.ts` upstream). It carries no information, so it is not stored.
 */
const PLACEHOLDER_TITLE = /^(New|Child) session - \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Page envelope. Items stay `unknown` so that one odd session cannot fail the page. A cursor of the wrong type fails the page. Other keys are ignored. */
const pageSchema = z.object({
  data: z.array(z.unknown()),
  cursor: z.object({ next: z.string().nullish() }).optional(),
});

/**
 * The only session fields read. `.catch` turns a wrong type into "absent". Everything else (`metadata`,
 * `permissions`, `revert`, `model`, `agent`, `tokens`, `cost`, `fork`, `outcome`, `subpath`) is dropped by parsing.
 */
const sessionSchema = z.object({
  id: z.string().optional().catch(undefined),
  parentID: z.unknown().optional(),
  title: z.string().optional().catch(undefined),
  time: z.object({
    created: z.number().optional().catch(undefined),
    updated: z.number().optional().catch(undefined),
    archived: z.unknown().optional(),
  }).optional().catch(undefined),
  location: z.object({ directory: z.string().optional().catch(undefined) }).optional().catch(undefined),
});
type Session = z.infer<typeof sessionSchema>;

export interface OpencodeListerDeps extends Omit<OpencodeOptions, "command"> {
  /** Where `opencode` is looked up on PATH (tests). */
  cli?: CliLookup;
  /** The clock for the shared deadline, in milliseconds (tests). */
  now?: () => number;
  /** Overrides the shared deadline of one listing (tests). */
  deadlineMs?: number;
  /** Overrides the budget of one exists check, detection included (tests). */
  existsBudgetMs?: number;
}

interface Listing {
  items: unknown[];
  /** False when reading stopped early: at the page cap, on a repeated cursor, or when the deadline was close. */
  complete: boolean;
}

/** The arguments of one page. `--standalone` is on every call. The limit is sent again with every cursor, because the cursor does not carry it. */
export function pageArgs(cursor: string | undefined): string[] {
  const filters = cursor === undefined ? ["--param", "parentID=null", "--param", "order=asc"] : ["--param", `cursor=${cursor}`];
  return ["api", "session.list", ...filters, "--param", `limit=${PAGE_SIZE}`, "--standalone"];
}

interface Page {
  items: unknown[];
  next: string | undefined;
}

function parsePage(stdout: string): Page {
  let body: unknown;
  try {
    body = JSON.parse(stdout);
  } catch {
    throw new OpencodeError("E_PROTOCOL"); // Never echoed.
  }
  const parsed = pageSchema.safeParse(body);
  if (!parsed.success) throw new OpencodeError("E_PROTOCOL");
  const next = parsed.data.cursor?.next ?? undefined;
  if (next !== undefined && !CURSOR.test(next)) throw new OpencodeError("E_PROTOCOL");
  // A page longer than asked for would leave the cursor past items that were cut, and an entry could be lost and marked missing.
  if (parsed.data.data.length > PAGE_SIZE) throw new OpencodeError("E_PROTOCOL");
  return { items: parsed.data.data, next };
}

async function fetchPage(options: OpencodeOptions, cursor: string | undefined, deadlineMs: number): Promise<Page> {
  const result = await runOpencode({ ...options, deadlineMs }, pageArgs(cursor));
  if (result.code !== 0) throw new OpencodeError("E_EXIT"); // stdout is not parsed: an error body can quote input.
  return parsePage(result.stdout);
}

/** What a page walk keeps: the sessions in order without repeated IDs. */
class Collector {
  readonly items: unknown[] = [];
  private readonly seen = new Set<string>();
  add(items: unknown[]): void {
    for (const item of items) {
      const id = sessionSchema.safeParse(item).data?.id;
      if (id !== undefined && this.seen.has(id)) continue;
      if (id !== undefined) this.seen.add(id);
      this.items.push(item);
    }
  }
}

/**
 * Pages through `session.list` oldest update first (an ascending walk sees a session that was updated
 * during the walk again, a descending one would miss it), and returns every session once. Pages, items
 * per page, repeated cursors, and time are all limited, and hitting a limit returns what was read,
 * marked incomplete. A page that times out after the first one does the same. The first page timing out
 * is a failure, and so is a first page with no time left (nothing is started).
 */
async function listSessions(options: OpencodeOptions, started: number, deadlineMs: number, now: () => number): Promise<Listing> {
  const collector = new Collector();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const left = deadlineMs - (now() - started);
    if (page === 0 && left <= 0) throw new OpencodeError("E_TIMEOUT"); // The version check used the whole deadline: start nothing.
    if (page > 0 && left < MIN_PAGE_MS) return { items: collector.items, complete: false };
    let read: Page;
    try {
      read = await fetchPage(options, cursor, left);
    } catch (error) {
      if (page > 0 && error instanceof OpencodeError && error.code === "E_TIMEOUT") return { items: collector.items, complete: false };
      throw error;
    }
    collector.add(read.items);
    if (read.items.length < PAGE_SIZE || read.next === undefined) return { items: collector.items, complete: true };
    if (cursors.has(read.next)) return { items: collector.items, complete: false };
    cursors.add(read.next);
    cursor = read.next;
  }
  return { items: collector.items, complete: false };
}

function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function validId(session: Session): string | undefined {
  return isOpencodeId(session.id) ? session.id : undefined;
}

/** The cleaned title, or undefined for none or for OpenCode's placeholder. There is no first prompt to compare with. */
function titleOf(session: Session): string | undefined {
  if (session.title === undefined || PLACEHOLDER_TITLE.test(session.title)) return undefined;
  return cleanTitle(session.title, undefined);
}

/** Returns undefined when the session is not imported (a child, or one that cannot be stored safely). Archived ones are handled by the caller. */
export function mapOpencodeSession(session: Session): DiscoveredSession | undefined {
  const id = validId(session);
  const project = projectPathSchema.safeParse(session.location?.directory);
  const updated = isoFromMilliseconds(session.time?.updated);
  if (hasValue(session.parentID) || id === undefined || !project.success || updated === undefined) return undefined;
  return {
    provider: "opencode",
    nativeSessionId: id,
    projectPath: project.data,
    nativeTitle: titleOf(session),
    nativeCreatedAt: isoFromMilliseconds(session.time?.created), // Optional: a missing or invalid creation time is left out.
    nativeUpdatedAt: updated,
  };
}

function parseSession(item: unknown): Session {
  const parsed = sessionSchema.safeParse(item);
  return parsed.success ? parsed.data : {};
}

function toResult(listing: Listing): ListResult {
  const sessions: DiscoveredSession[] = [];
  const skippedIds: string[] = [];
  let skipped = 0;
  for (const item of listing.items) {
    const session = parseSession(item);
    const id = validId(session);
    // An archived session is not imported, but OpenCode did report it, so an existing entry stays as it is. It is not counted as skipped.
    if (hasValue(session.time?.archived)) { if (id !== undefined) skippedIds.push(id); continue; }
    const mapped = mapOpencodeSession(session);
    if (mapped) { sessions.push(mapped); continue; }
    skipped += 1;
    if (id !== undefined) skippedIds.push(id);
  }
  return { sessions, skipped, skippedIds, ...(listing.complete ? {} : { complete: false }) };
}

/**
 * Lists OpenCode sessions with `opencode api session.list --standalone`. The version is checked first,
 * because version 1 reads `api` as a project folder, and the listing arguments are never sent to a
 * program that failed the check. `--standalone` keeps OpenCode from starting its background service; by
 * OpenCode's documentation (not verified here) it uses a private, password-protected server on a loopback
 * port that lives only for the one command. Jarbas talks no HTTP and reads no conversation
 * files. The program is the exact absolute path that detection found, looked up again at the start of
 * every listing. Only metadata fields are read, and stdout, stderr, and error bodies are never stored or printed.
 */
export function createOpencodeLister(deps: OpencodeListerDeps = {}): SessionLister {
  const { cli, now = Date.now, deadlineMs = DEADLINE_MS, existsBudgetMs, ...options } = deps;
  const found = async (): Promise<OpencodeOptions> => {
    const detection = await detectCli(CLI_NAMES.opencode, cli);
    if (detection.cli !== "found" || detection.path === undefined) throw new ProviderUnavailableError();
    return { ...options, command: detection.path };
  };
  return {
    provider: "opencode",
    needsCli: true,
    detect: () => detectCli(CLI_NAMES.opencode, cli),
    async list() {
      const started = now();
      const run = await found();
      await requireVersionTwo(run, deadlineMs - (now() - started));
      return toResult(await listSessions(run, started, deadlineMs, now));
    },
    async exists(nativeSessionId) {
      const outcome = await checkOpencodeSessionWithin(found, nativeSessionId, { now, graceMs: options.graceMs, totalMs: existsBudgetMs });
      // A definite "not version 2" makes the open refuse. Unknown is never "gone": the caller treats any other throw as unknown.
      if (outcome === "unsupported") throw new ProviderUnsupportedError(UPGRADE_NOTICE);
      if (outcome === "unknown") throw new OpencodeError("E_PROTOCOL");
      return outcome === "exists";
    },
  };
}
