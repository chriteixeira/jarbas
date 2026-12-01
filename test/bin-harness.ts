import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const TSX = path.join(ROOT, "node_modules", ".bin", "tsx");
const ENTRY = path.join(ROOT, "bin", "mirante.ts");

export interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Runs the real entry point as a subprocess, in a fresh temporary folder per test (call `setup` in `beforeEach`, `teardown` in `afterEach`).
 * Argument arrays only, and an environment with nothing from the developer's login. A `codex` and an `opencode` on PATH leave a marker file
 * if anything starts them.
 */
export class BinHarness {
  temporary = "";
  home = "";
  claude = "";
  decoyBin = "";
  decoyMarker = "";
  catalog = "";
  config = "";

  async setup(): Promise<void> {
    this.temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mirante-bin-test-")));
    this.home = path.join(this.temporary, "home");
    this.claude = path.join(this.temporary, "claude");
    this.decoyBin = path.join(this.temporary, "decoy-bin");
    this.decoyMarker = path.join(this.temporary, "decoy-was-started");
    await Promise.all([fs.mkdir(this.home), fs.mkdir(this.claude), fs.mkdir(this.decoyBin)]);
    // A `codex` that shadows any real one on PATH. If anything starts it, it leaves a marker file.
    // The same for `opencode`: a real one must never start, because starting it can migrate its own database.
    for (const name of ["codex", "opencode"]) {
      await fs.writeFile(path.join(this.decoyBin, name), `#!/bin/sh\ntouch '${this.decoyMarker}'\nexit 1\n`, { mode: 0o755 });
    }
    this.catalog = path.join(this.temporary, "catalog.json");
    this.config = path.join(this.temporary, "config.json");
  }

  async teardown(): Promise<void> {
    await fs.rm(this.temporary, { recursive: true, force: true });
  }

  /** `slowReader` leaves stdout unread for a while so that a large output fills the pipe. */
  run(args: string[], slowReader = false): Promise<Run> {
    const env = { PATH: `${this.decoyBin}${path.delimiter}${process.env.PATH ?? ""}`, TMPDIR: os.tmpdir(), HOME: this.home, CLAUDE_CONFIG_DIR: this.claude };
    const child = spawn(TSX, [ENTRY, "--catalog", this.catalog, "--config", this.config, ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    return new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }));
      setTimeout(() => child.stdout.on("data", (chunk: Buffer) => out.push(chunk)), slowReader ? 1500 : 0);
    });
  }

  async writeCatalog(count: number): Promise<void> {
    const stamp = "2026-11-17T10:00:00.000Z";
    const entries = Array.from({ length: count }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, provider: "claude-code", nativeSessionId: `session-${index}`,
      projectPath: "/work/app", title: `Title number ${index} ${"x".repeat(120)}`, source: "manual", missing: false,
      createdAt: stamp, updatedAt: stamp, archived: false,
    }));
    await fs.writeFile(this.catalog, JSON.stringify({ version: 2, entries }), { mode: 0o600 });
  }

  /** True when a decoy `codex` or `opencode` was started. */
  decoyStarted(): Promise<boolean> {
    return fs.stat(this.decoyMarker).then(() => true, () => false);
  }
}
