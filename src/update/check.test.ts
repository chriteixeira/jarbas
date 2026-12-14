import { describe, expect, it, vi } from "vitest";
import type { UpdateCache } from "./cache.js";
import { CHECK_INTERVAL_MS, checkForUpdate, isFresh, updateCheckAllowed } from "./check.js";
import type { UpdateCheckDeps } from "./check.js";
import { UPDATE_COMMANDS } from "./install-method.js";
import type { FetchLatest } from "./registry-fetch.js";

const NOW = new Date("2026-12-08T10:00:00.000Z");
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();

/** Fakes for every dependency: the setup allows the check, nothing is stored, and the registry answers with `version`. */
function fakes(overrides: Partial<UpdateCheckDeps> = {}, version = "0.0.2") {
  let stored: UpdateCache | undefined;
  const deps = {
    allowed: vi.fn(async () => true),
    readCache: vi.fn(async () => stored),
    writeCache: vi.fn(async (cache: UpdateCache) => { stored = cache; }),
    fetchLatest: vi.fn<FetchLatest>(async () => JSON.stringify({ version })),
    now: () => NOW,
    current: "0.0.1",
    command: vi.fn(async () => UPDATE_COMMANDS.npm),
    ...overrides,
  };
  return { deps, store: (cache: UpdateCache) => { stored = cache; }, stored: () => stored };
}

const signal = () => new AbortController().signal;

describe("updateCheckAllowed", () => {
  const saved = { setup: { saved: true } };
  it.each([
    ["saved, checked, no variables", { ...saved, checkUpdates: true }, {}, true],
    ["checked but the setup never saved", { setup: { saved: false }, checkUpdates: true }, {}, false],
    ["saved and unchecked", { ...saved, checkUpdates: false }, {}, false],
    ["a config from 0.0.1 (no answer, no offered list): checked by default", saved, {}, true],
    ["no answer, but offered it (a first `jarbas config` command)", { setup: { saved: true, offered: ["checkUpdates" as const] } }, {}, false],
    ["no answer, the setup never saved: nothing runs whatever the default", { setup: { saved: false } }, {}, false],
    ["unchecked with no offered list (a build before the list): the answer wins", { ...saved, checkUpdates: false }, {}, false],
    ["a config from 0.0.1 with CI set", saved, { CI: "true" }, false],
    ["CI set", { ...saved, checkUpdates: true }, { CI: "true" }, false],
    ["CI set to anything", { ...saved, checkUpdates: true }, { CI: "1" }, false],
    ["NO_UPDATE_NOTIFIER set", { ...saved, checkUpdates: true }, { NO_UPDATE_NOTIFIER: "1" }, false],
    ["CI set but empty", { ...saved, checkUpdates: true }, { CI: "" }, false],
    ["NO_UPDATE_NOTIFIER set but empty", { ...saved, checkUpdates: true }, { NO_UPDATE_NOTIFIER: "" }, false],
  ])("%s", (_name, config, env, expected) => {
    expect(updateCheckAllowed(config, env)).toBe(expected);
  });
});

describe("isFresh: at most one request an hour", () => {
  it.each([
    ["just now", 0, true],
    ["a minute short of an hour", CHECK_INTERVAL_MS - 60_000, true],
    ["exactly an hour", CHECK_INTERVAL_MS, false],
    ["two hours", 2 * CHECK_INTERVAL_MS, false],
    ["a day", 24 * CHECK_INTERVAL_MS, false],
    ["in the future (the clock moved back)", -60_000, false],
  ])("%s", (_name, age, expected) => {
    expect(isFresh({ checkedAt: ago(age) }, NOW)).toBe(expected);
  });
});

describe("checkForUpdate", () => {
  it("asks the registry, stores the version with the time, and gives the newer version with the command", async () => {
    const { deps, stored } = fakes();
    expect(await checkForUpdate(deps, signal())).toEqual({ version: "0.0.2", command: UPDATE_COMMANDS.npm });
    expect(stored()).toEqual({ checkedAt: NOW.toISOString(), version: "0.0.2" });
    expect(deps.fetchLatest).toHaveBeenCalledOnce();
  });

  it("asks nothing at all, and reads no file, when the check is not allowed", async () => {
    const { deps } = fakes({ allowed: vi.fn(async () => false) });
    expect(await checkForUpdate(deps, signal())).toBeUndefined();
    expect(deps.fetchLatest).not.toHaveBeenCalled();
    expect(deps.readCache).not.toHaveBeenCalled();
    expect(deps.writeCache).not.toHaveBeenCalled();
  });

  it("treats a config that cannot be read as not allowed", async () => {
    const { deps } = fakes({ allowed: vi.fn(async () => { throw new Error("Cannot read config /Users/someone/.jarbas/config.json"); }) });
    expect(await checkForUpdate(deps, signal())).toBeUndefined();
    expect(deps.fetchLatest).not.toHaveBeenCalled();
  });

  it("uses a stored version less than an hour old without a request, and asks again once it is an hour old", async () => {
    const { deps, store } = fakes({}, "0.0.3");
    store({ checkedAt: ago(CHECK_INTERVAL_MS - 1), version: "0.0.2" });
    expect(await checkForUpdate(deps, signal())).toEqual({ version: "0.0.2", command: UPDATE_COMMANDS.npm });
    expect(deps.fetchLatest).not.toHaveBeenCalled();
    store({ checkedAt: ago(CHECK_INTERVAL_MS), version: "0.0.2" });
    expect(await checkForUpdate(deps, signal())).toEqual({ version: "0.0.3", command: UPDATE_COMMANDS.npm });
    expect(deps.fetchLatest).toHaveBeenCalledOnce();
  });

  it("asks the registry once for two checks within the hour, and again an hour after the first", async () => {
    // The clock moves with `time`: a second check a minute later reads the time the first one stored.
    let time = NOW.getTime();
    const { deps } = fakes({ now: () => new Date(time) });
    expect(await checkForUpdate(deps, signal())).toEqual({ version: "0.0.2", command: UPDATE_COMMANDS.npm });
    time += 60_000;
    expect(await checkForUpdate(deps, signal())).toEqual({ version: "0.0.2", command: UPDATE_COMMANDS.npm });
    expect(deps.fetchLatest).toHaveBeenCalledOnce();
    time += CHECK_INTERVAL_MS - 60_000;
    await checkForUpdate(deps, signal());
    expect(deps.fetchLatest).toHaveBeenCalledTimes(2);
  });

  it("waits an hour after a try that failed, and then asks again", async () => {
    let time = NOW.getTime();
    const { deps } = fakes({ now: () => new Date(time), fetchLatest: vi.fn<FetchLatest>(async () => undefined) });
    expect(await checkForUpdate(deps, signal())).toBeUndefined();
    time += CHECK_INTERVAL_MS - 1;
    await checkForUpdate(deps, signal());
    expect(deps.fetchLatest).toHaveBeenCalledOnce();
    time += 1;
    await checkForUpdate(deps, signal());
    expect(deps.fetchLatest).toHaveBeenCalledTimes(2);
  });

  it("compares a stored version with the running one each time: after an upgrade it shows nothing", async () => {
    const { deps, store } = fakes({ current: "0.0.2" });
    store({ checkedAt: ago(0), version: "0.0.2" });
    expect(await checkForUpdate(deps, signal())).toBeUndefined();
  });

  it.each([
    ["offline or a timeout", async () => undefined],
    ["a bad answer", async () => "<html>"],
    ["a prerelease", async () => JSON.stringify({ version: "0.0.2-beta.1" })],
  ])("shows nothing for %s, and stamps the time so the next check waits an hour", async (_name, answer: () => Promise<string | undefined>) => {
    const { deps, stored } = fakes({ fetchLatest: vi.fn<FetchLatest>(answer) });
    expect(await checkForUpdate(deps, signal())).toBeUndefined();
    expect(stored()).toEqual({ checkedAt: NOW.toISOString() });
    expect(deps.command).not.toHaveBeenCalled();
  });

  it("shows nothing, and no error text, when the request throws after all (it never should)", async () => {
    const { deps, stored } = fakes({ fetchLatest: vi.fn<FetchLatest>(async () => { throw new Error("socket hang up at 10.0.0.1"); }) });
    expect(await checkForUpdate(deps, signal())).toBeUndefined();
    expect(stored()).toBeUndefined();
  });

  it("keeps an earlier stored version when a later try fails", async () => {
    const { deps, store, stored } = fakes({ fetchLatest: vi.fn<FetchLatest>(async () => undefined) });
    store({ checkedAt: ago(2 * CHECK_INTERVAL_MS), version: "0.0.2" });
    expect(await checkForUpdate(deps, signal())).toEqual({ version: "0.0.2", command: "npm install -g jarbas@latest" });
    expect(stored()).toEqual({ checkedAt: NOW.toISOString(), version: "0.0.2" });
  });

  it.each([["the same version", "0.0.1"], ["an older version", "0.0.0"]])("shows nothing for %s", async (_name, version) => {
    const { deps } = fakes({}, version);
    expect(await checkForUpdate(deps, signal())).toBeUndefined();
  });

  it("gives no command for a source clone", async () => {
    const { deps } = fakes({ command: vi.fn(async () => undefined) });
    expect(await checkForUpdate(deps, signal())).toEqual({ version: "0.0.2", command: undefined });
  });

  it("does nothing once aborted: no request before, and no write or result after", async () => {
    const before = new AbortController();
    before.abort();
    const early = fakes();
    expect(await checkForUpdate(early.deps, before.signal)).toBeUndefined();
    expect(early.deps.allowed).not.toHaveBeenCalled();
    const during = new AbortController();
    const late = fakes({ fetchLatest: vi.fn<FetchLatest>(async () => { during.abort(); return JSON.stringify({ version: "0.0.2" }); }) });
    expect(await checkForUpdate(late.deps, during.signal)).toBeUndefined();
    expect(late.deps.writeCache).not.toHaveBeenCalled();
  });

  it("passes its signal to the request", async () => {
    const { deps } = fakes();
    const controller = new AbortController();
    await checkForUpdate(deps, controller.signal);
    expect(deps.fetchLatest).toHaveBeenCalledWith(controller.signal);
  });
});
