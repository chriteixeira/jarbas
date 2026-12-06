import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerSessions } from "./sessions.js";
import { fakeId } from "../../test/native-ids.js";

const ID = "00000000-0000-4000-8000-000000000001";

describe("sessions commands", () => {
  let temporary: string;
  let project: string;
  let output: string;
  let rootAction: ReturnType<typeof vi.fn<() => void>>;
  let program: Command;

  beforeEach(async () => {
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-cli-test-"));
    project = await fs.realpath(temporary);
    output = "";
    rootAction = vi.fn();
    program = makeProgram();
  });

  function makeProgram(): Command {
    const command = new Command().exitOverride().action(rootAction);
    registerSessions(command, {
      cwd: project, home: path.join(project, "fake-home"), newId: () => ID,
      now: () => new Date("2026-11-11T12:00:00.000Z"), write: (text) => { output += text; },
      writeError: () => undefined, listers: [],
    });
    return command;
  }

  afterEach(async () => {
    await fs.rm(temporary, { recursive: true, force: true });
  });

  async function run(...args: string[]): Promise<string> {
    output = "";
    program = makeProgram();
    await program.parseAsync(["--catalog", "data/catalog.json", ...args], { from: "user" });
    return output;
  }

  async function add(): Promise<string> {
    return run("add", "--provider", "codex", "--session-id", fakeId("native-123", "codex"), "--project", ".", "--title", "Auth work", "--purpose", "Fix login");
  }

  it("lists missing metadata as valid JSON without a root action or writes", async () => {
    expect(JSON.parse(await run("list", "--json"))).toEqual([]);
    expect(rootAction).not.toHaveBeenCalled();
    await expect(fs.stat(path.join(project, "data"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("registers and shows a local reference without claiming native existence", async () => {
    expect(await add()).toContain(ID);
    const entry = JSON.parse(await run("show", ID, "--json"));
    expect(entry).toMatchObject({ id: ID, nativeSessionId: fakeId("native-123", "codex"), projectPath: project, provider: "codex", title: "Auth work" });
    expect(await run("show", ID)).toContain("catalogCreatedAt:");
    expect(rootAction).not.toHaveBeenCalled();
  });

  it("shows the stored size with the other native fields, in text and JSON", async () => {
    const native = { updatedAt: "2026-11-10T09:00:00.000Z", gitBranch: "main", sizeBytes: 1468006 };
    await fs.mkdir(path.join(project, "data"));
    await fs.writeFile(path.join(project, "data", "catalog.json"), JSON.stringify({ version: 2, entries: [{
      id: ID, provider: "claude-code", nativeSessionId: "native-123", projectPath: project, source: "discovered", native,
      missing: false, createdAt: "2026-11-10T10:00:00.000Z", updatedAt: "2026-11-10T10:00:00.000Z", archived: false,
    }] }));
    expect(await run("show", ID)).toContain(`  nativeUpdatedAt: 2026-11-10T09:00:00.000Z; gitBranch: "main"; sizeBytes: 1468006\n`);
    expect(JSON.parse(await run("show", ID, "--json")).native).toEqual(native);
    expect(JSON.parse(await run("list", "--json", "--no-sync"))[0].native.sizeBytes).toBe(1468006);
  });

  it("filters metadata by search, provider, and canonical project", async () => {
    await add();
    expect(JSON.parse(await run("list", "--search", "LOGIN", "--project", ".", "--provider", "codex", "--json"))).toHaveLength(1);
    expect(JSON.parse(await run("list", "--provider", "claude-code", "--json"))).toEqual([]);
    expect(await run("list", "--search", "missing")).toBe("No matching catalog entries.\n");
  });

  it("renames, archives, includes archived with --all, and unarchives", async () => {
    await add();
    expect(await run("rename", ID, "Fresh title")).toContain("Fresh title");
    expect(await run("archive", ID)).toContain("(archived)");
    expect(JSON.parse(await run("list", "--json"))).toEqual([]);
    expect(JSON.parse(await run("list", "--all", "--json"))).toHaveLength(1);
    expect(await run("unarchive", ID)).not.toContain("(archived)");
    expect(JSON.parse(await run("list", "--json"))).toHaveLength(1);
  });

  it("uses the injected home default without creating anything on read", async () => {
    expect(JSON.parse(await run("list", "--json"))).toEqual([]);
    await expect(fs.stat(path.join(project, "fake-home"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("stores and lists entries at <home>/.jarbas/catalog.json when --catalog is omitted", async () => {
    const defaultFile = path.join(project, "fake-home", ".jarbas", "catalog.json");
    output = "";
    program = makeProgram();
    await program.parseAsync(["add", "--provider", "codex", "--session-id", fakeId("default-session", "codex"), "--project", ".", "--title", "Default home"], { from: "user" });
    expect((await fs.stat(defaultFile)).isFile()).toBe(true);
    output = "";
    program = makeProgram();
    await program.parseAsync(["list", "--json"], { from: "user" });
    expect(JSON.parse(output)).toEqual([expect.objectContaining({ id: ID, nativeSessionId: fakeId("default-session", "codex"), title: "Default home" })]);
  });

  it("permits --catalog after a subcommand and writes to exactly that file", async () => {
    output = "";
    program = makeProgram();
    await program.parseAsync(["add", "--catalog", "another/catalog.json", "--provider", "codex", "--session-id", fakeId("after-session", "codex"), "--project", ".", "--title", "After flag"], { from: "user" });
    const stored = JSON.parse(await fs.readFile(path.join(project, "another", "catalog.json"), "utf8"));
    expect(stored.entries).toEqual([expect.objectContaining({ id: ID, nativeSessionId: fakeId("after-session", "codex"), title: "After flag" })]);
    await expect(fs.stat(path.join(project, "fake-home"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("accepts --catalog before the subcommand and resolves project and catalog from the injected cwd", async () => {
    await program.parseAsync(["--catalog", "data/catalog.json", "add", "--provider", "claude-code", "--session-id", fakeId("a-session", "claude-code"), "--project", ".", "--title", "A title"], { from: "user" });
    const entries = JSON.parse(await run("list", "--json"));
    expect(entries[0].projectPath).toBe(project);
    expect((await fs.stat(path.join(project, "data", "catalog.json"))).isFile()).toBe(true);
    expect(rootAction).not.toHaveBeenCalled();
  });

  it("rejects unsafe text and escapes controls in error messages", async () => {
    await expect(run("add", "--provider", "codex", "--session-id", "bad\u001b", "--project", ".", "--title", "Title")).rejects.toThrow();
    await expect(run("show", "bad\u001bID")).rejects.toSatisfy((error: Error) => !error.message.includes("\u001b"));
    await expect(fs.stat(path.join(project, "data", "catalog.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("fails invalid providers and missing entries without success output", async () => {
    await expect(run("list", "--provider", "unknown", "--json")).rejects.toThrow();
    expect(output).toBe("");
    await expect(run("show", ID)).rejects.toThrow("not found");
    expect(output).toBe("");
  });

  it.each([
    ["rename", [ID, "New title"]],
    ["archive", [ID]],
    ["unarchive", [ID]],
  ])("fails %s on a missing catalog without creating the data directory", async (command, args) => {
    await expect(run(command, ...args)).rejects.toThrow("not found");
    expect(output).toBe("");
    await expect(fs.stat(path.join(project, "data"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("shows help declaring that native existence is not verified", () => {
    const addCommand = program.commands.find((command) => command.name() === "add");
    expect(addCommand?.description()).toContain("does not validate");
  });

  it("rejects an explicit empty catalog instead of using the global default", async () => {
    await expect(program.parseAsync(["--catalog", "", "add", "--provider", "codex", "--session-id", fakeId("native-id", "codex"), "--project", ".", "--title", "Title"], { from: "user" })).rejects.toThrow("must not be empty");
    await expect(fs.stat(path.join(project, "fake-home"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(output).toBe("");
  });

  it.each(["--provider", "--project"])("rejects an explicit empty %s filter instead of broadening the listing", async (flag) => {
    await add();
    await expect(run("list", flag, "", "--json")).rejects.toThrow();
    expect(output).toBe("");
  });
});
