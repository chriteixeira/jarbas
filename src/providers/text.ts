import { nativeSchema } from "../catalog/catalog.js";

export const MAX_NATIVE_TITLE = 200;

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

const TRAILING_ELLIPSIS = /(?:\.{3}|…)$/;

/** Cleaned, uncapped, lower-case text without a trailing ellipsis, for comparison only. */
function comparable(value: string): string {
  return cleanText(value, Number.MAX_SAFE_INTEGER).toLowerCase().replace(TRAILING_ELLIPSIS, "").trim();
}

/**
 * True when the title equals the first prompt or either is a prefix of the other. A provider can
 * hand back a truncated prompt as a title, and prompt text must never be stored. The prompt is
 * only compared here, in memory, and is never returned, stored, or printed.
 */
export function echoesFirstPrompt(title: string, firstPrompt: string | undefined): boolean {
  const prompt = comparable(firstPrompt ?? "");
  const candidate = comparable(title);
  if (prompt === "" || candidate === "") return false;
  return prompt.startsWith(candidate) || candidate.startsWith(prompt);
}

/** The cleaned title, or undefined when it is empty or echoes the first prompt. */
export function cleanTitle(rawTitle: string | undefined, firstPrompt: string | undefined): string | undefined {
  const raw = rawTitle ?? "";
  const title = cleanText(raw);
  return title && !echoesFirstPrompt(raw, firstPrompt) ? title : undefined;
}

/** An ISO time the catalog accepts, or undefined (also for years outside 0000 to 9999). */
export function isoFromMilliseconds(milliseconds: number | undefined): string | undefined {
  if (milliseconds === undefined || !Number.isFinite(milliseconds)) return undefined;
  const date = new Date(milliseconds);
  if (Number.isNaN(date.getTime())) return undefined;
  const iso = date.toISOString();
  return nativeSchema.shape.updatedAt.safeParse(iso).success ? iso : undefined;
}
