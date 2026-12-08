import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readUpdateCache, updateFileFor, writeUpdateCache } from "./cache.js";

const NOW = "2026-12-08T10:00:00.000Z";

describe("the update file", () => {
  let temporary: string;
  let file: string;

  beforeEach(async () => {
    temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-update-cache-test-")));
    file = path.join(temporary, "data", "update.json");
  });
  afterEach(async () => { await fs.rm(temporary, { recursive: true, force: true }); });

  it("lies next to the config file", () => {
    expect(updateFileFor("/somewhere/custom/config.json")).toBe("/somewhere/custom/update.json");
  });

  it("is absent before the first write, and creates nothing when read", async () => {
    expect(await readUpdateCache(file)).toBeUndefined();
    await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("writes the version and the time only, privately and atomically, and reads them back", async () => {
    await writeUpdateCache(file, { checkedAt: NOW, version: "0.0.2" });
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({ checkedAt: NOW, version: "0.0.2" });
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    expect(await fs.readdir(path.dirname(file))).toEqual(["update.json"]);
    expect(await readUpdateCache(file)).toEqual({ checkedAt: NOW, version: "0.0.2" });
    await writeUpdateCache(file, { checkedAt: NOW });
    expect(await readUpdateCache(file)).toEqual({ checkedAt: NOW }); // A try that failed: the time, no version.
  });

  it("refuses to write anything but a release version and a time, and never throws", async () => {
    await writeUpdateCache(file, { checkedAt: NOW, version: "0.0.2-beta" });
    await writeUpdateCache(file, { checkedAt: "yesterday" });
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("swallows a write that cannot be made", async () => {
    await fs.writeFile(path.join(temporary, "blocker"), "");
    await expect(writeUpdateCache(path.join(temporary, "blocker", "update.json"), { checkedAt: NOW })).resolves.toBeUndefined();
  });

  it.each([
    ["not JSON", "not json"],
    ["an unknown key", JSON.stringify({ checkedAt: NOW, version: "0.0.2", extra: 1 })],
    ["a prerelease", JSON.stringify({ checkedAt: NOW, version: "0.0.2-beta" })],
    ["a bad time", JSON.stringify({ checkedAt: "soon", version: "0.0.2" })],
    ["no time", JSON.stringify({ version: "0.0.2" })],
    ["an array", "[]"],
  ])("reads a corrupt file (%s) as absent", async (_name, content) => {
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file, content);
    expect(await readUpdateCache(file)).toBeUndefined();
  });

  it("reads a link or a folder in its place as absent, without following the link", async () => {
    await fs.mkdir(path.dirname(file));
    const target = path.join(temporary, "target.json");
    await fs.writeFile(target, JSON.stringify({ checkedAt: NOW, version: "0.0.2" }));
    await fs.symlink(target, file);
    expect(await readUpdateCache(file)).toBeUndefined();
    await fs.rm(file);
    await fs.mkdir(file);
    expect(await readUpdateCache(file)).toBeUndefined();
  });
});
