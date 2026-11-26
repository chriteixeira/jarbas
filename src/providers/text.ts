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
/** Claude's fork function appends " (fork)" to a title or to the first prompt, and forks of forks repeat it. */
const FORK_SUFFIX = /(?:\s*\(fork\))+$/;
/** A slash command typed before the prompt, such as "/fix " (a word, then whitespace). */
const SLASH_COMMAND = /^\/[\w-]+\s+/;
/** Two texts that share this many consecutive characters count as echoes. */
const MIN_SHARED_RUN = 20;
/** At most this many characters of a title or prompt are compared, so a long prompt costs little. */
const MAX_COMPARED = 2000;

/** Cleaned, lower-case text without a trailing ellipsis, for comparison only. Compares at most `MAX_COMPARED` characters. */
function comparable(value: string): string {
  return cleanText(value.slice(0, MAX_COMPARED), Number.MAX_SAFE_INTEGER).toLowerCase().replace(TRAILING_ELLIPSIS, "").trim();
}

/**
 * The forms of a text to compare, from the plain one to the most stripped, without empty or repeated ones.
 * The plain form is always first, so everything that matched before the stripping still matches.
 */
function forms(value: string, patterns: RegExp[]): string[] {
  const cleaned = cleanText(value.slice(0, MAX_COMPARED), Number.MAX_SAFE_INTEGER).toLowerCase();
  const result = [comparable(cleaned)];
  let current = cleaned;
  for (const pattern of patterns) {
    current = current.replace(pattern, "");
    result.push(comparable(current));
  }
  return [...new Set(result)].filter((form) => form !== "");
}

/** True when `a` and `b` share `MIN_SHARED_RUN` or more consecutive characters. Linear in the lengths. */
function sharesLongRun(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < MIN_SHARED_RUN) return false;
  const windows = new Set<string>();
  for (let index = 0; index + MIN_SHARED_RUN <= short.length; index += 1) windows.add(short.slice(index, index + MIN_SHARED_RUN));
  for (let index = 0; index + MIN_SHARED_RUN <= long.length; index += 1) {
    if (windows.has(long.slice(index, index + MIN_SHARED_RUN))) return true;
  }
  return false;
}

function echoesForm(candidate: string, prompt: string): boolean {
  return prompt.startsWith(candidate) || candidate.startsWith(prompt) || sharesLongRun(candidate, prompt);
}

/**
 * True when the title looks like the first prompt. Both are cleaned, lower-cased, stripped of a trailing
 * ellipsis, and cut to the first 2000 characters. The title is compared as it is, without a trailing
 * " (fork)" suffix (repeated ones too), and also without a leading slash command ("/word "); the prompt
 * as it is and without a leading slash command. The title echoes the prompt when any such pair is equal,
 * has one as a prefix of the other, or shares a run of 20 or more consecutive characters (which covers a
 * prompt cut with an ellipsis in the middle). Stripping only adds ways to match, so a pair that matched
 * without it still matches.
 * Not caught: a title with no first prompt to compare with is kept, and a title built from a later
 * prompt cannot be detected. A provider title is a provider's own text, so this is a guard, not a proof.
 * The prompt is only compared here, in memory, and is never returned, stored, or printed.
 */
export function echoesFirstPrompt(title: string, firstPrompt: string | undefined): boolean {
  const prompts = forms(firstPrompt ?? "", [SLASH_COMMAND]);
  const candidates = forms(title, [FORK_SUFFIX, SLASH_COMMAND]);
  return candidates.some((candidate) => prompts.some((prompt) => echoesForm(candidate, prompt)));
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
