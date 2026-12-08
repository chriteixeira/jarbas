import { z } from "zod";

/** A release version: three whole numbers, nothing else. A prerelease (`1.0.0-beta.1`), build metadata, or a `v` prefix is not one. */
const RELEASE = /^\d{1,15}\.\d{1,15}\.\d{1,15}$/;

/** The most of a text that is parsed: the record is a few kilobytes, so a longer text is not the record. */
export const MAX_RECORD_CHARS = 256 * 1024;

/** Only `version` is taken from the record. Every other field is ignored, never kept. */
const recordSchema = z.object({ version: z.string() });

/** True for a release version (see `RELEASE`) whose three numbers are exact (safe integers). */
export function isRelease(version: string): boolean {
  return RELEASE.test(version) && version.split(".").every((part) => Number.isSafeInteger(Number(part)));
}

/** The version in the registry's newest-release record, or undefined when the text is not such a record or the version is not a release. */
export function parseLatest(text: string): string | undefined {
  if (text.length > MAX_RECORD_CHARS) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = recordSchema.safeParse(value);
  return parsed.success && isRelease(parsed.data.version) ? parsed.data.version : undefined;
}

/** True when release `candidate` is strictly newer than release `current`, comparing major, minor, then patch as numbers. False when either is not a release. */
export function isNewer(candidate: string, current: string): boolean {
  if (!isRelease(candidate) || !isRelease(current)) return false;
  const a = candidate.split(".").map(Number);
  const b = current.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    if (left !== right) return left > right;
  }
  return false;
}
