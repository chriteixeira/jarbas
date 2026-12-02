import type { Command } from "commander";
import type { Provider } from "../catalog/catalog.js";
import type { DiscoveryConfig } from "../config/config.js";
import { allows } from "../config/setup.js";
import type { Setup } from "../config/setup.js";
import { NO_COUNTS, syncCatalog } from "../discovery/sync.js";
import type { SyncCounts, SyncFailure, SyncOutcome, SyncWarning } from "../discovery/sync.js";
import { DETECT_TIMEOUT_MS, detectWithTimeout } from "../launch/open.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { LockedError } from "../storage/lock-file.js";
import type { CliContext } from "./context.js";
import { terminalSafe } from "./context.js";

/** What `mirante sync` says, and exits non-zero, when the setup was never saved. One fixed line. */
export const NOT_SET_UP = "Mirante is not set up. Run `mirante` in a terminal to choose what it may do.";
/** What `mirante sync` says, and exits non-zero, when the setup is saved but no CLI is checked together with Sync sessions. */
export const NOTHING_TO_SYNC = "Nothing is set to sync. Check a CLI and Sync sessions: run `mirante`.";
const LIST_HINT = "Mirante is not set up, so nothing was synced. Run `mirante` to set it up, or pass --no-sync to hide this hint.";

/**
 * What the TUI's status line says when the sync itself could not run (the config or the catalog). Fixed texts of at most 78
 * characters: the error's own message can carry a file path (the lock error does) and is only for stderr.
 */
export const SYNC_ERROR_TEXTS = {
  locked: "Sync skipped: the catalog or config is locked. Run mirante sync to see why.",
  failed: "Sync skipped: the catalog or config could not be used. Run mirante sync.",
} as const;

/**
 * A sync warning as the TUI's status line says it: the provider and one fixed sentence, at most 78 characters (the warning's own
 * message, which `list` prints on stderr, is up to 100). Pinned for every provider and kind in `src/launch/status-texts.test.ts`.
 */
export function statusWarningText(warning: SyncWarning): string {
  return warning.kind === "empty"
    ? `Sync warning: ${warning.provider} listed no sessions; existing entries were kept.`
    : `Sync warning: ${warning.provider} listing incomplete; missing ones were not checked.`;
}

export type ProviderStatus = "synced" | "not-installed" | "unsupported" | "off" | "failed";
/** One provider's line in the `sync` report. `detail` is fixed text, set only for a failed or unsupported provider. */
export interface ProviderReport {
  provider: Provider;
  cli: CliDetection["cli"];
  status: ProviderStatus;
  sessions?: number;
  detail?: string;
}
interface Detected {
  lister: SessionLister;
  cli: CliDetection["cli"];
}
type Decision = { status: "sync" } | { status: Exclude<ProviderStatus, "synced" | "failed" | "unsupported"> };

function formatCounts(counts: SyncCounts): string {
  return `Synced: ${counts.added} added, ${counts.updated} updated, ${counts.markedMissing} marked missing, ${counts.skipped} skipped, ${counts.filteredOut} filtered out.`;
}

// Failure and warning messages are fixed text built by the sync module, never a provider's own message.
function formatFailure(failure: SyncFailure): string {
  return terminalSafe(failure.message);
}

function formatWarning(warning: SyncWarning): string {
  return terminalSafe(warning.message);
}

function reportDetail(report: ProviderReport): string {
  switch (report.status) {
    case "synced": return `${report.sessions ?? 0} session${report.sessions === 1 ? "" : "s"}`;
    case "not-installed": return "skipped";
    case "unsupported": return `skipped (${terminalSafe(report.detail ?? "this version is not supported")})`;
    case "off": return `off in the setup, skipped (turn on with: mirante config cli ${report.provider} on)`;
    case "failed": return `listing failed (${terminalSafe(report.detail ?? "unknown error")})`;
  }
}

function formatReport(report: ProviderReport): string {
  return `${report.provider}: ${report.cli === "found" ? "CLI found" : "CLI not found"}, ${reportDetail(report)}`;
}

/** The detected `cli` of one lister. A detection that throws or takes longer than `timeoutMs` counts as not found. */
async function detectOne(lister: SessionLister, timeoutMs: number): Promise<Detected> {
  const detection = await detectWithTimeout(() => lister.detect(), timeoutMs);
  return { lister, cli: detection.cli };
}

function detectAll(context: CliContext, listers: SessionLister[]): Promise<Detected[]> {
  const timeoutMs = context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS;
  return Promise.all(listers.map((lister) => detectOne(lister, timeoutMs)));
}

async function runDiscovery(context: CliContext, command: Command, discovery: DiscoveryConfig, listers: SessionLister[]): Promise<SyncOutcome> {
  return syncCatalog(context.catalog(command), listers, {
    include: discovery.include, exclude: discovery.exclude,
    tempRoots: context.deps.tempRoots, timeoutMs: context.deps.syncTimeoutMs,
  });
}

/** A provider that is not checked, or whose Sync sessions is off, is skipped. One that needs its CLI and has none is skipped too. */
function decide(setup: Setup, found: Detected): Decision {
  const { provider, needsCli } = found.lister;
  if (!allows(setup, "sync", provider)) return { status: "off" };
  return needsCli && found.cli === "not-found" ? { status: "not-installed" } : { status: "sync" };
}

function decideAll(setup: Setup, detected: Detected[]): { reports: ProviderReport[]; toSync: SessionLister[] } {
  const reports: ProviderReport[] = [];
  const toSync: SessionLister[] = [];
  for (const found of detected) {
    const decision = decide(setup, found);
    if (decision.status === "sync") { toSync.push(found.lister); continue; }
    reports.push({ provider: found.lister.provider, cli: found.cli, status: decision.status });
  }
  return { reports, toSync };
}

function applyOutcome(reports: ProviderReport[], detected: Detected[], outcome: SyncOutcome): void {
  const cliOf = (provider: Provider): CliDetection["cli"] => detected.find((found) => found.lister.provider === provider)?.cli ?? "not-found";
  for (const item of outcome.listed) reports.push({ provider: item.provider, cli: cliOf(item.provider), status: "synced", sessions: item.sessions });
  for (const failure of outcome.failures) reports.push({ provider: failure.provider, cli: cliOf(failure.provider), status: "failed", detail: failure.detail });
  for (const item of outcome.unsupported) reports.push({ provider: item.provider, cli: cliOf(item.provider), status: "unsupported", detail: item.message });
  for (const provider of outcome.unavailable) reports.push({ provider, cli: "not-found", status: "not-installed" });
}

function inListerOrder(reports: ProviderReport[], listers: SessionLister[]): ProviderReport[] {
  const order = listers.map((lister) => lister.provider);
  return [...reports].sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider));
}

function printReport(context: CliContext, reports: ProviderReport[], counts: SyncCounts, warnings: string[], listedAny: boolean, json: boolean | undefined): void {
  if (json) {
    const providers = reports.map(({ provider, cli, status, sessions, detail }) => ({
      provider, cli, status, ...(sessions !== undefined ? { sessions } : {}), ...((status === "failed" || status === "unsupported") && detail !== undefined ? { detail } : {}),
    }));
    context.write(`${JSON.stringify({ providers, counts, warnings }, null, 2)}\n`);
    return;
  }
  for (const report of reports) context.write(`${formatReport(report)}\n`);
  if (listedAny) context.write(`${formatCounts(counts)}\n`);
}

/** `mirante sync`: asks nothing. It needs a saved setup (the Setup screen, or `mirante config cli|feature`), and syncs the CLIs that are checked together with Sync sessions. With none to sync it prints the report (every CLI `off`), then fails. */
async function syncCommand(context: CliContext, command: Command, opts: { json?: boolean }): Promise<void> {
  const { setup, discovery } = await context.config(command).read();
  if (!setup.saved) throw new Error(NOT_SET_UP);
  const nothing = !context.listers.some((lister) => allows(setup, "sync", lister.provider));
  const detected = await detectAll(context, context.listers);
  const { reports, toSync } = decideAll(setup, detected);
  const outcome = toSync.length === 0 ? undefined : await runDiscovery(context, command, discovery, toSync);
  if (outcome) applyOutcome(reports, detected, outcome);
  const warnings = (outcome?.warnings ?? []).map(formatWarning);
  printReport(context, inListerOrder(reports, context.listers), outcome?.counts ?? NO_COUNTS, warnings, (outcome?.listed.length ?? 0) > 0, opts.json);
  for (const warning of warnings) context.writeError(`mirante: ${warning}\n`);
  if (nothing) throw new Error(NOTHING_TO_SYNC); // After the report, so a script that asked for --json still gets the JSON on stdout.
  if (outcome && outcome.failures.length > 0) throw new Error(outcome.failures.map(formatFailure).join("; "));
}

/**
 * The providers that can be listed: checked, with Sync sessions checked. Only a provider that needs its CLI is checked for it, and
 * one without the CLI is left out silently. The others are not detected at all.
 */
async function listable(context: CliContext, setup: Setup): Promise<SessionLister[]> {
  const allowed = context.listers.filter((lister) => allows(setup, "sync", lister.provider));
  const missing = new Set<SessionLister>();
  const detected = await detectAll(context, allowed.filter((lister) => lister.needsCli));
  for (const found of detected) if (found.cli === "not-found") missing.add(found.lister);
  return allowed.filter((lister) => !missing.has(lister));
}

export interface SyncNoticeOptions {
  /** The user asked for this sync (`r` in the TUI): it runs in manual mode too. */
  explicit?: boolean;
  /** The notices go to the TUI's status line, so an error that stops the sync is reported as a fixed text, never with its message (see `SYNC_ERROR_TEXTS`). */
  statusLine?: boolean;
}

function errorNotice(error: unknown, statusLine: boolean): string {
  if (!statusLine) return `sync skipped, ${terminalSafe(error instanceof Error ? error.message : String(error))}`;
  return error instanceof LockedError ? SYNC_ERROR_TEXTS.locked : SYNC_ERROR_TEXTS.failed;
}

/** What `runSync` did: it `ran`, it did nothing in manual mode (`manual`), no provider could be listed (`nothing`), or it could not run (`skipped`: the setup is not saved, or an error; the one notice is the fixed text). */
export type SyncKind = "ran" | "manual" | "nothing" | "skipped";

export interface SyncRun {
  notices: string[];
  kind: SyncKind;
}

/**
 * Syncs the way `list` does and returns its notices instead of writing them, and what happened (`SyncKind`): `hint` when the setup was
 * never saved, one line per failure and warning otherwise. Never prompts and never throws, so
 * the cached catalog can still be shown. It says nothing about detection, and detection runs only for
 * providers that need their CLI. The TUI shows these lines on its status line (`statusLine`). Sync mode `manual` makes
 * it do nothing, unless `explicit` is set: the user asked for this sync (`r` in the TUI). An explicit
 * sync still lists only the providers that are checked with Sync sessions.
 */
export async function runSync(context: CliContext, command: Command, hint: string, options: SyncNoticeOptions = {}): Promise<SyncRun> {
  const store = context.config(command); // A bad --config is a usage error, not a sync problem.
  try {
    const { setup, discovery } = await store.read();
    if (!setup.saved) return { notices: [hint], kind: "skipped" };
    if (discovery.syncMode !== "auto" && !options.explicit) return { notices: [], kind: "manual" };
    const listers = await listable(context, setup);
    if (listers.length === 0) return { notices: [], kind: "nothing" };
    const { failures, warnings, unsupported } = await runDiscovery(context, command, discovery, listers);
    return {
      kind: "ran",
      notices: [
        ...unsupported.map((item) => terminalSafe(item.message)),
        ...failures.map((failure) => `sync skipped, ${formatFailure(failure)}`),
        ...warnings.map((warning) => (options.statusLine ? statusWarningText(warning) : `sync warning, ${formatWarning(warning)}`)),
      ],
    };
  } catch (error) {
    return { notices: [errorNotice(error, options.statusLine === true)], kind: "skipped" };
  }
}

/** `runSync`, keeping only the notices: what `list` prints. */
export async function syncNotices(context: CliContext, command: Command, hint: string, options: SyncNoticeOptions = {}): Promise<string[]> {
  return (await runSync(context, command, hint, options)).notices;
}

/** Runs before `list`: `syncNotices` with the `list` hint, each notice as one `mirante:` line on stderr. */
export async function syncBeforeList(context: CliContext, command: Command): Promise<void> {
  for (const notice of await syncNotices(context, command, LIST_HINT)) context.writeError(`mirante: ${notice}\n`);
}

export function registerSync(program: Command, context: CliContext): void {
  program.command("sync")
    .description("Find native Claude Code, Codex, and OpenCode sessions and add them to the catalog. Reports each provider. Asks nothing: it needs a saved setup (run `mirante`, or use `mirante config cli` and `mirante config feature`) and syncs the CLIs that are checked together with Sync sessions.")
    .option("--json", "print the provider report, counts, and warnings as one JSON object")
    .action(context.action(async (opts: { json?: boolean }, command: Command) => {
      await syncCommand(context, command, opts);
    }));
}
