/** The `code` of a system error (`ENOENT`, `EEXIST`, ...), or undefined when the value has none. */
export function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : undefined;
}

/** True for a system error that says the file or program does not exist (`ENOENT`). */
export function isMissing(error: unknown): boolean {
  return errorCode(error) === "ENOENT";
}
