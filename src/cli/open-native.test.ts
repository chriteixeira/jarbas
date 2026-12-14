import fs from "node:fs/promises";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness } from "../../test/cli-harness.js";
import type { ResumeCommand } from "../launch/command.js";
import { PAYLOAD_MAX_HEX, PATH_ENV_MAX_CHARS, encodePayload } from "../launch/native-payload.js";
import type { NativeRequest } from "../launch/native-payload.js";
import type { ChildOutcome } from "../launch/spawn.js";
import { OPEN_NATIVE_REFUSAL } from "./open-native.js";
import { createProgram } from "./program.js";

const harness = new CliHarness();
let bin = "";
let elsewhere = "";
let project = "";

beforeEach(async () => {
  await harness.setup();
  bin = path.join(harness.project, "bin");
  project = path.join(harness.project, "my \"app\" $HOME");
  await fs.mkdir(bin);
  await fs.mkdir(project);
  for (const name of ["claude", "codex", "opencode", "opencode2"]) await fs.writeFile(path.join(bin, name), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  await fs.writeFile(path.join(bin, "not-executable"), "", { mode: 0o644 });
  // A second, real `claude` in a folder of its own: detection finds it only where it comes first on the PATH.
  elsewhere = path.join(harness.project, "elsewhere");
  await fs.mkdir(elsewhere);
  await fs.writeFile(path.join(elsewhere, "claude"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
});
afterEach(() => harness.teardown());

function request(overrides: Partial<NativeRequest> = {}): NativeRequest {
  return { cwd: project, provider: "claude-code", id: "0a1fa000-0000-4000-8000-000000000001", cliPath: path.join(bin, "claude"), ...overrides };
}

const hexOf = (value: unknown): string => Buffer.from(JSON.stringify(value), "utf8").toString("hex");

/** Runs `jarbas open-native ...args` with a recording spawn and exit code. Jarbas's own PATH holds the fake CLIs, so detection finds them there. */
async function run(args: string[], outcome: ChildOutcome = { status: 0, signal: null, failed: false }, env: NodeJS.ProcessEnv = { PATH: bin }) {
  return runWhole(["open-native", ...args], outcome, env);
}

/** Runs the given arguments as they are, for options that come before the command name. */
async function runWhole(args: string[], outcome: ChildOutcome = { status: 0, signal: null, failed: false }, env: NodeJS.ProcessEnv = { PATH: bin }) {
  const launchSpawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => outcome);
  const setExitCode = vi.fn<(code: number) => void>();
  await harness.run(args, { launchSpawn, setExitCode, env });
  return { launchSpawn, setExitCode };
}

describe("jarbas open-native", () => {
  it("starts Claude Code with --resume <id> in the folder through the injected spawn, and exits with its code", async () => {
    const { launchSpawn, setExitCode } = await run([encodePayload(request()) ?? ""], { status: 7, signal: null, failed: false });
    expect(launchSpawn).toHaveBeenCalledExactlyOnceWith({ command: path.join(bin, "claude"), args: ["--resume", "0a1fa000-0000-4000-8000-000000000001"], cwd: project });
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(7);
    expect(harness.stdout).toBe("");
    expect(harness.stderr).toBe("");
  });

  it("starts Codex with resume <id>", async () => {
    const { launchSpawn, setExitCode } = await run([encodePayload(request({ provider: "codex", id: "019a1b2c-3d4e-7f00-8a00-0123456789ab", cliPath: path.join(bin, "codex") })) ?? ""]);
    expect(launchSpawn).toHaveBeenCalledExactlyOnceWith({ command: path.join(bin, "codex"), args: ["resume", "019a1b2c-3d4e-7f00-8a00-0123456789ab"], cwd: project });
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("starts OpenCode with --session <id> --standalone in the folder", async () => {
    const { launchSpawn, setExitCode } = await run([encodePayload(request({ provider: "opencode", id: "ses_abc", cliPath: path.join(bin, "opencode") })) ?? ""]);
    expect(launchSpawn).toHaveBeenCalledExactlyOnceWith({ command: path.join(bin, "opencode"), args: ["--session", "ses_abc", "--standalone"], cwd: project });
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("refuses an OpenCode request whose program is named opencode2, and starts nothing", async () => {
    const { launchSpawn, setExitCode } = await run([hexOf(request({ provider: "opencode", id: "ses_abc", cliPath: path.join(bin, "opencode2") }))]);
    expect(launchSpawn).not.toHaveBeenCalled();
    expect(harness.stderr).toBe(`${OPEN_NATIVE_REFUSAL}\n`);
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("leaves the environment of the child untouched when the request has no PATH", async () => {
    const { launchSpawn } = await run([encodePayload(request()) ?? ""], undefined, { PATH: bin, HOME: "/home/outer" });
    expect(launchSpawn.mock.calls[0]?.[0]).not.toHaveProperty("env");
  });

  it("gives the child its own environment with only PATH replaced by the one in the request", async () => {
    const outer = { PATH: "/outer/bin", HOME: "/home/outer", NODE_OPTIONS: "--no-warnings", EMPTY: undefined };
    const { launchSpawn } = await run([encodePayload(request({ pathEnv: `${bin}:/nvm/node/bin:/usr/bin` })) ?? ""], undefined, outer);
    expect(launchSpawn.mock.calls[0]?.[0].env).toEqual({ HOME: "/home/outer", NODE_OPTIONS: "--no-warnings", PATH: `${bin}:/nvm/node/bin:/usr/bin` });
    expect(Object.keys(launchSpawn.mock.calls[0]?.[0].env ?? {}).sort()).toEqual(["EMPTY", "HOME", "NODE_OPTIONS", "PATH"]);
  });

  it("adds PATH to the child's environment even when the tab has none of its own", async () => {
    const { launchSpawn } = await run([encodePayload(request({ pathEnv: `${bin}:/nvm/node/bin` })) ?? ""], undefined, { HOME: "/home/outer" });
    expect(launchSpawn.mock.calls[0]?.[0].env).toEqual({ HOME: "/home/outer", PATH: `${bin}:/nvm/node/bin` });
  });

  it("runs a CLI that is a `#!/usr/bin/env node` script, though Jarbas's own PATH has no node, because the request carries the PATH", async () => {
    // The real spawn module against a fake claude (never the real one). The new tab has a minimal PATH, as iTerm2 gives it.
    const { spawnNative } = await vi.importActual<typeof import("../launch/spawn.js")>("../launch/spawn.js");
    const marker = path.join(harness.project, "ran.txt");
    const script = path.join(bin, "claude");
    await fs.writeFile(script, `#!/usr/bin/env node\nrequire("node:fs").writeFileSync(${JSON.stringify(marker)}, process.argv.slice(2).join(" ") + "|" + process.env.HOME);\n`, { mode: 0o755 });
    const setExitCode = vi.fn<(code: number) => void>();
    // The fake CLI's folder first: detection stops there and never looks at a `claude` the real node folder may hold.
    const pathEnv = `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`;
    await harness.run(["open-native", encodePayload(request({ pathEnv })) ?? ""], { launchSpawn: spawnNative, setExitCode, env: { PATH: "/usr/bin:/bin", HOME: "/home/outer" } });
    expect(harness.stderr).toBe("");
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(0);
    expect(await fs.readFile(marker, "utf8")).toBe("--resume 0a1fa000-0000-4000-8000-000000000001|/home/outer");
  });

  it("follows a link to the CLI but checks the name the link has", async () => {
    const versions = path.join(harness.project, "versions");
    await fs.mkdir(versions);
    await fs.rename(path.join(bin, "claude"), path.join(versions, "2.1.329"));
    await fs.symlink(path.join(versions, "2.1.329"), path.join(bin, "claude"));
    const { launchSpawn } = await run([encodePayload(request()) ?? ""]);
    expect(launchSpawn).toHaveBeenCalledOnce();
  });

  it("starts the CLI the request names when detection on the child's PATH finds that same path: the request's PATH, else Jarbas's own", async () => {
    const own = await run([encodePayload(request({ cliPath: path.join(elsewhere, "claude") })) ?? ""], undefined, { PATH: `${elsewhere}:${bin}` });
    expect(own.launchSpawn.mock.calls[0]?.[0].command).toBe(path.join(elsewhere, "claude"));
    const carried = await run([encodePayload(request({ cliPath: path.join(elsewhere, "claude"), pathEnv: `${elsewhere}:${bin}` })) ?? ""]);
    expect(carried.launchSpawn.mock.calls[0]?.[0].command).toBe(path.join(elsewhere, "claude"));
  });

  it.each<[string, () => NodeJS.ProcessEnv]>([
    ["a PATH without it", () => ({ PATH: "/outer/bin" })],
    ["no PATH at all", () => ({})],
    ["another claude earlier on the PATH", () => ({ PATH: `${elsewhere}:${bin}` })],
  ])("refuses a request with no PATH of its own when Jarbas's own environment has %s, starting nothing", async (_name, env) => {
    const { launchSpawn, setExitCode } = await run([encodePayload(request()) ?? ""], undefined, env());
    expect(launchSpawn).not.toHaveBeenCalled();
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(1);
    expect(harness.stderr).toBe(`${OPEN_NATIVE_REFUSAL}\n`);
  });

  it("exits with 128 plus the signal number when a signal ends the CLI", async () => {
    const { setExitCode } = await run([encodePayload(request()) ?? ""], { status: null, signal: "SIGINT", failed: false });
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(130);
  });

  it("exits 1 with the fixed start failure when the CLI cannot be started", async () => {
    const { setExitCode } = await run([encodePayload(request()) ?? ""], { status: null, signal: null, failed: true });
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(1);
    expect(harness.stderr).toBe("claude could not be started.\n");
  });

  const invalid: [string, () => string[]][] = [
    ["no payload", () => []],
    ["two payloads", () => [encodePayload(request()) ?? "", encodePayload(request()) ?? ""]],
    ["an option-like payload", () => ["-x"]],
    ["a long option", () => ["--shell=/bin/sh"]],
    ["the payload after an option", () => ["--evil", encodePayload(request()) ?? ""]],
    ["uppercase hex", () => [(encodePayload(request()) ?? "").toUpperCase()]],
    ["plain text", () => ["claude --resume 0a1fa000-0000-4000-8000-000000000001"]],
    ["JSON that is not hex", () => [JSON.stringify(request())]],
    ["a payload over the cap", () => ["7b".repeat(PAYLOAD_MAX_HEX / 2 + 1)]],
    ["a PATH over the longest length", () => [hexOf(request({ pathEnv: `/${"a".repeat(PATH_ENV_MAX_CHARS)}` }))]],
    ["a PATH with a newline", () => [hexOf(request({ pathEnv: "/usr/bin\n/evil" }))]],
    ["a PATH with an escape sequence", () => [hexOf(request({ pathEnv: "/usr/bin:\u001b[2J" }))]],
    ["an empty PATH", () => [hexOf(request({ pathEnv: "" }))]],
    ["a help flag", () => ["-h"]],
    ["a long help flag", () => ["--help"]],
    ["the version flag", () => ["-V"]],
    ["the long version flag", () => ["--version"]],
    ["a help flag before the payload", () => ["--help", encodePayload(request()) ?? ""]],
    ["a help flag after the payload", () => [encodePayload(request()) ?? "", "-h"]],
    ["a root option before the payload", () => ["--catalog", "/x/catalog.json", encodePayload(request()) ?? ""]],
    ["a root option with a value in the same word", () => ["--config=/x/config.json", encodePayload(request()) ?? ""]],
    ["a root option after the payload", () => [encodePayload(request()) ?? "", "--catalog", "/x/catalog.json"]],
    ["the end-of-options marker before the payload", () => ["--", encodePayload(request()) ?? ""]],
    ["the end-of-options marker alone", () => ["--"]],
    ["an empty word", () => [""]],
    ["an extra field", () => [hexOf({ ...request(), shell: true })]],
    ["a session ID that reads as an option", () => [hexOf(request({ id: "--dangerously-skip-permissions" }))]],
    ["an unknown provider", () => [hexOf({ ...request(), provider: "gemini" })]],
    ["a relative folder", () => [hexOf(request({ cwd: "app" }))]],
    ["a folder that does not exist", () => [hexOf(request({ cwd: path.join(project, "gone") }))]],
    ["a folder that is a file", () => [hexOf(request({ cwd: path.join(bin, "claude") }))]],
    ["a relative CLI", () => [hexOf(request({ cliPath: "bin/claude" }))]],
    ["a CLI that does not exist", () => [hexOf(request({ cliPath: path.join(project, "claude") }))]],
    ["a CLI that is a folder", () => [hexOf(request({ cliPath: path.join(harness.project, "claude") }))]],
    ["a CLI that is not executable", () => [hexOf(request({ cliPath: path.join(bin, "not-executable") }))]],
    ["the other provider's CLI", () => [hexOf(request({ cliPath: path.join(bin, "codex") }))]],
    ["a CLI that detection on the PATH does not find there", () => [hexOf(request({ cliPath: path.join(elsewhere, "claude") }))]],
    ["a CLI that another one earlier on the request's PATH shadows", () => [hexOf(request({ pathEnv: `${elsewhere}:${bin}` }))]],
    ["a CLI that is not on the request's PATH", () => [hexOf(request({ pathEnv: "/nvm/node/bin" }))]],
  ];

  it.each(invalid)("refuses %s with the fixed line and exit 1, starting nothing and echoing nothing", async (_name, args) => {
    if (_name === "a CLI that is a folder") await fs.mkdir(path.join(harness.project, "claude"));
    const given = args();
    const { launchSpawn, setExitCode } = await run(given);
    expect(launchSpawn).not.toHaveBeenCalled();
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(1);
    expect(harness.stderr).toBe(`${OPEN_NATIVE_REFUSAL}\n`);
    expect(harness.stdout).toBe("");
    for (const arg of given) if (arg !== "") expect(harness.stderr).not.toContain(arg);
    expect(harness.stderr).not.toMatch(/0a1fa000-0000-4000-8000-000000000001|\/work|jarbas-cli-harness/);
  });

  it.each([
    [["--catalog", "/x/catalog.json"]],
    [["--config", "/x/config.json"]],
    [["--catalog=/x/catalog.json"]],
  ])("refuses a root option %j written before the command name, even with a valid payload", async (before) => {
    const { launchSpawn, setExitCode } = await runWhole([...before, "open-native", encodePayload(request()) ?? ""]);
    expect(launchSpawn).not.toHaveBeenCalled();
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(1);
    expect(harness.stderr).toBe(`${OPEN_NATIVE_REFUSAL}\n`);
    expect(harness.stdout).toBe("");
  });

  it.each([["-V"], ["--version"], ["-h"], ["--help"]])("refuses %s on the real program, which has the version and help options, with the fixed line and no output of its own", async (flag) => {
    const launchSpawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
    const setExitCode = vi.fn<(code: number) => void>();
    let out = "";
    const root = new Command().exitOverride().configureOutput({ writeOut: (text) => { out += text; }, writeErr: (text) => { out += text; } });
    const program = createProgram({
      cwd: harness.project, home: harness.home, listers: [], env: {}, write: (text) => { out += text; }, writeError: (text) => { out += text; }, launchSpawn, setExitCode,
    }, root);
    await program.parseAsync(["open-native", flag], { from: "user" });
    expect(out).toBe(`${OPEN_NATIVE_REFUSAL}\n`);
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(1);
    expect(launchSpawn).not.toHaveBeenCalled();
  });

  it("is not listed in the help", () => {
    const help = harness.program().helpInformation();
    expect(help).toContain("tui");
    expect(help).not.toContain("open-native");
  });
});
