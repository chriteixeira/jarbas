import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MIRANTE_VERSION } from "./version.js";

describe("MIRANTE_VERSION", () => {
  it("equals the version in package.json", async () => {
    const pkg = JSON.parse(await fs.readFile(path.resolve(import.meta.dirname, "../package.json"), "utf8")) as { version: string };
    expect(MIRANTE_VERSION).toBe(pkg.version);
  });
});
