/**
 * Helpers for forward compatibility, shared by the config and the catalog: a file written by a newer version may hold keys this one
 * does not know. They are ignored on read and written back unchanged on a save.
 */

export type JsonObject = Record<string, unknown>;

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The entries of `value` whose key is not one of `known`. Built with `Object.fromEntries`, so a `__proto__` key stays a plain key. */
export function unknownKeys(value: unknown, known: readonly string[]): JsonObject {
  return isObject(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => !known.includes(key))) : {};
}
