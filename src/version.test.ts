import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { JARBAS_VERSION } from "./version.js";

describe("JARBAS_VERSION", () => {
  it("equals the version in package.json", async () => {
    const pkg = JSON.parse(await fs.readFile(path.resolve(import.meta.dirname, "../package.json"), "utf8")) as { version: string };
    expect(JARBAS_VERSION).toBe(pkg.version);
  });
});
