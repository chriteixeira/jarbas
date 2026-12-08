/** The one address Jarbas itself contacts: the npm registry's record of the newest `jarbas` release. */
export const REGISTRY_URL = "https://registry.npmjs.org/jarbas/latest";

/** How long the request may take before it is given up, in milliseconds. */
export const REGISTRY_TIMEOUT_MS = 3000;

/** The most of the answer that is read. The real record is a few kilobytes; a bigger answer is not the record, and reading stops. */
export const REGISTRY_MAX_BYTES = 256 * 1024;

/**
 * The text of the newest-release record, or undefined for anything else (offline, timeout, redirect, a status that is not 2xx, an
 * answer over `REGISTRY_MAX_BYTES`, an abort). It never rejects.
 */
export type FetchLatest = (signal: AbortSignal) => Promise<string | undefined>;

/** Reads at most `limit` bytes of the body as UTF-8, or undefined (and the rest is cancelled) when it is longer. */
async function cappedText(body: ReadableStream<Uint8Array>, limit: number): Promise<string | undefined> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * The only place that makes a network request, and it makes exactly one: a GET of `REGISTRY_URL`. It is a separate module so that
 * `test/setup.ts` can replace it, which makes an accidental real request in a test fail loudly. No header is added (nothing that names the
 * user or the machine), a redirect is an error, and the request ends at `timeoutMs` or when `signal` aborts. Nothing of the answer
 * is logged; the caller parses the text and keeps only the version.
 */
export async function fetchLatest(signal: AbortSignal, timeoutMs = REGISTRY_TIMEOUT_MS): Promise<string | undefined> {
  try {
    const response = await fetch(REGISTRY_URL, { redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) });
    if (!response.ok || response.body === null) {
      await response.body?.cancel().catch(() => undefined);
      return undefined;
    }
    return await cappedText(response.body, REGISTRY_MAX_BYTES);
  } catch {
    return undefined;
  }
}
