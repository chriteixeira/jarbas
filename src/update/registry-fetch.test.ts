import { afterEach, describe, expect, it, vi } from "vitest";

const actual = () => vi.importActual<typeof import("./registry-fetch.js")>("./registry-fetch.js");

/** A body that sends `chunks` and records whether the reader cancelled it. */
function body(chunks: Uint8Array[]): { stream: ReadableStream<Uint8Array>; cancelled: () => boolean } {
  let cancelled = false;
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[index++];
      if (chunk === undefined) controller.close();
      else controller.enqueue(chunk);
    },
    cancel() { cancelled = true; },
  });
  return { stream, cancelled: () => cancelled };
}

const RECORD = JSON.stringify({ name: "jarbas", version: "0.0.2" });

describe("fetchLatest, the one network request", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("makes exactly one GET of the registry URL, with no header, a redirect as an error, and the caller's signal combined with a timeout", async () => {
    const { fetchLatest, REGISTRY_URL } = await actual();
    const fake = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(RECORD));
    vi.stubGlobal("fetch", fake);
    const controller = new AbortController();
    expect(await fetchLatest(controller.signal)).toBe(RECORD);
    expect(REGISTRY_URL).toBe("https://registry.npmjs.org/jarbas/latest");
    expect(fake).toHaveBeenCalledOnce();
    const [url, init] = fake.mock.calls[0] ?? [];
    expect(url).toBe(REGISTRY_URL);
    expect(Object.keys(init ?? {}).sort()).toEqual(["redirect", "signal"]); // No headers, no method other than the default GET, no body.
    expect(init?.redirect).toBe("error");
    expect(init?.signal?.aborted).toBe(false);
    controller.abort();
    expect(init?.signal?.aborted).toBe(true); // The caller's abort reaches the request.
  });

  it("gives up at the timeout", async () => {
    const { fetchLatest } = await actual();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => { reject(new Error("aborted")); });
    })));
    expect(await fetchLatest(new AbortController().signal, 10)).toBeUndefined();
  });

  it.each([
    ["a status that is not 2xx", () => new Response("not found", { status: 404 })],
    ["a server error", () => new Response(RECORD, { status: 500 })],
    ["a refused redirect", () => { throw new TypeError("fetch failed: redirect"); }],
    ["no network", () => { throw new TypeError("fetch failed"); }],
  ])("gives undefined, never a rejection or the error's text, for %s", async (_name, answer) => {
    const { fetchLatest } = await actual();
    vi.stubGlobal("fetch", vi.fn(async () => answer()));
    expect(await fetchLatest(new AbortController().signal)).toBeUndefined();
  });

  it("stops reading and cancels a body over the cap, and reads one at the cap whole", async () => {
    const { fetchLatest, REGISTRY_MAX_BYTES } = await actual();
    const half = new Uint8Array(REGISTRY_MAX_BYTES / 2).fill(0x20);
    const over = body([half, half, new Uint8Array(1), new Uint8Array(1)]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(over.stream)));
    expect(await fetchLatest(new AbortController().signal)).toBeUndefined();
    expect(over.cancelled()).toBe(true);
    const exact = body([half, half]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(exact.stream)));
    expect((await fetchLatest(new AbortController().signal))?.length).toBe(REGISTRY_MAX_BYTES);
  });
});
