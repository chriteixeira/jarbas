import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalIfExists, isInside } from "./paths.js";

describe("isInside", () => {
  it.each([
    ["/a/b", "/a/b", true],
    ["/a/b/c", "/a/b", true],
    ["/a/b/..c", "/a/b", true],
    ["/a/bc", "/a/b", false],
    ["/a", "/a/b", false],
    ["/x/y", "/a/b", false],
    ["/a/b", "/", true],
  ])("isInside(%s, %s) is %s", (candidate, root, expected) => {
    expect(isInside(candidate, root)).toBe(expected);
  });
});

describe("canonicalIfExists", () => {
  it("returns the real path of an existing directory and the input otherwise", async () => {
    const temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mirante-paths-test-")));
    try {
      await fs.mkdir(path.join(temporary, "real"));
      await fs.symlink(path.join(temporary, "real"), path.join(temporary, "alias"));
      expect(await canonicalIfExists(path.join(temporary, "alias"))).toBe(path.join(temporary, "real"));
      expect(await canonicalIfExists("/definitely/not/here")).toBe("/definitely/not/here");
    } finally {
      await fs.rm(temporary, { recursive: true, force: true });
    }
  });
});
