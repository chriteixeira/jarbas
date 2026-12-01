import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigStore, consentOf, defaultConfig, inventoryConsentOf, setConsent, setInventoryConsent } from "./config.js";

const NOW = "2026-11-18T12:00:00.000Z";

describe("ConfigStore", () => {
  let temporary: string;
  let file: string;
  let store: ConfigStore;

  beforeEach(async () => {
    temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mirante-config-test-")));
    file = path.join(temporary, "private", "config.json");
    store = new ConfigStore(file, { now: () => new Date(NOW) });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(temporary, { recursive: true, force: true });
  });

  it("reads a missing file as defaults without creating anything", async () => {
    expect(await store.read()).toEqual({ version: 2, discovery: { syncMode: "auto", include: [], exclude: [], providers: {} } });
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
    const config = await store.update((discovery, now) => setConsent(discovery, "claude-code", "granted", now));
    expect(config.discovery).toMatchObject({ providers: { "claude-code": { consent: "granted", consentAt: NOW } }, syncMode: "auto" });
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual(config);
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    expect((await fs.stat(path.dirname(file))).mode & 0o777).toBe(0o700);
    expect(await fs.readdir(path.dirname(file))).toEqual(["config.json"]);
  });

  it("keeps every older version 2 file readable: the inventory answer is optional, and absent from the defaults", async () => {
    expect(inventoryConsentOf(defaultConfig())).toBeUndefined();
    expect(defaultConfig()).not.toHaveProperty("inventory");
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ version: 2, discovery: { syncMode: "auto", include: [], exclude: [], providers: {} } }));
    expect(inventoryConsentOf(await store.read())).toBeUndefined();
  });

  it("stores the inventory answer next to the discovery settings, with its time, and not again when it is the same", async () => {
    const config = await store.updateConfig((current, now) => setInventoryConsent(current, "granted", now));
    expect(config.inventory).toEqual({ consent: "granted", consentAt: NOW });
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toMatchObject({ version: 2, inventory: { consent: "granted", consentAt: NOW }, discovery: { providers: {} } });
    const before = await fs.readFile(file, "utf8");
    await store.updateConfig((current, now) => setInventoryConsent(current, "granted", now));
    expect(await fs.readFile(file, "utf8")).toBe(before);
    expect(inventoryConsentOf(await store.updateConfig((current, now) => setInventoryConsent(current, "declined", now)))).toBe("declined");
  });

  it("refuses an inventory answer with an unknown key or value, and leaves the file unchanged", async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    for (const inventory of [{ consent: "maybe" }, { consent: "granted", extra: 1 }]) {
      await fs.writeFile(file, JSON.stringify({ ...defaultConfig(), inventory }));
      await expect(store.read()).rejects.toThrow("invalid or unsupported config");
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

  it.each([
    "not json",
    JSON.stringify({ version: 2, discovery: { syncMode: "auto", include: [], exclude: [] } }),
    JSON.stringify({ version: 3, discovery: { syncMode: "auto", include: [], exclude: [], providers: {} } }),
    JSON.stringify({ version: 2, discovery: { syncMode: "auto", include: [], exclude: [], providers: { claude: { consent: "granted" } } } }),
    JSON.stringify({ version: 2, discovery: { syncMode: "auto", include: [], exclude: [], providers: { codex: { consent: "maybe" } } } }),
    JSON.stringify({ version: 2, discovery: { syncMode: "auto", include: [], exclude: [], consent: "granted", providers: {} } }),
    JSON.stringify({ version: 1, discovery: { syncMode: "auto", include: [], exclude: [], providers: {} } }),
    JSON.stringify({ version: 1, discovery: { syncMode: "sometimes", include: [], exclude: [] } }),
    JSON.stringify({ version: 1, discovery: { syncMode: "auto", include: ["relative"], exclude: [] } }),
    JSON.stringify({ version: 1, discovery: { syncMode: "auto", include: [], exclude: ["/bad\u001b"] } }),
    JSON.stringify({ version: 1, discovery: { syncMode: "auto", include: [], exclude: [], extra: true } }),
    JSON.stringify({ version: 1, discovery: { syncMode: "auto", include: [], exclude: [] }, extra: true }),
    JSON.stringify({ version: 1, discovery: { include: [], exclude: [] } }),
  ])("rejects an invalid or unsupported file and leaves its bytes unchanged", async (content) => {
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file, content);
    await expect(store.read()).rejects.toThrow("invalid or unsupported config");
    await expect(store.update((discovery) => { discovery.syncMode = "manual"; return true; })).rejects.toThrow("file left unchanged");
    expect(await fs.readFile(file, "utf8")).toBe(content);
    expect(await fs.readdir(path.dirname(file))).toEqual(["config.json"]);
  });

  describe("version 1 files", () => {
    const write = async (discovery: Record<string, unknown>): Promise<void> => {
      await fs.mkdir(path.dirname(file));
      await fs.writeFile(file, JSON.stringify({ version: 1, discovery }));
    };

    it("reads a version 1 consent as the claude-code answer and leaves the file alone", async () => {
      await write({ consent: "granted", consentAt: NOW, syncMode: "manual", include: ["/a"], exclude: ["/b"] });
      const before = await fs.readFile(file, "utf8");
      const config = await store.read();
      expect(config).toEqual({
        version: 2, discovery: { syncMode: "manual", include: ["/a"], exclude: ["/b"], providers: { "claude-code": { consent: "granted", consentAt: NOW } } },
      });
      expect(consentOf(config.discovery, "codex")).toBeUndefined();
      await store.update(() => false);
      expect(await fs.readFile(file, "utf8")).toBe(before);
    });

    it("reads a version 1 declined answer, and a version 1 file with no answer, as having no codex answer", async () => {
      await write({ consent: "declined", consentAt: NOW, syncMode: "auto", include: [], exclude: [] });
      expect((await store.read()).discovery.providers).toEqual({ "claude-code": { consent: "declined", consentAt: NOW } });
      await fs.writeFile(file, JSON.stringify({ version: 1, discovery: { syncMode: "auto", include: [], exclude: [] } }));
      expect((await store.read()).discovery.providers).toEqual({});
    });

    it("writes version 2 on the next change and keeps the migrated answer", async () => {
      await write({ consent: "granted", consentAt: NOW, syncMode: "auto", include: [], exclude: [] });
      await store.update((discovery, now) => setConsent(discovery, "codex", "declined", now));
      expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({
        version: 2,
        discovery: { syncMode: "auto", include: [], exclude: [], providers: { "claude-code": { consent: "granted", consentAt: NOW }, codex: { consent: "declined", consentAt: NOW } } },
      });
    });
  });

  it("stores and reads back an OpenCode answer next to the others, and still rejects an unknown provider key", async () => {
    const store = new ConfigStore(file, { now: () => new Date(NOW) });
    await store.update((discovery, now) => setConsent(discovery, "opencode", "granted", now));
    const { discovery } = await store.read();
    expect(consentOf(discovery, "opencode")).toBe("granted");
    expect(discovery.providers).toEqual({ opencode: { consent: "granted", consentAt: NOW } });
    await fs.writeFile(file, JSON.stringify({ version: 2, discovery: { syncMode: "auto", include: [], exclude: [], providers: { opencode2: { consent: "granted" } } } }));
    await expect(new ConfigStore(file).read()).rejects.toThrow();
  });

  it("setConsent changes nothing, and reports so, when the answer is already stored", () => {
    const { discovery } = defaultConfig();
    expect(setConsent(discovery, "codex", "granted", NOW)).toBe(true);
    expect(setConsent(discovery, "codex", "granted", "2027-01-01T00:00:00.000Z")).toBe(false);
    expect(discovery.providers.codex).toEqual({ consent: "granted", consentAt: NOW });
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
