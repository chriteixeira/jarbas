import { listSessions } from "@anthropic-ai/claude-agent-sdk";
import type { SDKSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { nativeIdSchema, projectPathSchema } from "../../catalog/catalog.js";
import { detectCli } from "../cli-detect.js";
import type { CliLookup } from "../cli-detect.js";
import { cleanText, cleanTitle, isoFromMilliseconds } from "../text.js";
import type { DiscoveredSession, ListResult, SessionLister } from "../types.js";

/** The part of the SDK's listing function that Mirante uses. */
export type ListSessionsFn = (options?: { includeProgrammatic?: boolean }) => Promise<SDKSessionInfo[]>;

/**
 * The SDK's `customTitle` is the user's /rename title, or else Claude's own generated title.
 * Its `summary` is not used: when neither exists the SDK fills `summary` with the last user
 * prompt, then an old summary entry, then the first prompt (checked in SDK 0.3.328). Mirante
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
 * Lists Claude Code sessions through the official SDK function. Programmatic (SDK and
 * headless) sessions are excluded by the SDK, and no directory is passed so every project is listed.
 */
export function createClaudeLister(list: ListSessionsFn = listSessions, cli: CliLookup = {}): SessionLister {
  return {
    provider: "claude-code",
    // The SDK reads the session files itself, so listing does not need the `claude` program.
    detect: () => detectCli("claude", cli),
    async list(): Promise<ListResult> {
      const sessions: DiscoveredSession[] = [];
      const skippedIds: string[] = [];
      let skipped = 0;
      for (const info of await list({ includeProgrammatic: false })) {
        const mapped = mapClaudeSession(info);
        if (mapped) { sessions.push(mapped); continue; }
        skipped += 1;
        if (nativeIdSchema.safeParse(info.sessionId).success) skippedIds.push(info.sessionId);
      }
      return { sessions, skipped, skippedIds };
    },
  };
}
