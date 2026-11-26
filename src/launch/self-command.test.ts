import { describe, expect, it, vi } from "vitest";
import { COMMAND_TEXT, checkedSelfWords, commandText, openNativeText, selfWords } from "./self-command.js";
import type { SelfInvocation } from "./self-command.js";

const NODE = "/opt/mirante-test/node/bin/node";
const REPO = "/opt/mirante-test/repo";
const LOADER = `file://${REPO}/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/loader.mjs`;
const TSX_ARGV = ["--require", `${REPO}/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/preflight.cjs`, "--import", LOADER];

const built: SelfInvocation = { execPath: NODE, entry: `${REPO}/dist/bin/mirante.js`, execArgv: [] };
const dev: SelfInvocation = { execPath: NODE, entry: `${REPO}/bin/mirante.ts`, execArgv: TSX_ARGV };

describe("selfWords", () => {
  it("starts the built CLI as node and its entry script", () => {
    expect(selfWords(built)).toEqual([NODE, `${REPO}/dist/bin/mirante.js`]);
  });

  it("starts an entry reached through a link (a global install) the same way, since node follows the link", () => {
    expect(selfWords({ execPath: NODE, entry: "/opt/mirante-test/bin/mirante", execArgv: [] })).toEqual([NODE, "/opt/mirante-test/bin/mirante"]);
  });

  it("starts dev mode in one process with the tsx loader through the repository's link, not the store path that holds @", () => {
    expect(selfWords(dev)).toEqual([NODE, "--import", `${REPO}/node_modules/tsx/dist/loader.mjs`, `${REPO}/bin/mirante.ts`]);
  });

  it("finds tsx from the --import loader wherever it sits in execArgv", () => {
    expect(selfWords({ ...dev, execArgv: ["--import", LOADER, "--enable-source-maps"] })).toEqual(selfWords(dev));
  });

  it.each<[string, SelfInvocation]>([
    ["a .ts entry without the tsx loader", { ...dev, execArgv: [] }],
    ["the loader not given to --import", { ...dev, execArgv: ["--require", LOADER] }],
    ["the loader of another package", { ...dev, execArgv: ["--import", "file:///x/node_modules/other/dist/loader.mjs"] }],
    ["a .ts entry that is not bin/mirante.ts", { ...dev, entry: `${REPO}/src/cli/program.ts` }],
    ["a .tsx entry", { ...dev, entry: `${REPO}/bin/mirante.tsx` }],
    ["a .mts entry", { ...dev, entry: `${REPO}/bin/mirante.mts` }],
    ["no entry", { ...built, entry: undefined }],
    ["a relative entry", { ...built, entry: "dist/bin/mirante.js" }],
    ["a relative node", { ...built, execPath: "node" }],
  ])("refuses %s", (_name, self) => {
    expect(selfWords(self)).toBeUndefined();
  });
});

describe("commandText", () => {
  it("joins safe words with single spaces", () => {
    expect(commandText(["/a/b/node", "/x/dist/bin/mirante.js", "open-native", "00ff"])).toBe("/a/b/node /x/dist/bin/mirante.js open-native 00ff");
  });

  it("accepts every character of the alphabet", () => {
    expect(commandText(["ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/._-"])).toBe("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/._-");
  });

  it("refuses an empty list and an empty word", () => {
    expect(commandText([])).toBeUndefined();
    expect(commandText(["/a", ""])).toBeUndefined();
  });

  const outside = [" ", "\t", "\n", "\r", "'", "\"", "\\", "$", "`", "(", ")", "{", "}", "[", "]", "<", ">", "|", "&", ";", "*", "?", "!", "#", "~", "%", "@", ":", "=", "+", ",", "^", "é", "\u0000", "\u001b", "\u00a0", "\u202e", "日"];
  it.each(outside)("refuses a word with %j in it", (character) => {
    expect(commandText(["/opt/node", `/opt/my${character}app/mirante.js`])).toBeUndefined();
    expect(commandText([`${character}`])).toBeUndefined();
  });

  /** A tiny deterministic generator, so the property test is repeatable. */
  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
  }

  it("either refuses or returns text that matches the safe pattern, for thousands of random word lists", () => {
    const next = random(42);
    // Mostly safe characters, so that both outcomes are common.
    const pool = `${"Aa0/._-Zz9".repeat(8)} '"\\$\`;|&()<>{}*?!#~%@:=+,é日\t\n\u0000\u001b`;
    let accepted = 0;
    let refused = 0;
    for (let run = 0; run < 5000; run += 1) {
      const words = Array.from({ length: Math.floor(next() * 5) }, () => Array.from({ length: Math.floor(next() * 6) }, () => pool[Math.floor(next() * pool.length)] ?? "").join(""));
      const text = commandText(words);
      if (text === undefined) { refused += 1; continue; }
      accepted += 1;
      expect(text).toMatch(COMMAND_TEXT);
      expect(text.split(" ")).toEqual(words);
    }
    // Both branches were exercised.
    expect(accepted).toBeGreaterThan(50);
    expect(refused).toBeGreaterThan(50);
  });
});

describe("openNativeText", () => {
  it("writes the built and the dev command texts", () => {
    expect(openNativeText(selfWords(built), "7b7d")).toBe(`${NODE} ${REPO}/dist/bin/mirante.js open-native 7b7d`);
    expect(openNativeText(selfWords(dev), "7b7d")).toBe(`${NODE} --import ${REPO}/node_modules/tsx/dist/loader.mjs ${REPO}/bin/mirante.ts open-native 7b7d`);
  });

  it("refuses when the words are unknown or an install path has a space", () => {
    expect(openNativeText(undefined, "7b7d")).toBeUndefined();
    expect(openNativeText(selfWords({ ...built, entry: "/Users/me/My Apps/mirante/dist/bin/mirante.js" }), "7b7d")).toBeUndefined();
    expect(openNativeText(selfWords({ ...built, execPath: "/Users/me/node@24/bin/node" }), "7b7d")).toBeUndefined();
  });
});

describe("checkedSelfWords", () => {
  it("returns the words when every file among them exists, checking only the paths", async () => {
    const isFile = vi.fn<(file: string) => Promise<boolean>>(async () => true);
    expect(await checkedSelfWords(dev, isFile)).toEqual(selfWords(dev));
    expect(isFile.mock.calls.map(([file]) => file)).toEqual([NODE, `${REPO}/node_modules/tsx/dist/loader.mjs`, `${REPO}/bin/mirante.ts`]);
  });

  it("returns nothing when one file is missing, the check throws, or the shape is unknown", async () => {
    expect(await checkedSelfWords(dev, async (file) => !file.endsWith("loader.mjs"))).toBeUndefined();
    expect(await checkedSelfWords(dev, async () => { throw new Error("EACCES"); })).toBeUndefined();
    const isFile = vi.fn(async () => true);
    expect(await checkedSelfWords({ ...dev, execArgv: [] }, isFile)).toBeUndefined();
    expect(isFile).not.toHaveBeenCalled();
  });
});
