import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");
const TSX = path.join(ROOT, "node_modules", ".bin", "tsx");
const ENTRY = path.join(ROOT, "bin", "mirante.ts");
const ENTRY_COUNT = 3000;

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs the real entry point as a subprocess. Argument arrays only, and an environment with nothing from the developer's login. */
describe("bin/mirante entry point", () => {
  let temporary: string;
  let home: string;
  let claude: string;
  let decoyBin: string;
  let decoyMarker: string;
  let catalog: string;
  let config: string;

  beforeEach(async () => {
    temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mirante-bin-test-")));
    home = path.join(temporary, "home");
    claude = path.join(temporary, "claude");
    decoyBin = path.join(temporary, "decoy-bin");
    decoyMarker = path.join(temporary, "decoy-was-started");
    await Promise.all([fs.mkdir(home), fs.mkdir(claude), fs.mkdir(decoyBin)]);
    // A `codex` that shadows any real one on PATH. If anything starts it, it leaves a marker file.
    // The same for `opencode`: a real one must never start, because starting it can migrate its own database.
    for (const name of ["codex", "opencode"]) {
      await fs.writeFile(path.join(decoyBin, name), `#!/bin/sh\ntouch '${decoyMarker}'\nexit 1\n`, { mode: 0o755 });
    }
    catalog = path.join(temporary, "catalog.json");
    config = path.join(temporary, "config.json");
  });

  afterEach(async () => {
    await fs.rm(temporary, { recursive: true, force: true });
  });

  /** `slowReader` leaves stdout unread for a while so that a large output fills the pipe. */
  function run(args: string[], slowReader = false): Promise<Run> {
    const env = { PATH: `${decoyBin}${path.delimiter}${process.env.PATH ?? ""}`, TMPDIR: os.tmpdir(), HOME: home, CLAUDE_CONFIG_DIR: claude };
    const child = spawn(TSX, [ENTRY, "--catalog", catalog, "--config", config, ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    return new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }));
      setTimeout(() => child.stdout.on("data", (chunk: Buffer) => out.push(chunk)), slowReader ? 1500 : 0);
    });
  }

  async function writeCatalog(count: number): Promise<void> {
    const stamp = "2026-11-17T10:00:00.000Z";
    const entries = Array.from({ length: count }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, provider: "claude-code", nativeSessionId: `session-${index}`,
      projectPath: "/work/app", title: `Title number ${index} ${"x".repeat(120)}`, source: "manual", missing: false,
      createdAt: stamp, updatedAt: stamp, archived: false,
    }));
    await fs.writeFile(catalog, JSON.stringify({ version: 2, entries }), { mode: 0o600 });
  }

  it("does not truncate large piped --json output, even when the reader is slow, and exits 0", async () => {
    await writeCatalog(ENTRY_COUNT);
    const result = await run(["list", "--json", "--no-sync"], true);
    expect(result.code).toBe(0);
    expect(result.stdout.length).toBeGreaterThan(1_000_000);
    expect(JSON.parse(result.stdout)).toHaveLength(ENTRY_COUNT);
  }, 30_000);

  it("exits with a non-zero code and the error on stderr when a command fails", async () => {
    const result = await run(["show", "00000000-0000-4000-8000-000000000001"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("ERROR:");
    expect(result.stdout).toBe("");
  }, 30_000);

  it("lists nothing from a provider without consent, prints a hint on stderr, and touches no home or Claude directory", async () => {
    await writeCatalog(2);
    const result = await run(["list", "--json"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toHaveLength(2);
    expect(result.stderr).toContain("mirante sync");
    expect(await fs.readdir(home)).toEqual([]);
    expect(await fs.readdir(claude)).toEqual([]);
    expect(await fs.stat(decoyMarker).then(() => true, () => false)).toBe(false);
  }, 30_000);

  it("prints help and exits 0 for bare mirante (with only global options) when not on a terminal", async () => {
    const result = await run([]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Usage: mirante");
    expect(result.stdout).toContain("tui");
    expect(await fs.readdir(home)).toEqual([]);
  }, 30_000);

  it("prints help for bare mirante with only the tui options when not on a terminal", async () => {
    for (const args of [["--global"], ["--path", "."]]) {
      const result = await run(args);
      expect(result.code).toBe(0);
      expect(result.stdout).toContain("Usage: mirante");
      expect(await fs.readdir(home)).toEqual([]);
    }
  }, 30_000);

  it("reports a --path without a value as a missing argument, also when not on a terminal", async () => {
    const result = await run(["--path"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("error: option '--path <folder>' argument missing\n");
    expect(await fs.readdir(home)).toEqual([]);
  }, 30_000);

  it("refuses --global together with --path, before the terminal check, with a fixed one-line error", async () => {
    const result = await run(["tui", "--global", "--path", "/some/where"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("ERROR: --global and --path cannot be used together\n");
    expect(await fs.readdir(home)).toEqual([]);
  }, 30_000);

  it("refuses mirante tui when not on a terminal, before syncing or starting anything", async () => {
    const result = await run(["tui"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("ERROR: mirante tui needs an interactive terminal\n");
    expect(result.stdout).toBe("");
    expect(await fs.readdir(home)).toEqual([]);
    expect(await fs.stat(decoyMarker).then(() => true, () => false)).toBe(false);
  }, 30_000);

  it("still reports an unknown command as unknown", async () => {
    const result = await run(["bogus"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("unknown command 'bogus'");
  }, 30_000);

  it("detects codex and opencode on PATH without starting them, and asks nothing and reads nothing without consent", async () => {
    const result = await run(["sync", "--json"]);
    expect(result.code).toBe(1);
    const report = JSON.parse(result.stdout) as { providers: { provider: string; cli: string; status: string }[] };
    expect(report.providers.find((item) => item.provider === "codex")).toEqual({ provider: "codex", cli: "found", status: "no-consent" });
    expect(report.providers.find((item) => item.provider === "opencode")).toEqual({ provider: "opencode", cli: "found", status: "no-consent" });
    expect(report.providers.find((item) => item.provider === "claude-code")?.status).toBe("no-consent");
    expect(result.stderr).toContain("not a terminal");
    expect(await fs.readdir(home)).toEqual([]);
    expect(await fs.readdir(claude)).toEqual([]);
    expect(await fs.stat(decoyMarker).then(() => true, () => false)).toBe(false);
  }, 30_000);
});
