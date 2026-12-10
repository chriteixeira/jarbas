import { getSessionInfo, listSessions } from "@anthropic-ai/claude-agent-sdk";
import type { SDKSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { nativeIdSchema, projectPathSchema } from "../../catalog/catalog.js";
import { CLI_NAMES, detectCli } from "../cli-detect.js";
import type { CliLookup } from "../cli-detect.js";
import { cleanText, cleanTitle, isoFromMilliseconds } from "../title.js";
import type { DiscoveredSession, ListResult, SessionLister } from "../types.js";

/** The part of the SDK's listing function that Jarbas uses. */
type ListSessionsFn = (options?: { includeProgrammatic?: boolean }) => Promise<SDKSessionInfo[]>;

/** The part of the SDK's single-session lookup that Jarbas uses. Only whether it found something matters. */
type GetSessionInfoFn = (sessionId: string, options?: { dir?: string }) => Promise<SDKSessionInfo | undefined>;

/**
 * The SDK's `customTitle` is the user's /rename title, or else Claude's own generated title.
 * Its `summary` is not used: when neither exists the SDK fills `summary` with the last user
 * prompt, then an old summary entry, then the first prompt (checked in SDK 0.3.328). Jarbas
 * cannot tell those apart and must never store conversation content, so it stores no title then.
 * A title that echoes the first prompt is dropped as well.
 */
export function nativeTitle(info: SDKSessionInfo): string | undefined {
  return cleanTitle(info.customTitle, info.firstPrompt);
}

/**
 * The SDK's `fileSize` (bytes, from a stat of the session file) when it is a whole, non-negative,
 * safe number. Anything else is ignored, so an odd size never makes the session unstorable.
 */
export function sessionSize(fileSize: unknown): number | undefined {
  return typeof fileSize === "number" && Number.isSafeInteger(fileSize) && fileSize >= 0 ? fileSize : undefined;
}

/** Returns undefined when the session cannot be stored safely. */
export function mapClaudeSession(info: SDKSessionInfo): DiscoveredSession | undefined {
  const id = nativeIdSchema.safeParse(info.sessionId);
  const project = projectPathSchema.safeParse(info.cwd);
  const updated = isoFromMilliseconds(info.lastModified);
  if (!id.success || !project.success || updated === undefined) return undefined;
  return {
    provider: "claude-code",
    nativeSessionId: id.data,
    projectPath: project.data,
    nativeTitle: nativeTitle(info),
    nativeCreatedAt: isoFromMilliseconds(info.createdAt),
    nativeUpdatedAt: updated,
    gitBranch: cleanText(info.gitBranch ?? "") || undefined,
    sizeBytes: sessionSize(info.fileSize),
  };
}

/**
 * True when the SDK finds the session. It is looked up in the project directory first. When that
 * finds nothing it is looked up again in every project directory, because the stored path is the
 * real path of the folder the SDK reported and Claude Code may have filed the session under another
 * spelling of it (a link, a moved folder). Only a miss in both counts as gone. A throw propagates:
 * the caller treats it as unknown. Nothing from the returned info is kept.
 */
export async function sessionExists(lookup: GetSessionInfoFn, sessionId: string, projectPath: string): Promise<boolean> {
  if ((await lookup(sessionId, { dir: projectPath })) !== undefined) return true;
  return (await lookup(sessionId)) !== undefined;
}

/**
 * Lists Claude Code sessions through the official SDK function. Programmatic (SDK and
 * headless) sessions are excluded by the SDK, and no directory is passed so every project is listed.
 * A session the SDK reports as natively archived is not imported, like an archived Codex thread, but
 * it was reported, so an existing entry is not marked missing (it goes to `skippedIds`, not `skipped`).
 * The SDK's `listSessions` has no option to leave archived sessions out or to ask for them, so the field is read.
 */
export function createClaudeLister(list: ListSessionsFn = listSessions, cli: CliLookup = {}, lookup: GetSessionInfoFn = getSessionInfo): SessionLister {
  return {
    provider: "claude-code",
    // The SDK reads the session files itself, so listing does not need the `claude` program.
    detect: () => detectCli(CLI_NAMES["claude-code"], cli),
    exists: (sessionId, projectPath) => sessionExists(lookup, sessionId, projectPath),
    async list(): Promise<ListResult> {
      const sessions: DiscoveredSession[] = [];
      const skippedIds: string[] = [];
      let skipped = 0;
      for (const info of await list({ includeProgrammatic: false })) {
        if (info.archived === true) {
          if (nativeIdSchema.safeParse(info.sessionId).success) skippedIds.push(info.sessionId);
          continue;
        }
        const mapped = mapClaudeSession(info);
        if (mapped) { sessions.push(mapped); continue; }
        skipped += 1;
        if (nativeIdSchema.safeParse(info.sessionId).success) skippedIds.push(info.sessionId);
      }
      return { sessions, skipped, skippedIds };
    },
  };
}
