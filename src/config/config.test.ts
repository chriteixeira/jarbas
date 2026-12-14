import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigStore, checkUpdatesShown, defaultConfig, effectiveConfig, syncModeFor, syncsOnStart } from "./config.js";
import { newOptions, savedSetup, withAnnounced } from "./setup.js";
import type { Setup } from "./setup.js";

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

describe("Check for updates as the Setup screen shows it", () => {
  const OLD: Setup = { saved: true, clis: ["claude-code"], features: ["sync"], savedAt: NOW }; // 0.0.1: no offered list.
  it.each<[string, Setup, boolean | undefined, boolean]>([
    ["first start, nothing stored: checked, like the screen's other defaults", defaultConfig().setup, undefined, true],
    ["a setup saved by 0.0.1, which never offered it: checked", OLD, undefined, true],
    ["a setup that was offered it with no answer: unchecked", savedSetup({ clis: [], features: [] }, NOW), undefined, false],
    ["saved as checked", OLD, true, true],
    ["saved as unchecked, even with no offered list", OLD, false, false],
    ["unchecked from the command line before the first save", defaultConfig().setup, false, false],
  ])("%s", (_name, setup, checkUpdates, expected) => {
    expect(checkUpdatesShown({ ...defaultConfig(), setup, checkUpdates })).toBe(expected);
  });
});

describe("effectiveConfig", () => {
  it("shows a 0.0.1 setup with the options it never offered checked, the others as stored, and no offered list", () => {
    const old = { ...defaultConfig(), setup: { saved: true, clis: ["codex" as const], features: ["sync" as const], savedAt: NOW } };
    expect(effectiveConfig(old)).toEqual({ ...old, setup: { ...old.setup, features: ["sync", "running", "limits"] }, checkUpdates: true });
    const answered = { ...defaultConfig(), setup: savedSetup({ clis: ["codex"], features: ["mcp"] }, NOW), checkUpdates: false };
    expect(effectiveConfig(answered)).toEqual({ ...answered, setup: { saved: true, clis: ["codex"], features: ["mcp"], savedAt: NOW } });
  });

  it("leaves a setup never saved as stored: nothing is inferred before the first save", () => {
    expect(effectiveConfig(defaultConfig())).toEqual(defaultConfig());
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
    expect(config.setup).toEqual({ saved: true, clis: ["claude-code"], features: ["sync"], offered: ["sync", "mcp", "skills", "running", "limits", "syncOnStart", "checkUpdates"], savedAt: NOW });
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual(config);
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    expect((await fs.stat(path.dirname(file))).mode & 0o777).toBe(0o700);
    expect(await fs.readdir(path.dirname(file))).toEqual(["config.json"]);
  });

  it("refuses a setup with a repeated CLI or feature (known or not), a name that is not a string, or a bad time, and leaves the file unchanged", async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const base = { saved: true, clis: ["codex"], features: ["sync"] };
    for (const setup of [{ ...base, clis: ["codex", "codex"] }, { ...base, features: ["sync", "sync"] }, { ...base, features: ["voice", "voice"] }, { ...base, clis: [5] }, { ...base, features: "sync" }, { ...base, savedAt: "yesterday" }, { saved: "yes", clis: [], features: [] }]) {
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

  it("reads and writes the list of announced options, refuses a repeat or a name that is not a string, and changes no option by it", async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const old = { ...defaultConfig(), setup: { saved: true, clis: ["codex" as const], features: ["sync" as const], savedAt: NOW } }; // 0.0.1.
    await fs.writeFile(file, JSON.stringify(old));
    const before = await store.read();
    expect(before.announced).toBeUndefined();
    expect(newOptions(before)).toEqual(["running", "limits", "checkUpdates"]);
    await store.updateConfig((current) => { current.announced = withAnnounced(current.announced, newOptions(current)); return true; });
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({ ...old, announced: ["running", "limits", "checkUpdates"] });
    const after = await store.read();
    expect(newOptions(after)).toEqual([]);
    const { announced, ...rest } = effectiveConfig(after);
    expect(announced).toEqual(["running", "limits", "checkUpdates"]);
    expect(rest).toEqual(effectiveConfig(before)); // Every option counts exactly as before.
    for (const bad of [["limits", "limits"], [5], "limits"]) {
      await fs.writeFile(file, JSON.stringify({ ...old, announced: bad }));
      await expect(store.read(), JSON.stringify(bad)).rejects.toThrow("invalid or unsupported config");
    }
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
    JSON.stringify({ ...V3, version: 0 }),
    JSON.stringify({ ...V3, version: 3.5 }),
    JSON.stringify({ ...V3, version: "4" }),
    JSON.stringify({ ...V3, version: 4, setup: { ...V3.setup, saved: "yes" } }),
    JSON.stringify({ ...V3, checkUpdates: "yes", extra: true }),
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

  describe("a config written by a newer version", () => {
    const SAVED = { ...V3, setup: { saved: true, clis: ["codex"], features: ["sync"], savedAt: NOW } };
    const NEWER = {
      ...SAVED,
      version: 4,
      theme: { name: "dark" },
      discovery: { ...SAVED.discovery, depth: 3 },
      setup: { ...SAVED.setup, clis: ["gemini", "codex"], features: ["voice", "sync"], offered: ["theme", "sync"], profile: "work" },
    };
    const ALL_OFFERED = ["sync", "mcp", "skills", "running", "limits", "syncOnStart", "checkUpdates"];

    it("reads its known parts and ignores an unknown feature, CLI, or key at any level, and a higher version", async () => {
      await fs.mkdir(path.dirname(file));
      const cases: [string, unknown][] = [
        ["unknown feature", { ...SAVED, setup: { ...SAVED.setup, features: ["voice", "sync"] } }],
        ["unknown CLI", { ...SAVED, setup: { ...SAVED.setup, clis: ["gemini", "codex"] } }],
        ["unknown top-level key", { ...SAVED, theme: "dark" }],
        ["unknown discovery key", { ...SAVED, discovery: { ...SAVED.discovery, depth: 3 } }],
        ["unknown setup key", { ...SAVED, setup: { ...SAVED.setup, profile: "work" } }],
      ];
      for (const [name, content] of cases) {
        await fs.writeFile(file, JSON.stringify(content));
        const read = await store.read();
        expect(read, name).toEqual({ ...SAVED, version: (content as { version: number }).version });
      }
      await fs.writeFile(file, JSON.stringify(NEWER)); // With an unknown offered option too.
      expect(await store.read()).toEqual({ ...SAVED, version: 4, setup: { ...SAVED.setup, offered: ["sync"] } });
    });

    it("keeps what it does not know, and its version, through a discovery change and a setup replacement", async () => {
      await fs.mkdir(path.dirname(file));
      await fs.writeFile(file, JSON.stringify(NEWER));
      await store.update((discovery) => { discovery.syncMode = "manual"; return true; });
      await store.updateConfig((current, now) => { current.setup = savedSetup({ clis: ["claude-code"], features: ["mcp"] }, now); return true; });
      expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({
        ...NEWER,
        discovery: { ...NEWER.discovery, syncMode: "manual" },
        setup: { saved: true, clis: ["claude-code", "gemini"], features: ["mcp", "voice"], offered: [...ALL_OFFERED, "theme"], savedAt: NOW, profile: "work" },
      });
      expect(await store.read()).toEqual({ ...SAVED, version: 4, discovery: { ...SAVED.discovery, syncMode: "manual" }, setup: { saved: true, clis: ["claude-code"], features: ["mcp"], offered: ALL_OFFERED, savedAt: NOW } });
    });

    it("reads an announced list without the options it does not know, and keeps them, after the known ones, when it records more", async () => {
      await fs.mkdir(path.dirname(file));
      await fs.writeFile(file, JSON.stringify({ ...NEWER, announced: ["voice", "running"] }));
      expect((await store.read()).announced).toEqual(["running"]);
      await store.updateConfig((current) => { current.announced = withAnnounced(current.announced, ["limits"]); return true; });
      expect(JSON.parse(await fs.readFile(file, "utf8"))).toMatchObject({ theme: { name: "dark" }, announced: ["running", "limits", "voice"] });
      await fs.writeFile(file, JSON.stringify({ ...NEWER, announced: ["voice"] })); // Only names this version does not know: still kept on a save.
      await store.update((discovery) => { discovery.syncMode = "manual"; return true; });
      expect(JSON.parse(await fs.readFile(file, "utf8"))).toMatchObject({ announced: ["voice"] });
    });

    it("adds no offered list, no update answer, and no announced list to a 0.0.1 file on a discovery change: nothing is made explicit but the setup's own save", async () => {
      await fs.mkdir(path.dirname(file));
      await fs.writeFile(file, JSON.stringify(SAVED));
      await store.update((discovery) => { discovery.syncMode = "manual"; return true; });
      expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({ ...SAVED, discovery: { ...SAVED.discovery, syncMode: "manual" } });
    });

    it("keeps a `__proto__` key as a plain key and does not change the prototype of what it writes", async () => {
      await fs.mkdir(path.dirname(file));
      await fs.writeFile(file, `{"__proto__":{"polluted":true},${JSON.stringify(SAVED).slice(1)}`);
      await store.update((discovery) => { discovery.syncMode = "manual"; return true; });
      const text = await fs.readFile(file, "utf8");
      expect(text).toContain("\"__proto__\"");
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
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
      expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({ ...defaultConfig(), setup: savedSetup({ clis: ["claude-code"], features: [] }, NOW) });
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
