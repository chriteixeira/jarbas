import { providerSchema } from "../src/catalog/catalog.js";
import { createVersionProbe } from "../src/inventory/probe.js";
import { runVersionCheck } from "../src/inventory/check.js";
import type { SessionLister } from "../src/providers/types.js";
import { scriptedOpencode } from "./fake-opencode.js";
import type { Reply } from "./fake-opencode.js";

/**
 * The real version probe and the real version runner over a fake spawn: a child that hangs (and, with `ignoreTerm`, ignores SIGTERM, so
 * only the SIGKILL one grace later ends it). It records how many children were alive at once and how many handlers the guard
 * had on the process at once, which is what an overlap of runs would grow.
 */
export function realProbe(reply: Reply, graceMs = 40) {
  const fake = scriptedOpencode(() => reply);
  const registered = new Map<string, number>();
  let peakHandlers = 0;
  const hook = {
    once: (event: string) => { registered.set(event, (registered.get(event) ?? 0) + 1); peakHandlers = Math.max(peakHandlers, registered.get(event) ?? 0); },
    off: (event: string) => { registered.set(event, (registered.get(event) ?? 1) - 1); },
  };
  const live = (): number => fake.children.filter((child) => child.exitCode === undefined).length;
  let peakLive = 0;
  const listers: SessionLister[] = providerSchema.options.map((provider) => ({
    provider, detect: async () => ({ cli: "found" as const, path: `/opt/mirante-test/bin/${provider}` }), list: async () => ({ sessions: [], skipped: 0 }),
  }));
  const probe = createVersionProbe({
    listers, detectTimeoutMs: 100, allowed: async () => new Set(providerSchema.options),
    checkVersion: (program, signal) => runVersionCheck(program, {
      graceMs, signal, processHook: hook,
      spawnProcess: (command, args) => { peakLive = Math.max(peakLive, live() + 1); return fake.spawnProcess(command, args); },
    }),
  });
  /** What the fake children have been through, as the code sees it at this moment. */
  const state = () => ({ signals: fake.children.map((child) => [...child.signals]), exited: fake.children.map((child) => child.exitCode !== undefined), handlers: [...registered.values()].reduce((a, b) => a + b, 0) });
  return { probe, fake, live, state, peakLive: () => peakLive, peakHandlers: () => peakHandlers };
}
