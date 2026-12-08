import { describe, expect, it } from "vitest";
import { UPDATE_COMMANDS, updateCommand } from "./install-method.js";

describe("updateCommand", () => {
  it.each([
    ["an npm global install", "/usr/local/lib/node_modules/jarbas/dist/src/update/running-file.js", UPDATE_COMMANDS.npm],
    ["an nvm install", "/home/me/.nvm/versions/node/v22.13.0/lib/node_modules/jarbas/dist/src/update/running-file.js", UPDATE_COMMANDS.npm],
    ["a Homebrew node install", "/opt/homebrew/lib/node_modules/jarbas/dist/src/update/running-file.js", UPDATE_COMMANDS.npm],
    ["a pnpm global store (real path)", "/home/me/.local/share/pnpm/global/5/.pnpm/jarbas@0.0.1/node_modules/jarbas/dist/src/update/running-file.js", UPDATE_COMMANDS.pnpm],
    ["a pnpm global folder on macOS", "/Users/me/Library/pnpm/global/5/node_modules/jarbas/dist/src/update/running-file.js", UPDATE_COMMANDS.pnpm],
    ["a Windows npm install", "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\jarbas\\dist\\src\\update\\running-file.js", UPDATE_COMMANDS.npm],
    ["a source clone, built", "/home/me/code/jarbas/dist/src/update/running-file.js", undefined],
    ["a source clone, run with tsx", "/home/me/code/jarbas/src/update/running-file.ts", undefined],
    ["a folder whose name only contains node_modules", "/home/me/my_node_modules/jarbas/dist/src/update/running-file.js", undefined],
    ["a folder whose name only contains .pnpm", "/home/me/x.pnpm/jarbas/dist/src/update/running-file.js", undefined],
    ["an empty path", "", undefined],
  ])("%s", (_name, file, expected) => {
    expect(updateCommand(file)).toBe(expected);
  });

  it("only ever returns one of the fixed commands, never text from the path", () => {
    expect(Object.values(UPDATE_COMMANDS)).toEqual(["pnpm add -g jarbas@latest", "npm install -g jarbas@latest"]);
    expect(updateCommand("/secret-user/node_modules/jarbas/x.js")).not.toContain("secret");
  });
});
