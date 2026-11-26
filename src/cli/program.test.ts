import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Command, CommanderError } from "commander";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProgram, entryArgs } from "./program.js";

const ID = "00000000-0000-4000-8000-000000000001";

describe("createProgram", () => {
  let temporary: string;
  let errors: string;

  beforeEach(async () => {
    temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mirante-program-test-")));
    errors = "";
  });

  afterEach(async () => {
    await fs.rm(temporary, { recursive: true, force: true });
  });

  function makeProgram(): Command {
    const root = new Command().exitOverride().configureOutput({
      writeOut: () => undefined,
      writeErr: (text) => { errors += text; },
    });
    return createProgram({ cwd: temporary, home: path.join(temporary, "fake-home"), write: () => undefined, writeError: () => undefined, listers: [] }, root);
  }

  function parse(...args: string[]): Promise<Command> {
    return makeProgram().parseAsync(["--catalog", "catalog.json", ...args], { from: "user" });
  }

  it("rejects an unknown command as an unknown command, not as too many arguments", async () => {
    const failure = await parse("bogus").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(CommanderError);
    expect((failure as CommanderError).message).toContain("unknown command 'bogus'");
    expect((failure as CommanderError).exitCode).toBe(1);
  });

  it("suggests the closest command for a typo", async () => {
    await expect(parse("lst")).rejects.toThrow("unknown command 'lst'");
    expect(errors).toContain("list");
  });

  it("rejects an unquoted extra word after rename", async () => {
    await expect(parse("rename", ID, "New", "title")).rejects.toThrow("too many arguments");
  });

  it("rejects a second positional after archive", async () => {
    await expect(parse("archive", ID, ID)).rejects.toThrow("too many arguments");
  });
});

describe("entryArgs", () => {
  it("opens the TUI for bare mirante on a terminal", () => {
    expect(entryArgs([], true)).toEqual(["tui"]);
  });

  it("prints help for bare mirante without a terminal", () => {
    expect(entryArgs([], false)).toBeUndefined();
  });

  it("keeps --catalog and --config when only they are given", () => {
    expect(entryArgs(["--catalog", "c.json", "--config", "k.json"], true)).toEqual(["--catalog", "c.json", "--config", "k.json", "tui"]);
    expect(entryArgs(["--catalog=c.json"], true)).toEqual(["--catalog=c.json", "tui"]);
    expect(entryArgs(["--config", "k.json"], false)).toBeUndefined();
  });

  it("leaves arguments with a command unchanged, on a terminal or not", () => {
    for (const terminal of [true, false]) {
      expect(entryArgs(["tui"], terminal)).toEqual(["tui"]);
      expect(entryArgs(["--catalog", "c.json", "list"], terminal)).toEqual(["--catalog", "c.json", "list"]);
      expect(entryArgs(["bogus"], terminal)).toEqual(["bogus"]);
    }
  });

  it("leaves other flags to Commander", () => {
    expect(entryArgs(["--help"], true)).toEqual(["--help"]);
    expect(entryArgs(["--version"], true)).toEqual(["--version"]);
    expect(entryArgs(["--catalog", "c.json", "--bogus"], true)).toEqual(["--catalog", "c.json", "--bogus"]);
  });

  it("leaves a value option without its value to Commander, so `tui` never becomes the value", () => {
    expect(entryArgs(["--catalog"], true)).toEqual(["--catalog"]);
    expect(entryArgs(["--config", "k.json", "--catalog"], true)).toEqual(["--config", "k.json", "--catalog"]);
  });

  it("treats a value that looks like a command as the option's value", () => {
    expect(entryArgs(["--catalog", "list"], true)).toEqual(["--catalog", "list", "tui"]);
  });
});
