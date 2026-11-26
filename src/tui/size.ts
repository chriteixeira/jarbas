/** Larger units, each with the decimals it is shown with. Sizes are 1024 based. */
const UNITS: readonly (readonly [string, number])[] = [["KB", 1], ["MB", 1], ["GB", 2]];

/**
 * A size in bytes for the screen: `812 B`, `14.2 KB`, `1.4 MB`, `2.31 GB` (1024 based). The unit is
 * chosen after rounding, so a size just under a unit boundary shows as `1.0 MB`, never `1024.0 KB`.
 * GB is the largest unit. A value that is not a finite non-negative number gives "-".
 */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "-";
  if (bytes < 1024) return `${Math.floor(bytes)} B`;
  let shown = "";
  for (const [index, [unit, digits]] of UNITS.entries()) {
    shown = `${(bytes / 1024 ** (index + 1)).toFixed(digits)} ${unit}`;
    if (Number.parseFloat(shown) < 1024) break;
  }
  return shown;
}
