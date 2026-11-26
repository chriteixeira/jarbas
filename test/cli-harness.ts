import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { vi } from "vitest";
import { registerSessions } from "../src/cli/sessions.js";
import type { CliDeps } from "../src/cli/context.js";
import type { CliDetection, DiscoveredSession, ListResult, SessionLister } from "../src/providers/types.js";

export const NOW = "2026-11-18T12:00:00.000Z";

export function discovered(id: string, overrides: Partial<DiscoveredSession> = {}): DiscoveredSession {
  return { provider: "claude-code", nativeSessionId: id, projectPath: "/work/app", nativeUpdatedAt: "2026-11-17T10:00:00.000Z", ...overrides };
}

export function fakeLister(sessions: DiscoveredSession[], cli: CliDetection["cli"] = "found") {
  const list = vi.fn(async (): Promise<ListResult> => ({ sessions, skipped: 0 }));
  const lister: SessionLister = { provider: "claude-code", detect: async () => ({ cli }), list };
  return { lister, list };
}

/** A Codex-like fake: it needs its CLI, so a missing CLI means it is skipped. */
export function fakeCodexLister(sessions: DiscoveredSession[], cli: CliDetection["cli"] = "found") {
  const list = vi.fn(async (): Promise<ListResult> => ({ sessions, skipped: 0 }));
  const lister: SessionLister = { provider: "codex", needsCli: true, detect: async () => ({ cli }), list };
  return { lister, list };
}

/** A fake home, injected writers, and a fresh program per run. Nothing touches the real home or provider stores. */
export class CliHarness {
  stdout = "";
  stderr = "";
  project = "";
  home = "";
  private temporary = "";
  private counter = 0;

  async setup(): Promise<void> {
    this.temporary = await fs.mkdtemp(path.join(os.tmpdir(), "mirante-cli-harness-"));
    this.project = await fs.realpath(this.temporary);
    this.home = path.join(this.project, "fake-home");
    this.counter = 0;
  }

  async teardown(): Promise<void> {
    await fs.rm(this.temporary, { recursive: true, force: true });
  }

  get catalogFile(): string { return path.join(this.home, ".mirante", "catalog.json"); }
  get configFile(): string { return path.join(this.home, ".mirante", "config.json"); }

  program(deps: CliDeps = {}): Command {
    const command = new Command().exitOverride().configureOutput({ writeOut: () => undefined, writeErr: () => undefined });
    registerSessions(command, {
      cwd: this.project, home: this.home, now: () => new Date(NOW), tempRoots: ["/nowhere-temporary"], listers: [],
      newId: () => `00000000-0000-4000-8000-${String(++this.counter).padStart(12, "0")}`,
      write: (text) => { this.stdout += text; }, writeError: (text) => { this.stderr += text; },
      env: {}, isInteractive: () => false, isTerminal: () => false, prompt: async () => { throw new Error("unexpected prompt"); },
      ...deps,
    });
    return command;
  }

  async run(args: string[], deps: CliDeps = {}): Promise<string> {
    this.stdout = "";
    this.stderr = "";
    await this.program(deps).parseAsync(args, { from: "user" });
    return this.stdout;
  }

  async readJson(file: string): Promise<unknown> {
    return JSON.parse(await fs.readFile(file, "utf8"));
  }

  async exists(file: string): Promise<boolean> {
    return fs.stat(file).then(() => true, () => false);
  }
}
