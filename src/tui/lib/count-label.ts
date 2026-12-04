/** The count at the right of a panel's top border: `1 server`, `4 servers`. `noun` is the singular; the plural adds an `s`. */
export function countLabel(count: number, noun: string): string {
  const whole = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return `${String(whole)} ${noun}${whole === 1 ? "" : "s"}`;
}
