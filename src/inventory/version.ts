/** The version is looked for in this many characters of stdout, no more. */
export const VERSION_SCAN_CHARS = 200;

const VERSION = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?/;

/**
 * The version a program printed for `--version`: the first match of `X.Y.Z` (with an optional
 * pre-release suffix) in the first 200 characters of stdout, and only when the exit code is 0.
 * Anything else is undefined, which the screen shows as `unknown`. The match is the only part of the
 * output that is ever kept, and it can hold nothing but digits, dots, letters, and dashes.
 */
export function parseVersion(code: number | null, stdout: string): string | undefined {
  if (code !== 0) return undefined;
  return VERSION.exec(stdout.slice(0, VERSION_SCAN_CHARS))?.[0];
}
