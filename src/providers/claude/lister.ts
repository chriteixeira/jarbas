import { listSessions } from "@anthropic-ai/claude-agent-sdk";
import type { SDKSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { nativeIdSchema, nativeSchema, projectPathSchema } from "../../catalog/catalog.js";
import type { DiscoveredSession, ListResult, SessionLister } from "../types.js";

export const MAX_NATIVE_TITLE = 200;

/** The part of the SDK's listing function that Mirante uses. */
export type ListSessionsFn = (options?: { includeProgrammatic?: boolean }) => Promise<SDKSessionInfo[]>;

// Control sequences are removed whole so no stray "[31m" is left in a title.
const ANSI_SEQUENCE = /\u001b\[[0-?]*[ -/]*[@-~]/g;
const SEPARATORS = /[\s\p{Zl}\p{Zp}]+/gu;
const INVISIBLE = /[\p{Cc}\p{Cf}]/gu;

/** Caps at `max` UTF-16 units, the unit the catalog schema counts, without splitting a surrogate pair. */
function capLength(value: string, max: number): string {
  let result = "";
  for (const character of value) {
    if (result.length + character.length > max) break;
    result += character;
  }
  return result;
}

/** Removes terminal controls and invisible formatting, collapses whitespace, and caps the length. */
export function cleanText(value: string, max = MAX_NATIVE_TITLE): string {
  const collapsed = value.replace(ANSI_SEQUENCE, "").replace(SEPARATORS, " ").replace(INVISIBLE, "").replace(SEPARATORS, " ").trim();
  return capLength(collapsed, max).trim();
}

const TRAILING_ELLIPSIS = /(?:\.{3}|\u2026)$/;

/** Cleaned, uncapped, lower-case text without a trailing ellipsis, for comparison only. */
function comparable(value: string): string {
  return cleanText(value, Number.MAX_SAFE_INTEGER).toLowerCase().replace(TRAILING_ELLIPSIS, "").trim();
}

/**
 * True when the title equals the first prompt or either is a prefix of the other. The SDK can
 * hand back a truncated prompt as a title, and prompt text must never be stored. The prompt is
 * only compared here, in memory, and is never returned, stored, or printed.
 */
function echoesFirstPrompt(title: string, firstPrompt: string | undefined): boolean {
  const prompt = comparable(firstPrompt ?? "");
  const candidate = comparable(title);
  if (prompt === "" || candidate === "") return false;
  return prompt.startsWith(candidate) || candidate.startsWith(prompt);
}

/**
 * The SDK's `customTitle` is the user's /rename title, or else Claude's own generated title.
 * Its `summary` is not used: when neither exists the SDK fills `summary` with the last user
 * prompt, then an old summary entry, then the first prompt (checked in SDK 0.3.328). Mirante
 * cannot tell those apart and must never store conversation content, so it stores no title then.
 * A title that echoes the first prompt is dropped as well.
 */
export function nativeTitle(info: SDKSessionInfo): string | undefined {
  const raw = info.customTitle ?? "";
  const title = cleanText(raw);
  return title && !echoesFirstPrompt(raw, info.firstPrompt) ? title : undefined;
}

/** An ISO time the catalog accepts, or undefined (also for years outside 0000 to 9999). */
function isoOrUndefined(milliseconds: number | undefined): string | undefined {
  if (milliseconds === undefined || !Number.isFinite(milliseconds)) return undefined;
  const date = new Date(milliseconds);
  if (Number.isNaN(date.getTime())) return undefined;
  const iso = date.toISOString();
  return nativeSchema.shape.updatedAt.safeParse(iso).success ? iso : undefined;
}

/** Returns undefined when the session cannot be stored safely. */
export function mapClaudeSession(info: SDKSessionInfo): DiscoveredSession | undefined {
  const id = nativeIdSchema.safeParse(info.sessionId);
  const project = projectPathSchema.safeParse(info.cwd);
  const updated = isoOrUndefined(info.lastModified);
  if (!id.success || !project.success || updated === undefined) return undefined;
  return {
    provider: "claude-code",
    nativeSessionId: id.data,
    projectPath: project.data,
    nativeTitle: nativeTitle(info),
    nativeCreatedAt: isoOrUndefined(info.createdAt),
    nativeUpdatedAt: updated,
    gitBranch: cleanText(info.gitBranch ?? "") || undefined,
  };
}

/**
 * Lists Claude Code sessions through the official SDK function. Programmatic (SDK and
 * headless) sessions are excluded by the SDK, and no directory is passed so every project is listed.
 */
export function createClaudeLister(list: ListSessionsFn = listSessions): SessionLister {
  return {
    provider: "claude-code",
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
