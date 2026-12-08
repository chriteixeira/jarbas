import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigStore, checkUpdatesShown, defaultConfig, syncModeFor, syncsOnStart } from "./config.js";
import { savedSetup } from "./setup.js";

const NOW = "2026-11-18T12:00:00.000Z";

describe("Sync on start", () => {
  it("is the sync mode: checked is auto, unchecked is manual, both ways, and the default config is checked", () => {
    expect(syncModeFor(true)).toBe("auto");
    expect(syncModeFor(false)).toBe("manual");
    expect(syncsOnStart("auto")).toBe(true);
    expect(syncsOnStart("manual")).toBe(false);
    expect(syncsOnStart(defaultConfig().discovery.syncMode)).toBe(true);
  });
});

describe("Check for updates", () => {
  it.each([
    ["first start, nothing stored: checked, like the screen's other defaults", false, undefined, true],
    ["a setup saved by an earlier version, with no answer: unchecked", true, undefined, false],
    ["saved as checked", true, true, true],
    ["saved as unchecked", true, false, false],
    ["unchecked from the command line before the first save", false, false, false],
  ])("%s", (_name, saved, stored, expected) => {
    expect(checkUpdatesShown(saved, stored)).toBe(expected);
  });
});

describe("ConfigStore", () => {
  let temporary: string;
  let file: string;
  let store: ConfigStore;

  beforeEach(async () => {
    temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-config-test-")));
    file = path.join(temporary, "private", "config.json");
    store = new ConfigStore(file, { now: () => new Date(NOW) });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(temporary, { recursive: true, force: true });
  });

  it("reads a missing file as defaults without creating anything", async () => {
    expect(await store.read()).toEqual({ version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: false, clis: [], features: [] } });
    expect(await store.read()).toEqual(defaultConfig());
    await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("resolves a relative path against the injected cwd", () => {
    expect(new ConfigStore("rel/config.json", { cwd: "/injected" }).file).toBe("/injected/rel/config.json");
  });

  it.each(["bad\u001b[31m.json", "bad\nname.json", "bad\u202ename.json", ""])("rejects a config path that is not plain visible text: %j", (bad) => {
    expect(() => new ConfigStore(bad, { cwd: "/injected" })).toThrow();
  });

  it("writes privately, atomically, and without leftovers", async () => {
    const config = await store.updateConfig((current, now) => { current.setup = savedSetup({ clis: ["claude-code"], features: ["sync"] }, now); return true; });
    expect(config.setup).toEqual({ saved: true, clis: ["claude-code"], features: ["sync"], savedAt: NOW });
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual(config);
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    expect((await fs.stat(path.dirname(file))).mode & 0o777).toBe(0o700);
    expect(await fs.readdir(path.dirname(file))).toEqual(["config.json"]);
  });

  it("refuses a setup with an unknown key, a repeated or unknown CLI or feature, or a bad time, and leaves the file unchanged", async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const base = { saved: true, clis: ["codex"], features: ["sync"] };
    for (const setup of [{ ...base, extra: 1 }, { ...base, clis: ["codex", "codex"] }, { ...base, clis: ["codex2"] }, { ...base, features: ["plugins"] }, { ...base, features: ["sync", "sync"] }, { ...base, savedAt: "yesterday" }, { saved: "yes", clis: [], features: [] }]) {
      await fs.writeFile(file, JSON.stringify({ ...defaultConfig(), setup }));
      await expect(store.read()).rejects.toThrow("invalid or unsupported config");
    }
  });

  it("reads a config with no update answer (an earlier version) and one with it, and refuses one that is not a boolean", async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const saved = { ...defaultConfig(), setup: savedSetup({ clis: ["codex"], features: ["sync"] }, NOW) };
    await fs.writeFile(file, JSON.stringify(saved));
    expect((await store.read()).checkUpdates).toBeUndefined();
    await fs.writeFile(file, JSON.stringify({ ...saved, checkUpdates: true }));
    expect((await store.read()).checkUpdates).toBe(true);
    await fs.writeFile(file, JSON.stringify({ ...saved, checkUpdates: "yes" }));
    await expect(store.read()).rejects.toThrow("invalid or unsupported config");
  });

  it("writes nothing, not even a directory or lock, when the change reports none", async () => {
    await store.update(() => false);
    await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
    await store.update((discovery) => { discovery.syncMode = "manual"; return true; });
    const before = await fs.readFile(file, "utf8");
    await store.update(() => false);
    expect(await fs.readFile(file, "utf8")).toBe(before);
  });

  const V3 = { version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: false, clis: [], features: [] } };

  it.each([
    "not json",
    JSON.stringify({ ...V3, setup: undefined }),
    JSON.stringify({ ...V3, version: 4 }),
    JSON.stringify({ ...V3, version: 0 }),
    JSON.stringify({ ...V3, extra: true }),
    JSON.stringify({ ...V3, discovery: { ...V3.discovery, providers: {} } }),
    JSON.stringify({ ...V3, discovery: { ...V3.discovery, syncMode: "sometimes" } }),
    JSON.stringify({ ...V3, discovery: { ...V3.discovery, include: ["relative"] } }),
    JSON.stringify({ ...V3, discovery: { ...V3.discovery, exclude: ["/bad\u001b"] } }),
  ])("rejects an invalid or unsupported file and leaves its bytes unchanged", async (content) => {
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file, content);
    await expect(store.read()).rejects.toThrow("invalid or unsupported config");
    await expect(store.update((discovery) => { discovery.syncMode = "manual"; return true; })).rejects.toThrow("file left unchanged");
    expect(await fs.readFile(file, "utf8")).toBe(content);
    expect(await fs.readdir(path.dirname(file))).toEqual(["config.json"]);
  });

  describe("old formats (versions 1 and 2)", () => {
    const OLD = JSON.stringify({ version: 2, discovery: { syncMode: "manual", include: ["/a"], exclude: [], providers: { codex: { consent: "granted" } } }, inventory: { consent: "granted" } });

    it("reads as not set up, whatever the file holds, and does not touch it", async () => {
      await fs.mkdir(path.dirname(file));
      for (const content of [OLD, JSON.stringify({ version: 1, discovery: { consent: "granted" } })]) {
        await fs.writeFile(file, content);
        expect(await store.read()).toEqual(defaultConfig());
        await store.update(() => false);
        expect(await fs.readFile(file, "utf8")).toBe(content);
      }
    });

    it("is replaced by the new format at the first save, and nothing of the old answers is carried over", async () => {
      await fs.mkdir(path.dirname(file));
      await fs.writeFile(file, OLD);
      await store.updateConfig((current, now) => { current.setup = savedSetup({ clis: ["claude-code"], features: [] }, now); return true; });
      expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({ ...defaultConfig(), setup: { saved: true, clis: ["claude-code"], features: [], savedAt: NOW } });
    });
  });

  it("refuses a symlinked config file without touching its target", async () => {
    await fs.mkdir(path.dirname(file));
    const target = path.join(temporary, "target");
    await fs.writeFile(target, "secret");
    await fs.symlink(target, file);
    await expect(store.read()).rejects.toThrow("not a regular file");
    await expect(store.update(() => true)).rejects.toThrow("not a regular file");
    expect(await fs.readFile(target, "utf8")).toBe("secret");
  });

  it("refuses a symlinked data directory for writes", async () => {
    await fs.mkdir(path.join(temporary, "real"));
    await fs.symlink(path.join(temporary, "real"), path.dirname(file));
    await expect(store.update((discovery) => { discovery.syncMode = "manual"; return true; })).rejects.toThrow("not a symlink");
  });

  it("refuses to write while another writer holds the lock and never steals it", async () => {
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(`${file}.lock`, "owned by another writer", { mode: 0o600 });
    await expect(store.update((discovery) => { discovery.syncMode = "manual"; return true; })).rejects.toThrow("Config is locked");
    expect(await fs.readFile(`${file}.lock`, "utf8")).toBe("owned by another writer");
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("preserves the published config and releases the lock when the rename fails", async () => {
    await store.update((discovery) => { discovery.syncMode = "manual"; return true; });
    const before = await fs.readFile(file, "utf8");
    vi.spyOn(fs, "rename").mockRejectedValueOnce(new Error("simulated rename failure"));
    await expect(store.update((discovery) => { discovery.syncMode = "auto"; return true; })).rejects.toThrow("simulated rename failure");
    expect(await fs.readFile(file, "utf8")).toBe(before);
    expect(await fs.readdir(path.dirname(file))).toEqual(["config.json"]);
  });

  it("rejects a change that would store an invalid path and keeps the file", async () => {
    await store.update((discovery) => { discovery.syncMode = "manual"; return true; });
    const before = await fs.readFile(file, "utf8");
    await expect(store.update((discovery) => { discovery.include.push("relative"); return true; })).rejects.toThrow();
    expect(await fs.readFile(file, "utf8")).toBe(before);
  });
});
